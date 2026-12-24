import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { PMTiles, Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';

import { baseStyle, STREETS_FILE } from './base-style';
import { MEXICO } from './geometry';

import type { LayerSpecification, Map } from 'maplibre-gl';
import type { Look } from './base-style';

// Only some cities have every street. Where a tile is missing, the map enlarges the one above.
const protocol = new Protocol({ errorOnMissingTile: true });
maplibregl.addProtocol('pmtiles', protocol.tile);

let streets: Promise<boolean> | undefined;
/** Whether scripts/maps.sh has made the street file. */
function findStreets(): Promise<boolean> {
  const file = new PMTiles(STREETS_FILE);
  streets ??= file.getHeader().then(
    () => {
      protocol.add(file);
      return true;
    },
    () => {
      streets = undefined; // looked for again the next time a map opens
      return false;
    }
  );
  return streets;
}

const removed = new WeakSet<Map>();
const HATCH = 'few';

/** Grey stripes, the sign of a place with too few cases, as a picture of 8 by 8 dots. */
function hatchPicture() {
  const data = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < 64; i++) {
    const isStripe = ((i % 8) + Math.floor(i / 8)) % 8 < 2;
    data.set(isStripe ? [110, 133, 141, 235] : [244, 246, 247, 120], i * 4);
  }
  return { width: 8, height: 8, data };
}

export type BaseMap = {
  container: React.RefObject<HTMLDivElement>;
  /** Ready to receive layers; undefined while it loads. */
  map: Map | undefined;
  hasStreets: boolean;
  problem: string | undefined;
};

/** The street map in the background, from our own copy of OpenStreetMap. */
export function useBaseMap(look: Look): BaseMap {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Map>();
  const [hasStreets, setHasStreets] = useState(true);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let created: Map | undefined;
    let isGone = false;
    findStreets().then((found) => {
      if (isGone || !container.current) return;
      setHasStreets(found);
      try {
        created = new maplibregl.Map({
          container: container.current,
          style: baseStyle(look, found),
          bounds: MEXICO,
          fitBoundsOptions: { padding: 20 },
          maxBounds: [-140, -10, -64, 52],
          minZoom: 2,
          maxZoom: 18,
          maxPitch: 70,
          renderWorldCopies: false,
          attributionControl: false,
        });
      } catch {
        setProblem('This browser cannot draw the map, because WebGL is switched off.');
        return;
      }
      const ready = created;
      ready.addControl(new maplibregl.NavigationControl({ showCompass: look === 'dark' }));
      ready.addControl(
        new maplibregl.AttributionControl({
          compact: false,
          customAttribution:
            '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>, INEGI',
        })
      );
      ready.on('error', ({ error }) => {
        // A tile that our file does not have is expected: see the protocol above.
        if (!/tile not found/i.test(error.message)) console.error(error);
      });
      ready.once('style.load', () => {
        ready.addImage(HATCH, hatchPicture());
        setMap(ready);
      });
    });
    return () => {
      isGone = true;
      setMap(undefined);
      if (created) {
        removed.add(created);
        created.remove();
      }
    };
  }, [look]);

  return { container, map, hasStreets, problem };
}

type NewLayer = LayerSpecification extends infer L
  ? L extends { source: string }
    ? Omit<L, 'source'>
    : never
  : never;

export const NOTHING: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** The first layer with names: areas go under it, so that names stay readable. */
const firstNames = (map: Map) => map.getStyle().layers.find((l) => l.type === 'symbol')?.id;

/**
 * Keeps some data and its layers on the map. The layers are added once, in the order of the
 * calls; what changes goes in the data. `isOnTop` puts them over the names of the streets.
 */
export function useLayers(
  map: Map | undefined,
  source: string,
  data: GeoJSON.FeatureCollection,
  layers: NewLayer[],
  isOnTop = false
) {
  const first = useRef({ data, layers });
  useEffect(() => {
    if (!map) return undefined;
    const added = first.current.layers;
    map.addSource(source, { type: 'geojson', data: first.current.data });
    const before = isOnTop ? undefined : firstNames(map);
    // cast: a layer without its source, plus the source, is a whole layer again
    added.forEach((layer) => map.addLayer({ ...layer, source } as LayerSpecification, before));
    return () => {
      if (removed.has(map)) return;
      added.forEach((layer) => map.removeLayer(layer.id));
      map.removeSource(source);
    };
  }, [map, source, isOnTop]);

  useEffect(() => {
    map?.getSource<maplibregl.GeoJSONSource>(source)?.setData(data);
  }, [map, source, data]);
}
