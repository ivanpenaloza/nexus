import { expect, it, vi } from 'vitest';

import { Levels, Voice } from '../voice';

const RATE = 48_000;

/** Sounds made with numbers, always the same ones. */
let seed = 7;
const random = () => {
  seed = (seed * 16_807) % 2_147_483_647;
  return (seed / 2_147_483_647) * 2 - 1;
};
const sound = (seconds: number, at: (time: number) => number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE));
const silence = (seconds: number) => sound(seconds, () => random() * 0.0004);
const noise = (seconds: number, loud: number) => sound(seconds, () => random() * loud);

/** Vowels at a pitch that goes up and down, four syllables a second. */
const speech = (seconds: number, loud = 0.2, pitch = 130) => {
  let turn = 0;
  return sound(seconds, (time) => {
    turn += (pitch * (1 + 0.12 * Math.sin(2 * Math.PI * 1.3 * time))) / RATE;
    const wave = [1, 2, 3, 4, 5, 6].reduce(
      (sum, n) => sum + Math.sin(2 * Math.PI * n * turn) / n,
      0
    );
    return loud * wave * (0.15 + 0.85 * Math.abs(Math.sin(Math.PI * 4 * time))) + random() * 0.001;
  });
};

function levelsOf(...sounds: Float32Array[]): number[][] {
  const levels: number[] = [];
  const voice = new Voice(RATE, (level) => levels.push(level));
  return sounds.map((one) => {
    const from = levels.length;
    for (let i = 0; i < one.length; i += 128) voice.add(one.subarray(i, i + 128));
    return levels.slice(from);
  });
}
const share = (levels: number[]) => levels.filter((level) => level > 0).length / levels.length;

it('is still in silence', () => {
  expect(share(levelsOf(silence(3))[0])).toBe(0);
});

it('moves when a person speaks, and stops when they stop', () => {
  for (const pitch of [100, 130, 220, 300]) {
    const [, speaking, after] = levelsOf(silence(1), speech(2, 0.2, pitch), silence(2));
    expect(share(speaking)).toBeGreaterThan(0.8);
    expect(share(after.slice(10))).toBe(0); // less than half a second later
  }
});

it('hears someone who speaks from the first moment, or softly', () => {
  expect(share(levelsOf(speech(2))[0])).toBeGreaterThan(0.8);
  expect(share(levelsOf(silence(1), speech(2, 0.02))[1])).toBeGreaterThan(0.6);
});

it('does not move with other noises, even when they are loud', () => {
  const keys = sound(3, (time) => (time % 0.25 < 0.012 ? random() * 0.7 : random() * 0.001));
  const fan = noise(3, 0.1);
  const door = sound(1, (time) => random() * 0.9 * Math.exp(-time * 12));
  for (const other of [keys, fan, door]) {
    expect(share(levelsOf(silence(1), other)[1])).toBe(0);
  }
  const hum = sound(4, (time) => 0.1 * Math.sin(2 * Math.PI * 120 * time));
  expect(share(levelsOf(silence(1), hum)[1].slice(15))).toBe(0);
});

it('does not move with rumble, a hum that comes and goes, or music', () => {
  let deep = 0;
  const rumble = sound(4, () => (deep += 0.002 * (random() - deep)) * 30);
  const hum = sound(4, (time) => {
    const wave = Math.sin(2 * Math.PI * 120 * time) + 0.4 * Math.sin(2 * Math.PI * 240 * time);
    return 0.1 * wave * (1 + 0.6 * Math.sin(2 * Math.PI * 0.9 * time));
  });
  const notes = [262, 330, 392, 294, 349, 440];
  const music = sound(4, (time) => {
    const now = Math.floor(time * 2);
    const chord = [0, 2, 4].map((n) => Math.sin(2 * Math.PI * notes[(now + n) % 6] * time));
    return 0.1 * chord.reduce((sum, value) => sum + value) * Math.exp(-2 * ((time * 2) % 1));
  });
  for (const other of [rumble, hum, music]) {
    expect(share(levelsOf(silence(1), other)[1])).toBe(0);
  }
});

it('is quiet after 2 seconds without a word, until one is understood', () => {
  const levels: number[] = [];
  const voice = new Voice(RATE, (level) => levels.push(level));
  const hear = (seconds: number) => {
    const from = levels.length;
    voice.add(speech(seconds)); // as a song without words, which moves like a voice
    return share(levels.slice(from));
  };
  expect(hear(2)).toBeGreaterThan(0.8);
  hear(2);
  expect(hear(2)).toBe(0);
  voice.understood();
  expect(hear(2)).toBeGreaterThan(0.8);
});

it('hears a person over the noise of a fan', () => {
  const [voice, fan] = [speech(2, 0.25), noise(2, 0.03)];
  const both = voice.map((value, i) => value + fan[i]);
  expect(share(levelsOf(noise(2, 0.03), both)[1])).toBeGreaterThan(0.7);
});

it('is higher the louder they speak', () => {
  const mean = (loud: number) => {
    const levels = levelsOf(silence(1), speech(2, loud))[1];
    return levels.reduce((sum, level) => sum + level, 0) / levels.length;
  };
  expect(mean(0.3)).toBeGreaterThan(mean(0.03) + 0.2);
});

it('draws nothing again while it is quiet', () => {
  const levels = new Levels();
  const drawn = vi.fn();
  levels.watch(drawn);
  levels.push(0);
  expect(drawn).not.toHaveBeenCalled();
  levels.push(0.5);
  expect(levels.read().at(-1)).toBe(0.5);
  [0, 0, 0, 0, 0].forEach(levels.push);
  expect(levels.read()).toEqual([0, 0, 0, 0, 0]);
  const times = drawn.mock.calls.length;
  levels.push(0);
  expect(drawn).toHaveBeenCalledTimes(times);
});
