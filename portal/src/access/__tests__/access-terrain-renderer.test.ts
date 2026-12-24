import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { startAccessTerrain } from '../access-terrain-renderer';

/** A stand-in for WebGL that accepts every call and remembers their names. */
function fakeCanvas() {
  const calls: string[] = [];
  const gl = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (_target, name: string) => {
        if (name === 'getShaderParameter' || name === 'getProgramParameter') return () => true;
        if (name === 'getExtension') {
          return (extension: string) => {
            calls.push(`getExtension:${extension}`);
            return { loseContext: () => calls.push('loseContext') };
          };
        }
        if (name === name.toUpperCase()) return 1; // constants such as ARRAY_BUFFER
        return (..._args: unknown[]) => {
          calls.push(name);
          return {};
        };
      },
    }
  );
  const canvas = { clientWidth: 800, clientHeight: 600, getContext: () => gl };
  return { canvas: canvas as unknown as HTMLCanvasElement, calls };
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: true, // reduced motion: draw once, no animation loop
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => vi.unstubAllGlobals());

it('can start again on the same canvas after being stopped', () => {
  const { canvas, calls } = fakeCanvas();

  startAccessTerrain(canvas, () => 0)?.stop();
  // React mounts components twice in development; the second start reuses the canvas.
  const second = startAccessTerrain(canvas, () => 0);

  expect(second).toBeDefined();
  // A canvas has a single context: once discarded, nothing can be drawn on it again.
  expect(calls).not.toContain('loseContext');
  expect(calls.filter((call) => call === 'deleteProgram')).toHaveLength(1);
});
