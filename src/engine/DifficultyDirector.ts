/** What a listening exercise sounds like. The director moves these knobs, never the player. */
export interface ListeningSpec {
  readonly charWpm: number;
  readonly effectiveWpm: number;
  /** 0 clean line, 1 heavy static. */
  readonly noise: number;
  /** Characters per group or words per phrase. */
  readonly length: number;
  /** Tone pitch wobble in Hz, to prevent learning one exact pitch. */
  readonly pitchJitterHz: number;
}

/**
 * Keeps the player inside the flow channel. The target success rate is 0.85, the optimum for learning with
 * error driven algorithms (Wilson et al., 2019). A proportional controller moves a skill value in [0, 1],
 * a mercy rule eases off after two misses, and a streak rule raises the bar after five hits.
 * Skill maps to a ListeningSpec. Speed rises first for characters, last for the gaps (Farnsworth fades out).
 */
export class DifficultyDirector {
  static readonly TARGET = 0.85;
  private history: boolean[] = [];
  private hits = 0;
  private misses = 0;

  constructor(private skillValue = 0.05, private readonly windowSize = 8) {}

  get skill(): number {
    return this.skillValue;
  }

  get accuracy(): number {
    return this.history.length ? this.history.filter(Boolean).length / this.history.length : DifficultyDirector.TARGET;
  }

  record(ok: boolean): void {
    this.history.push(ok);
    if (this.history.length > this.windowSize) this.history.shift();
    this.hits = ok ? this.hits + 1 : 0;
    this.misses = ok ? 0 : this.misses + 1;
    let delta = ((ok ? 1 : 0) - DifficultyDirector.TARGET) * 0.06;
    if (this.misses >= 2) delta -= 0.08;
    if (this.hits >= 5) {
      delta += 0.05;
      this.hits = 0;
    }
    this.skillValue = Math.min(1, Math.max(0, this.skillValue + delta));
  }

  spec(): ListeningSpec {
    const s = this.skillValue;
    const charWpm = Math.round(12 + s * 16); // 12 to 28
    const effectiveWpm = Math.round(5 + s * (charWpm - 5)); // gaps close up as skill rises
    return {
      charWpm,
      effectiveWpm: Math.min(charWpm, effectiveWpm),
      noise: Math.round(Math.max(0, s - 0.35) * 100) / 100,
      length: 1 + Math.floor(s * 6),
      pitchJitterHz: Math.round(s * 60),
    };
  }
}
