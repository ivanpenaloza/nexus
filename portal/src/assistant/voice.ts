const RATE = 8000; // enough for the pitch of a voice
const FRAME = 320; // samples in each look at the sound: 40 milliseconds
const PITCH = { shortest: 20, longest: 114 }; // samples of one wave, from 400 down to 70 a second
const LIKENESS = 0.55; // how much a wave is like the next one: noise stays far below
const LOUDER = 8; // decibels over the noise of the room
const FAINTEST = -52; // decibels: under this nobody is speaking to the microphone
const START = 4; // frames in a row with a pitch that continues: a knock never has them
const SAME_PITCH = 1.2;
const HOLD = 9; // frames: the soft sounds and small pauses inside a sentence
const STEADY = { frames: 12, range: 2 }; // a fan or a hum does not change; a voice does
// A voice glides: its pitch changes in every frame. A hum keeps it, and a note jumps and stays.
const GLIDES = { step: 1.002, whole: 1.015 };
const RUMBLE = 0.92; // takes away what is under a voice, as steps or the wind on the microphone
const NOT_UNDERSTOOD = 50; // frames, 2 seconds: with no word written, it was not a person

/**
 * Tells a person who speaks from every other sound, and how loud they are, from 0 to 1.
 * Loudness is not enough: keys, a door or a fan are loud too. A voice is made of waves that
 * repeat, as its pitch, and that change from one moment to the next. Music can be like that too,
 * so if no word is understood in a few seconds, it is quiet until there is one.
 */
export class Voice {
  private sum = 0;
  private count = 0;
  private position = 0;
  private frame: number[] = [];
  private room = FAINTEST;
  private pitches: number[] = [];
  private before = { sound: 0, clean: 0 };
  private notUnderstood = 0;
  private recent: number[] = [];
  private hold = 0;

  constructor(
    private readonly rate: number,
    private readonly onLevel: (level: number) => void
  ) {}

  /** Words were written from what was heard. */
  understood() {
    this.notUnderstood = 0;
  }

  add(samples: Float32Array) {
    for (const sample of samples) {
      this.sum += sample;
      this.count += 1;
      this.position += RATE;
      if (this.position < this.rate) continue;
      this.position -= this.rate;
      const sound = this.sum / this.count;
      const clean = sound - this.before.sound + RUMBLE * this.before.clean;
      this.before = { sound, clean };
      this.frame.push(clean);
      this.sum = this.count = 0;
      if (this.frame.length < FRAME) continue;
      this.onLevel(this.look(this.frame));
      this.frame = [];
    }
  }

  private look(frame: number[]): number {
    const middle = frame.reduce((sum, value) => sum + value, 0) / FRAME;
    const wave = frame.map((value) => value - middle);
    const power = wave.reduce((sum, value) => sum + value * value, 0) / FRAME;
    const loudness = 10 * Math.log10(power + 1e-10);

    this.recent = [...this.recent, loudness].slice(-STEADY.frames);
    const isSteady =
      this.recent.length === STEADY.frames &&
      Math.max(...this.recent) - Math.min(...this.recent) < STEADY.range;

    const isLoud = loudness > Math.max(this.room + LOUDER, FAINTEST);
    const { pitch, like } = isLoud && !isSteady ? likeness(wave) : { pitch: 0, like: 0 };
    const isVoiced = like > LIKENESS;
    const last = this.pitches.at(-1) ?? pitch;
    const continues = ratio(pitch, last) <= SAME_PITCH;
    if (!isVoiced) this.pitches = [];
    else this.pitches = [...(continues ? this.pitches : []), pitch].slice(-START);
    const moved = ratio(Math.max(...this.pitches), Math.min(...this.pitches));
    const starts =
      this.pitches.length === START &&
      moved > GLIDES.whole &&
      this.pitches.every((one, i) => !i || ratio(one, this.pitches[i - 1]) > GLIDES.step);
    // Once they are speaking, less is enough: the end of a word is short and almost flat.
    const goesOn = this.hold > 0 && this.pitches.length > 1 && moved > GLIDES.step;
    if (starts || goesOn) this.hold = HOLD;
    else this.hold = Math.max(0, this.hold - 1);
    if (isSteady) this.hold = 0;

    // The noise of the room: it falls at once, and rises only with what is not a voice.
    if (loudness < this.room || isSteady) this.room = loudness;
    else if (!this.hold) this.room += (loudness - this.room) * 0.05;
    this.room = Math.max(this.room, -75);

    if (!this.hold) return 0;
    this.notUnderstood += 1;
    if (this.notUnderstood > NOT_UNDERSTOOD) return 0;
    return Math.max(0, Math.min(1, (loudness - Math.max(this.room, FAINTEST - 8)) / 50));
  }
}

const ratio = (one: number, other: number) => Math.max(one, other) / Math.min(one, other);

/** How much the wave is like itself one pitch later: near 1 in a vowel, near 0 in noise. */
function likeness(wave: number[]): { pitch: number; like: number } {
  const likes: number[] = [];
  let best = { pitch: 0, like: 0 };
  for (let lag = PITCH.shortest; lag <= PITCH.longest; lag += 1) {
    let [both, first, second] = [0, 0, 0];
    for (let i = 0; i + lag < wave.length; i += 1) {
      both += wave[i] * wave[i + lag];
      first += wave[i] * wave[i];
      second += wave[i + lag] * wave[i + lag];
    }
    const like = both / Math.sqrt(first * second + 1e-20);
    likes[lag] = like;
    // Two pitches later it is as much alike, so a longer one has to be clearly better.
    if (like > best.like + 0.03) best = { pitch: lag, like };
  }
  while (likes[best.pitch + 1] > likes[best.pitch]) best.pitch += 1;
  // The true top is between two samples: without this, a pitch that moves a little seems still.
  const [left, top, right] = [-1, 0, 1].map((step) => likes[best.pitch + step] ?? 0);
  const bend = left - 2 * top + right;
  const between = bend < 0 && left && right ? (left - right) / (2 * bend) : 0;
  return { pitch: best.pitch + between, like: best.like };
}

const QUIET: readonly number[] = [0, 0, 0, 0, 0];

/** The last levels of the voice, for the bars beside the microphone. */
export class Levels {
  private levels = QUIET;
  private readonly watchers = new Set<() => void>();

  readonly read = () => this.levels;
  readonly watch = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => void this.watchers.delete(watcher);
  };
  readonly push = (level: number) => {
    const next = [...this.levels.slice(1), level];
    this.change(next.some((one) => one > 0) ? next : QUIET);
  };
  readonly clear = () => this.change(QUIET);

  private change(levels: readonly number[]) {
    if (levels === this.levels) return; // in silence nothing is drawn again
    this.levels = levels;
    this.watchers.forEach((watcher) => watcher());
  }
}
