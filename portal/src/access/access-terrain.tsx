import { useEffect, useRef } from 'react';

import { startAccessTerrain } from './access-terrain-renderer';
import { StyledAccessTerrain } from './styled-components';

import type { TerrainHandle } from './types';

/** The moving landscape behind the access screen; decorative only. */
export function AccessTerrain({ calm }: { calm: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const calmTarget = useRef(0);
  const terrain = useRef<TerrainHandle | undefined>(undefined);

  useEffect(() => {
    if (!canvas.current) return;
    terrain.current = startAccessTerrain(canvas.current, () => calmTarget.current);
    return () => terrain.current?.stop();
  }, []);

  useEffect(() => {
    calmTarget.current = calm ? 1 : 0;
    terrain.current?.redraw();
  }, [calm]);

  return <StyledAccessTerrain ref={canvas} aria-hidden="true" />;
}
