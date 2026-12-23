import { useMemo } from 'react';

import { DEFAULT_MAP_CONFIG, MapConfigContext } from './map-config-context';

import type { MapConfig } from './types';

export function MapConfigProvider({
  children,
  tileUrl = DEFAULT_MAP_CONFIG.tileUrl,
  attribution = DEFAULT_MAP_CONFIG.attribution,
  maxZoom = DEFAULT_MAP_CONFIG.maxZoom,
}: Partial<MapConfig> & { children: React.ReactNode }) {
  const config = useMemo(
    () => ({ tileUrl, attribution, maxZoom }),
    [tileUrl, attribution, maxZoom]
  );
  return <MapConfigContext.Provider value={config}>{children}</MapConfigContext.Provider>;
}
