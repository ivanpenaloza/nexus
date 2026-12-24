import { useEffect, useMemo, useState } from 'react';
import { useStyletron } from 'baseui';
import { Button } from 'baseui/button';
import { ButtonGroup } from 'baseui/button-group';

import { formatCount, formatKpi } from '../components/format';
import { scale, SERIES } from '../theme/chart-colors';
import { polygonOf } from '../tools/maps/geometry';
import { LegendItem } from '../tools/maps/legend';
import { fit, MapFrame, MapPointer } from '../tools/maps/map-frame';
import { useBaseMap, useLayers } from '../tools/maps/use-base-map';

import type { MapChart as MapSpec, Position } from '../api/types';

type Layer = 'areas' | 'records';

function groupColor(chart: MapSpec, index: number): string {
  if (chart.ordered) return scale(chart.groups.length > 1 ? index / (chart.groups.length - 1) : 1);
  return SERIES[index % SERIES.length];
}

/**
 * Records on the street map. "Areas" counts every record in a grid and shades each cell
 * by the average of the colour column; "Records" shows individual records to open.
 */
export default function MapChart({ chart }: { chart: MapSpec }) {
  const [css, theme] = useStyletron();
  const base = useBaseMap('light');
  const { map } = base;
  const [layer, setLayer] = useState<Layer>('areas');
  const values = chart.cells.map((c) => c.value).filter((v): v is number => v !== null);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const maxCount = Math.max(...chart.cells.map((c) => c.count), 1);
  const byValue = values.length > 0 && high > low;

  const cells = useMemo(() => {
    const half = chart.cell_size / 2;
    return {
      type: 'FeatureCollection' as const,
      features: (layer === 'areas' ? chart.cells : []).map((cell, index) => {
        const [west, east] = [cell.lng - half, cell.lng + half];
        const [south, north] = [cell.lat - half, cell.lat + half];
        const corners: Position[] = [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
        ];
        const share = byValue ? ((cell.value ?? low) - low) / (high - low) : cell.count / maxCount;
        return {
          type: 'Feature' as const,
          geometry: polygonOf(corners),
          properties: { index, color: scale(share) },
        };
      }),
    };
  }, [chart, layer, byValue, low, high, maxCount]);
  const points = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: (layer === 'records' ? chart.groups : []).flatMap((group, g) =>
        group.points.map((point, index) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [point.lng, point.lat] },
          properties: { group: g, index, color: groupColor(chart, g) },
        }))
      ),
    }),
    [chart, layer]
  );
  useLayers(map, 'cells', cells, [
    {
      id: 'cells-fill',
      type: 'fill',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.75 },
    },
  ]);
  useLayers(
    map,
    'points',
    points,
    [
      {
        id: 'points-dot',
        type: 'circle',
        paint: {
          'circle-color': ['get', 'color'],
          'circle-radius': 5.5,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1,
        },
      },
    ],
    true
  );

  useEffect(() => {
    if (!map || !chart.cells.length) return;
    const half = chart.cell_size / 2;
    const [lngs, lats] = [chart.cells.map((c) => c.lng), chart.cells.map((c) => c.lat)];
    const west = Math.min(...lngs) - half;
    const south = Math.min(...lats) - half;
    fit(map, [west, south, Math.max(...lngs) + half, Math.max(...lats) + half], undefined, {
      animate: false,
    });
  }, [map, chart]);

  return (
    <div>
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.sizing.scale500,
          marginBottom: theme.sizing.scale400,
        })}
      >
        {/* The API sends single records to editors and owners only. */}
        {chart.groups.length > 0 && (
          <ButtonGroup
            mode="radio"
            size="compact"
            selected={layer === 'areas' ? 0 : 1}
            onClick={(_event, index) => setLayer(index === 0 ? 'areas' : 'records')}
          >
            <Button>Areas</Button>
            <Button>Records</Button>
          </ButtonGroup>
        )}
        <div
          aria-label="Legend"
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            gap: theme.sizing.scale500,
            ...theme.typography.LabelSmall,
            color: theme.colors.contentSecondary,
          })}
        >
          {layer === 'areas' ? (
            <>
              <LegendItem
                background={scale(0)}
                label={byValue ? `Average ${chart.color_by} ${formatKpi(low)}` : 'Few records'}
              />
              <LegendItem
                background={scale(1)}
                label={byValue ? formatKpi(high) : `${formatCount(maxCount)} records`}
              />
            </>
          ) : (
            chart.groups.map((group, index) => (
              <LegendItem
                key={group.name}
                isRound
                background={groupColor(chart, index)}
                label={`${chart.color_by} ${group.name}`}
              />
            ))
          )}
        </div>
      </div>
      <MapFrame base={base} label={chart.title} height="460px">
        <MapPointer
          map={map}
          layers={['points-dot', 'cells-fill']}
          tip={(id, properties) => {
            if (id === 'cells-fill') {
              const cell = chart.cells[Number(properties.index)];
              return (
                <>
                  <strong>{formatCount(cell.count)} records</strong>
                  {cell.value !== null && (
                    <>
                      <br />
                      Average {chart.color_by}: {formatKpi(cell.value)}
                    </>
                  )}
                </>
              );
            }
            const group = chart.groups[Number(properties.group)];
            const point = group.points[Number(properties.index)];
            return (
              <>
                <strong>{point.id || group.name}</strong>
                {Object.entries(point.details).map(([name, value]) => (
                  <div key={name}>
                    {name}: {value}
                  </div>
                ))}
              </>
            );
          }}
        />
      </MapFrame>
    </div>
  );
}
