import { createContext } from 'react';

import type { MapConfig } from './types';

/**
 * OpenStreetMap's public tile server. It is free and needs no key, but it is run by volunteers
 * and is not meant for heavy traffic, and every map view sends tile requests to it. A deployment
 * with many users, or one that must keep requests inside its own network, should point
 * `tileUrl` at its own tile server.
 */
export const DEFAULT_MAP_CONFIG: MapConfig = {
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
  maxZoom: 19,
};

export const MapConfigContext = createContext<MapConfig>(DEFAULT_MAP_CONFIG);
