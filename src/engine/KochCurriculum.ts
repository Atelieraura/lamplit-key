import { ReviewScheduler, type ItemState } from "./ReviewScheduler.ts";

/**
 * Koch method: characters are sent at full speed from the first minute, and one new character is added only when
 * the current set is copied at 90 percent or better. The order below is the common Koch order, which separates
 * look alike sounds early.
 */
export class KochCurriculum {
  static readonly ORDER = "KMURESNAPTLWI.JZ=FOY,VG5/Q92H38B?47C1D60X".split("");
  static readonly PASS_ACCURACY = 0.9;
  static readonly MIN_SAMPLES = 20;

  constructor(private unlockedCount = 2) {}

  get count(): number {
    return this.unlockedCount;
  }

  get active(): readonly string[] {
    return KochCurriculum.ORDER.slice(0, this.unlockedCount);
  }

  get newest(): string {
    return KochCurriculum.ORDER[this.unlockedCount - 1] as string;
  }

  get complete(): boolean {
    return this.unlockedCount >= KochCurriculum.ORDER.length;
  }

  /** Advances when the recent window of answers clears the bar. Returns the newly unlocked character, if any. */
  evaluate(recent: readonly boolean[]): string | null {
    if (this.complete || recent.length < KochCurriculum.MIN_SAMPLES) return null;
    const acc = recent.filter(Boolean).length / recent.length;
    if (acc < KochCurriculum.PASS_ACCURACY) return null;
    this.unlockedCount += 1;
    return this.newest;
  }

  /**
   * Picks the next training character: the newest character half the time while it is fresh, otherwise a
   * weighted draw that favours due and lapsed characters. `rand` is injected so tests stay deterministic.
   */
  pick(states: ReadonlyMap<string, ItemState>, now: number, rand: () => number): string {
    const active = this.active;
    const st = states.get(this.newest);
    if (active.length > 1 && (!st || st.box <= 2) && rand() < 0.5) return this.newest;
    const weights = active.map((c) => {
      const s = states.get(c);
      if (!s) return 3;
      const due = ReviewScheduler.isDue(s, now) ? 2 : 0;
      return Math.max(0.2, 1 + due + s.lapses * 0.5 - s.box * 0.12);
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    for (let i = 0; i < active.length; i += 1) {
      r -= weights[i] as number;
      if (r <= 0) return active[i] as string;
    }
    return active[active.length - 1] as string;
  }
}
