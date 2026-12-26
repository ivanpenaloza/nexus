import { expect, it } from 'vitest';

import { joinPhrases, RATE, SoundPieces } from '../sound';

function pieces(rate: number, sound: Float32Array): number[] {
  const heard: number[] = [];
  const sizes: number[] = [];
  const maker = new SoundPieces(rate, (piece) => {
    sizes.push(piece.byteLength);
    const view = new DataView(piece);
    for (let i = 0; i < piece.byteLength; i += 2) heard.push(view.getInt16(i, true));
  });
  for (let i = 0; i < sound.length; i += 128) maker.add(sound.subarray(i, i + 128));
  maker.flush();
  expect(sizes.every((size) => size % 2 === 0 && size <= 32_000)).toBe(true);
  return heard;
}

it('sends 16,000 samples for each second, from any microphone', () => {
  for (const rate of [16_000, 44_100, 48_000]) {
    expect(pieces(rate, new Float32Array(rate))).toHaveLength(RATE);
  }
});

it('keeps a voice as it was, and never goes past the limits', () => {
  const second = Float32Array.from({ length: 48_000 }, (_, i) =>
    Math.sin((2 * Math.PI * 200 * i) / 48_000)
  );
  const heard = pieces(48_000, second);
  const crossings = heard.filter((value, i) => i > 0 && value >= 0 && heard[i - 1] < 0).length;
  expect(Math.abs(crossings - 200)).toBeLessThanOrEqual(1);
  const loud = pieces(48_000, new Float32Array(480).fill(3));
  expect(Math.max(...loud)).toBe(32_767);
  expect(Math.min(...pieces(48_000, new Float32Array(480).fill(-3)))).toBe(-32_768);
});

it('joins the phrases after what was already written', () => {
  const phrases = new Map([
    ['1', 'compara las versiones'],
    ['2', 'por KS'],
  ]);
  expect(joinPhrases('Por favor ', phrases)).toBe('Por favor compara las versiones por KS');
  phrases.set('2', 'por K S y AUC'); // a newer version of the same phrase
  expect(joinPhrases('', phrases)).toBe('compara las versiones por K S y AUC');
});
