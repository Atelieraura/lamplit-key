import { SENTENCES, WORDS } from "../content/phrases.ts";
import { Rng } from "../core/Rng.ts";
import { SaveStore, type SaveData } from "../core/SaveStore.ts";
import { DifficultyDirector, type ListeningSpec } from "./DifficultyDirector.ts";
import { KochCurriculum } from "./KochCurriculum.ts";
import { PracticeDeck } from "./PracticeDeck.ts";
import { ReviewScheduler, type ItemState } from "./ReviewScheduler.ts";

export const STAGES = [
  { name: "Long or short", blurb: "A long sound means yes, a short one means no.", goal: 10 },
  { name: "First letters", blurb: "One letter at a time. A new letter joins when you are sure of the last.", goal: 0 },
  { name: "Groups", blurb: "Short runs of letters you already know.", goal: 25 },
  { name: "Words", blurb: "Whole words, from short to long.", goal: 25 },
  { name: "Sentences", blurb: "Full messages at real speed.", goal: 0 },
] as const;

export interface Trial {
  stage: number;
  text: string;
  spec: ListeningSpec;
}

export interface Outcome {
  ok: boolean;
  expected: string;
  unlocked: string | null;
}

/** Builds and grades ear training trials. Reads and writes progress through SaveStore. */
export class EarSession {
  private readonly rng: Rng;
  private readonly koch: KochCurriculum;
  private readonly director: DifficultyDirector;
  private readonly deck: PracticeDeck;
  private lastText = "";

  constructor(private readonly store: SaveStore = SaveStore.shared, seed?: number) {
    this.rng = new Rng(seed);
    this.deck = new PracticeDeck(this.rng.next);
    const d = store.snapshot.ear;
    this.koch = new KochCurriculum(d.count);
    this.director = new DifficultyDirector(d.skill);
  }

  get active(): ReadonlySet<string> {
    return new Set(this.koch.active);
  }

  get kochCount(): number {
    return this.koch.count;
  }

  get skill(): number {
    return this.director.skill;
  }

  static unlocked(d: SaveData, stage: number): boolean {
    if (stage === 0) return true;
    const prev = stage - 1;
    if (prev === 1) return d.ear.count >= 10;
    const goal = STAGES[prev]?.goal ?? 0;
    return (d.ear.tally[prev] ?? 0) >= goal && goal > 0;
  }

  next(stage: number): Trial {
    const spec = this.director.spec();
    const states = new Map(Object.entries(this.store.snapshot.ear.items));
    const draw = () => this.deck.draw(this.koch.active, states, Date.now(), this.koch.newest);
    let text = "";
    for (let tries = 0; tries < 6; tries += 1) {
      if (stage === 0) text = this.rng.next() < 0.5 ? "E" : "T";
      else if (stage === 1) text = draw();
      else if (stage === 2) text = Array.from({ length: Math.max(2, Math.min(5, spec.length)) }, draw).join("");
      else if (stage === 3) {
        const max = 3 + Math.floor(this.director.skill * 8);
        const pool = WORDS.filter((w) => w.length <= max);
        text = this.rng.pick(pool.length ? pool : WORDS);
      } else text = this.rng.pick(SENTENCES);
      if (text !== this.lastText || stage === 0) break; // never the same trial twice in a row (stage 0 has only two answers)
    }
    this.lastText = text;
    return { stage, text, spec };
  }

  grade(trial: Trial, answer: string): Outcome {
    const expected = trial.text;
    const ok = answer.replace(/\s+/g, "").toUpperCase() === expected.replace(/\s+/g, "");
    let unlocked: string | null = null;
    const now = Date.now();
    this.director.record(ok);
    this.store.update((d) => {
      d.ear.skill = this.director.skill;
      d.ear.tally[trial.stage] = (d.ear.tally[trial.stage] ?? 0) + (ok ? 1 : 0);
      if (trial.stage === 1 || trial.stage === 2) {
        const chars = [...new Set(expected)];
        if (!ok) for (const c of chars) this.deck.requeue(c);
        for (const c of chars) {
          const prev: ItemState | undefined = d.ear.items[c];
          d.ear.items[c] = ReviewScheduler.grade(prev, ok ? "correct" : "wrong", now, this.rng.next());
        }
      }
      if (trial.stage === 1) {
        d.ear.recent.push(ok);
        if (d.ear.recent.length > 24) d.ear.recent.shift();
        unlocked = this.koch.evaluate(d.ear.recent);
        if (unlocked) {
          d.ear.count = this.koch.count;
          d.ear.recent = [];
        }
      }
    });
    return { ok, expected, unlocked };
  }
}
