import { layers, namedFlavor } from '@protomaps/basemaps';

import type { Flavor } from '@protomaps/basemaps';
import type { StyleSpecification } from 'maplibre-gl';

export type Look = 'light' | 'dark';

/** Made by scripts/maps.sh; the portal never asks an outside map server. */
export const STREETS_FILE = '/maps/streets.pmtiles';
export const FONT = ['Noto Sans Medium'];

/** The colours people know from street maps, a little paler so that ours stand out. */
const LIGHT: Partial<Flavor> = {
  background: '#a9d3e6',
  earth: '#f5f3ee',
  water: '#a9d3e6',
  park_a: '#cfe8c4',
  park_b: '#b9dfae',
  wood_a: '#d5ead0',
  wood_b: '#c3e0bb',
  scrub_a: '#e4eedb',
  scrub_b: '#d8e8cd',
  highway: '#ffcf6b',
  highway_casing_early: '#e2a43c',
  highway_casing_late: '#e2a43c',
  major: '#ffe9a8',
  major_casing_early: '#e0c274',
  major_casing_late: '#e0c274',
  minor_a: '#ffffff',
  minor_b: '#ffffff',
  minor_casing: '#d5d2ca',
  minor_service: '#ffffff',
  minor_service_casing: '#dedbd3',
  buildings: '#e3dfd6',
  city_label: '#2b3440',
  city_label_halo: '#ffffff',
  subplace_label: '#5b6670',
  roads_label_major: '#5c4a12',
  roads_label_minor: '#59616a',
  ocean_label: '#3f7d99',
  country_label: '#4b4658',
};

const DARK: Partial<Flavor> = {
  background: '#071f28',
  earth: '#1c343c',
  water: '#0b2a35',
  park_a: '#1d4139',
  park_b: '#1d4139',
  wood_a: '#1c3b37',
  wood_b: '#1c3b37',
  scrub_a: '#1d393a',
  scrub_b: '#1d393a',
  hospital: '#223d45',
  industrial: '#223d45',
  school: '#223d45',
  pedestrian: '#223d45',
  aerodrome: '#29454e',
  runway: '#3a5660',
  zoo: '#1d4139',
  military: '#223d45',
  beach: '#2a4048',
  sand: '#2a4048',
  highway: '#8aa3ab',
  highway_casing_early: '#132a32',
  highway_casing_late: '#132a32',
  major: '#67828b',
  major_casing_early: '#132a32',
  major_casing_late: '#132a32',
  minor_a: '#47626b',
  minor_b: '#47626b',
  minor_casing: '#1c343c',
  buildings: '#243d45',
  city_label: '#e6f1f3',
  city_label_halo: '#132a32',
  subplace_label: '#a9bfc5',
  subplace_label_halo: '#132a32',
  roads_label_major: '#c3d4d8',
  roads_label_minor: '#9fb5bb',
  ocean_label: '#7fa9b6',
  country_label: '#a9bfc5',
};

export function baseStyle(look: Look, hasStreets: boolean): StyleSpecification {
  const flavor = { ...namedFlavor(look), ...(look === 'dark' ? DARK : LIGHT) };
  const files = `${window.location.origin}/maps`;
  const plain: StyleSpecification = {
    version: 8,
    glyphs: `${files}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${files}/sprites/${look}`,
    sources: {},
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': flavor.background } },
    ],
  };
  if (!hasStreets) return plain;
  return {
    ...plain,
    sources: { streets: { type: 'vector', url: `pmtiles://${STREETS_FILE}` } },
    // Our own borders of the states replace the ones of the background map.
    layers: layers('streets', flavor, { lang: 'es' }).filter(
      ({ id }) => id !== 'places_region' && !id.startsWith('boundaries')
    ),
  };
}
