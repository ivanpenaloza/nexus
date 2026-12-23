import {
  StyledGlyphBar,
  StyledGlyphBars,
  StyledGlyphDot,
  StyledGlyphLine,
  StyledGlyphRing,
  StyledGlyphRingCore,
  StyledGlyphRingPulse,
  StyledGlyphTrack,
} from './styled-components';

import type { AccessGlyphKind } from './types';

const BAR_HEIGHTS = [45, 80, 60, 100, 70];

/** Small looping drawing on each stage tile; decorative only. */
export function AccessGlyph({ kind }: { kind: AccessGlyphKind }) {
  if (kind === 'bars') {
    return (
      <StyledGlyphBars aria-hidden="true">
        {BAR_HEIGHTS.map((height, index) => (
          <StyledGlyphBar key={height} $height={height} $index={index} />
        ))}
      </StyledGlyphBars>
    );
  }
  if (kind === 'line') {
    return (
      <StyledGlyphLine aria-hidden="true">
        <StyledGlyphTrack />
        <StyledGlyphDot />
      </StyledGlyphLine>
    );
  }
  return (
    <StyledGlyphRing aria-hidden="true">
      <StyledGlyphRingPulse />
      <StyledGlyphRingCore />
    </StyledGlyphRing>
  );
}
