import { useContext } from 'react';

import { MapConfigContext } from './map-config-context';

export function useMapConfig() {
  return useContext(MapConfigContext);
}
