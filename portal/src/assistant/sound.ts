/** What the speech service hears: 16 bits, one channel, 16,000 samples a second. */
export const RATE = 16_000;
const PIECE = RATE / 10; // samples in what is sent each time: a tenth of a second

/**
 * Turns the sound of the browser, whatever its rate, into pieces for the speech service.
 * Each new sample is the average of the ones it replaces, so high tones do not become noise.
 */
export class SoundPieces {
  private sum = 0;
  private count = 0;
  private position = 0;
  private piece: number[] = [];

  constructor(
    private readonly rate: number,
    private readonly send: (piece: ArrayBuffer) => void
  ) {}

  add(samples: Float32Array) {
    for (const sample of samples) {
      this.sum += sample;
      this.count += 1;
      this.position += RATE;
      if (this.position < this.rate) continue;
      this.position -= this.rate;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.piece.push(Math.round(value * (value < 0 ? 0x8000 : 0x7fff)));
      this.sum = this.count = 0;
      if (this.piece.length === PIECE) this.flush();
    }
  }

  /** Sends what is left. */
  flush() {
    if (!this.piece.length) return;
    const bytes = new DataView(new ArrayBuffer(this.piece.length * 2));
    this.piece.forEach((value, index) => bytes.setInt16(index * 2, value, true));
    this.send(bytes.buffer);
    this.piece = [];
  }
}

/** The phrases heard so far as one text. A newer version of a phrase replaces the older one. */
export function joinPhrases(before: string, phrases: Map<string, string>): string {
  return [before.trim(), ...phrases.values()].filter(Boolean).join(' ');
}
