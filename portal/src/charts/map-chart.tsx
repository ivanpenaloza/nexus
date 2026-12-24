import { useEffect, useRef, useState } from 'react';
import { useStyletron } from 'baseui';
import { ButtonGroup } from 'baseui/button-group';
import { Button } from 'baseui/button';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { formatCount, formatKpi } from '../components/format';
import { scale, SERIES } from '../theme/chart-colors';

import type { MapChart as MapSpec } from '../api/types';

type Layer = 'areas' | 'records';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function groupColor(chart: MapSpec, index: number): string {
  if (chart.ordered) return scale(chart.groups.length > 1 ? index / (chart.groups.length - 1) : 1);
  return SERIES[index % SERIES.length];
}

/**
 * Records on OpenStreetMap. "Areas" counts every record in a grid and shades each cell
 * by the average of the colour column; "Records" shows individual records to open.
 */
export function MapChart({ chart }: { chart: MapSpec }) {
  const [css, theme] = useStyletron();
  const host = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<Layer>('areas');
  const values = chart.cells.map((c) => c.value).filter((v): v is number => v !== null);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const maxCount = Math.max(...chart.cells.map((c) => c.count), 1);
  const byValue = values.length > 0 && high > low;

  useEffect(() => {
    if (!host.current) return;
    const map = L.map(host.current, { scrollWheelZoom: false });
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
    const drawn = L.featureGroup().addTo(map);
    const half = chart.cell_size / 2;

    if (layer === 'areas') {
      for (const cell of chart.cells) {
        const share = byValue ? ((cell.value ?? low) - low) / (high - low) : cell.count / maxCount;
        const average =
          cell.value === null
            ? ''
            : `<br>Average ${escapeHtml(chart.color_by)}: ${formatKpi(cell.value)}`;
        L.rectangle(
          [
            [cell.lat - half, cell.lng - half],
            [cell.lat + half, cell.lng + half],
          ],
          { stroke: false, fillColor: scale(share), fillOpacity: 0.75 }
        )
          .bindTooltip(`${formatCount(cell.count)} records${average}`)
          .addTo(drawn);
      }
    } else {
      chart.groups.forEach((group, index) => {
        for (const point of group.points) {
          const rows = Object.entries(point.details)
            .map(
              ([key, value]) =>
                `<tr><th align="left">${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`
            )
            .join('');
          L.circleMarker([point.lat, point.lng], {
            radius: 5,
            color: '#FFFFFF',
            weight: 1,
            fillColor: groupColor(chart, index),
            fillOpacity: 0.9,
          })
            .bindPopup(
              `<strong>${escapeHtml(point.id || group.name)}</strong><table>${rows}</table>`
            )
            .addTo(drawn);
        }
      });
    }
    if (drawn.getLayers().length) map.fitBounds(drawn.getBounds().pad(0.05));
    return () => {
      map.remove();
    };
  }, [chart, layer, byValue, low, high, maxCount]);

  const swatch = (color: string) =>
    css({
      display: 'inline-block',
      width: '12px',
      height: '12px',
      borderRadius: layer === 'records' ? '50%' : '2px',
      backgroundColor: color,
      marginRight: theme.sizing.scale200,
    });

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
              <span>
                <span className={swatch(scale(0))} />
                {byValue ? `Average ${chart.color_by} ${formatKpi(low)}` : 'Few records'}
              </span>
              <span>
                <span className={swatch(scale(1))} />
                {byValue ? formatKpi(high) : `${formatCount(maxCount)} records`}
              </span>
            </>
          ) : (
            chart.groups.map((group, index) => (
              <span key={group.name}>
                <span className={swatch(groupColor(chart, index))} />
                {chart.color_by} {group.name}
              </span>
            ))
          )}
        </div>
      </div>
      <div
        ref={host}
        role="application"
        aria-label={chart.title}
        className={css({
          height: '460px',
          borderRadius: theme.borders.radius300,
          overflow: 'hidden',
          // Leaflet's own stacking stays below dialogs.
          isolation: 'isolate',
        })}
      />
    </div>
  );
}
