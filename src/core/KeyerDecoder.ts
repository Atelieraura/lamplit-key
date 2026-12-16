import { MorseCodec } from "./MorseCodec.ts";
import { TimingModel } from "./Timing.ts";

export type DecoderEvent =
  | { readonly type: "symbol"; readonly symbol: "." | "-"; readonly pending: string }
  | { readonly type: "char"; readonly char: string; readonly code: string }
  | { readonly type: "space" };

/**
 * Decodes a hand-keyed signal (press and release times) into text.
 *
 * Operators never send perfectly, so the decoder keeps a running estimate of the dit length and
 * classifies each press and gap against it. The estimate adapts from the player's own rhythm.
 * Time is always passed in, never read from a clock, so the decoder is deterministic and testable.
 */
export class KeyerDecoder {
  private unit: number;
  private down: number | null = null;
  private lastUp: number | null = null;
  private pending = "";
  private spaceSent = true;

  constructor(startWpm = 12) {
    this.unit = TimingModel.unitMs(startWpm);
  }

  get unitMs(): number {
    return this.unit;
  }

  get wpm(): number {
    return 1200 / this.unit;
  }

  get pendingCode(): string {
    return this.pending;
  }

  press(now: number): DecoderEvent[] {
    const out = this.collect(now);
    this.down = now;
    return out;
  }

  release(now: number): DecoderEvent[] {
    if (this.down === null) return [];
    const d = Math.max(0, now - this.down);
    this.down = null;
    this.lastUp = now;
    const dah = d >= this.unit * 2;
    this.adapt(d, dah);
    const symbol = dah ? "-" : ".";
    this.pending += symbol;
    this.spaceSent = false;
    return [{ type: "symbol", symbol, pending: this.pending }];
  }

  /** Call regularly while idle. Closes a character after a character gap and a word after a word gap. */
  tick(now: number): DecoderEvent[] {
    return this.collect(now);
  }

  /**
   * Sets the dit length from a few deliberate dits (the in game calibration step). One lone press cannot tell a slow dit
   * from a fast dah, so the game asks for a short steady rhythm first and takes the median.
   */
  calibrate(ditDurations: readonly number[]): void {
    if (ditDurations.length < 3) return;
    const sorted = [...ditDurations].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] as number;
    this.unit = Math.min(TimingModel.unitMs(TimingModel.MIN_WPM), Math.max(TimingModel.unitMs(TimingModel.MAX_WPM), median));
  }

  reset(): void {
    this.down = null;
    this.lastUp = null;
    this.pending = "";
    this.spaceSent = true;
  }

  private collect(now: number): DecoderEvent[] {
    const out: DecoderEvent[] = [];
    if (this.down !== null || this.lastUp === null) return out;
    const gap = now - this.lastUp;
    if (this.pending && gap >= this.unit * 2.4) {
      out.push({ type: "char", char: MorseCodec.decodeChar(this.pending), code: this.pending });
      this.pending = "";
    }
    if (!this.pending && !this.spaceSent && gap >= this.unit * 5.5) {
      out.push({ type: "space" });
      this.spaceSent = true;
    }
    return out;
  }

  private adapt(duration: number, dah: boolean): void {
    const sample = dah ? duration / 3 : duration;
    const next = this.unit * 0.8 + sample * 0.2;
    this.unit = Math.min(TimingModel.unitMs(TimingModel.MIN_WPM), Math.max(TimingModel.unitMs(TimingModel.MAX_WPM), next));
  }
}
