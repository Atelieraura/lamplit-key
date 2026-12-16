/**
 * Standard Morse timing. One unit is the length of a dit. The word PARIS is exactly 50 units,
 * so speed in words per minute gives unit = 1200 / wpm milliseconds.
 *
 * Farnsworth timing keeps characters fast and stretches only the gaps, which is how every serious
 * training method teaches ear recognition.
 */
export interface Timing {
  readonly unitMs: number;
  readonly dit: number;
  readonly dah: number;
  readonly intraGap: number;
  readonly charGap: number;
  readonly wordGap: number;
}

export class TimingModel {
  static readonly MIN_WPM = 5;
  static readonly MAX_WPM = 40;

  static unitMs(wpm: number): number {
    const w = Math.min(TimingModel.MAX_WPM, Math.max(TimingModel.MIN_WPM, wpm));
    return 1200 / w;
  }

  /** `charWpm` sets the speed of the symbols, `effectiveWpm` the overall speed (<= charWpm). */
  static build(charWpm: number, effectiveWpm: number = charWpm): Timing {
    const unit = TimingModel.unitMs(charWpm);
    const eff = Math.min(effectiveWpm, charWpm);
    // ARRL Farnsworth: `ta` is the total gap time of one PARIS word, shared by 19 gap units (4 x 3 + 1 x 7).
    const ta = eff >= charWpm ? 0 : (60 * charWpm - 37.2 * eff) / (charWpm * eff);
    const gapUnit = eff >= charWpm ? unit : (ta * 1000) / 19;
    return {
      unitMs: unit,
      dit: unit,
      dah: unit * 3,
      intraGap: unit,
      charGap: eff >= charWpm ? unit * 3 : gapUnit * 3,
      wordGap: eff >= charWpm ? unit * 7 : gapUnit * 7,
    };
  }
}

export interface KeyEvent {
  /** Offset from the start of the message in milliseconds. */
  readonly atMs: number;
  readonly durationMs: number;
}

export class MessagePlanner {
  /** Turns encoded words into a list of key-down intervals. Pure and deterministic. */
  static plan(words: readonly (readonly string[])[], timing: Timing): { events: KeyEvent[]; totalMs: number } {
    const events: KeyEvent[] = [];
    let t = 0;
    words.forEach((word, wi) => {
      word.forEach((code, ci) => {
        for (let i = 0; i < code.length; i += 1) {
          const d = code[i] === "-" ? timing.dah : timing.dit;
          events.push({ atMs: t, durationMs: d });
          t += d;
          if (i < code.length - 1) t += timing.intraGap;
        }
        if (ci < word.length - 1) t += timing.charGap;
      });
      if (wi < words.length - 1) t += timing.wordGap;
    });
    return { events, totalMs: t };
  }
}
