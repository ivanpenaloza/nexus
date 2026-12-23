import { useEffect, useMemo, useRef, useState } from 'react';
import { styled } from 'baseui/styles';

import { useMapConfig } from '#core/providers/map-config-provider/use-map-config';
import { MAP_HEIGHT } from './constants';
import { ReportMapLegend } from './report-map-legend';
import { useSeriesColors } from './use-series-colors';
import { filterDatasets } from './utils/report-filter-utils';
import { buildMapPopup } from './utils/report-map-utils';

import type { Map as LeafletMap } from 'leaflet';
import type { MapPointGroup, ReportChartProps } from './types';

import 'leaflet/dist/leaflet.css';

const FIT_PADDING: [number, number] = [32, 32];
const SINGLE_POINT_ZOOM = 14;

/**
 * Records drawn on an OpenStreetMap map with Leaflet: one dot per record, coloured by its group,
 * with the record's details in a popup. Groups can be switched off in the legend.
 *
 * Leaflet touches `window` when it is imported, so it is loaded inside the effect.
 */
export function ReportMapChart({ chart, selection }: ReportChartProps) {
  const config = useMapConfig();
  const colors = useSeriesColors();
  const container = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<string[]>([]);

  const groups: MapPointGroup[] = useMemo(
    () =>
      filterDatasets(chart.pointChart?.pointSets, chart, selection).map((set, index) => ({
        name: set.lineName ?? '',
        color: colors[index % colors.length],
        points: set.points ?? [],
      })),
    [chart, selection, colors]
  );
  const visible = useMemo(
    () => groups.filter((group) => !hidden.includes(group.name)),
    [groups, hidden]
  );

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let map: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    let cancelled = false;

    void import('leaflet').then(({ default: L }) => {
      if (cancelled) return;
      // One canvas for every dot keeps thousands of records smooth.
      map = L.map(element, { preferCanvas: true, scrollWheelZoom: false });
      L.tileLayer(config.tileUrl, {
        attribution: config.attribution,
        maxZoom: config.maxZoom,
      }).addTo(map);

      const positions: [number, number][] = [];
      for (const group of visible) {
        for (const point of group.points) {
          // Protobuf JSON leaves out zeros, so a missing coordinate is 0.
          const position: [number, number] = [point.y ?? 0, point.x ?? 0];
          positions.push(position);
          L.circleMarker(position, {
            radius: 5,
            weight: 1,
            color: '#ffffff',
            fillColor: group.color,
            fillOpacity: 0.85,
          })
            .bindPopup(() => buildMapPopup(group.name, point))
            .addTo(map);
        }
      }

      if (positions.length === 1) map.setView(positions[0], SINGLE_POINT_ZOOM);
      else if (positions.length > 1)
        map.fitBounds(L.latLngBounds(positions), { padding: FIT_PADDING });
      else map.setView([0, 0], 2);

      // The map measures its box once; a resized panel would otherwise leave grey tiles.
      observer = new ResizeObserver(() => map?.invalidateSize());
      observer.observe(element);
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
    };
  }, [visible, config]);

  return (
    <>
      <MapFrame>
        <div
          ref={container}
          role="application"
          aria-label={chart.title ?? 'Map'}
          style={{ height: '100%' }}
        />
      </MapFrame>
      <ReportMapLegend
        groups={groups}
        hidden={hidden}
        onToggle={(name) =>
          setHidden((current) =>
            current.includes(name) ? current.filter((item) => item !== name) : [...current, name]
          )
        }
      />
    </>
  );
}

// `isolation` keeps Leaflet's high z-index panes from painting over dialogs and menus.
const MapFrame = styled('div', ({ $theme }) => ({
  height: MAP_HEIGHT,
  isolation: 'isolate',
  overflow: 'hidden',
  borderRadius: $theme.borders.radius400,
  border: `1px solid ${$theme.colors.borderOpaque}`,
}));
