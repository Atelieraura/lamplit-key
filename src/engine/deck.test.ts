import { describe, expect, it } from "vitest";
import { Rng } from "../core/Rng.ts";
import { PracticeDeck } from "./PracticeDeck.ts";
import { ReviewScheduler } from "./ReviewScheduler.ts";

const none = new Map();

describe("PracticeDeck", () => {
  it("never repeats back to back even when misses are re-queued at random", () => {
    for (const size of [2, 3, 4, 6]) {
      const rng = new Rng(size * 11);
      const deck = new PracticeDeck(rng.next);
      const active = [..."KMURES"].slice(0, size);
      let prev = "";
      for (let i = 0; i < 3000; i += 1) {
        const c = deck.draw(active, none, 0, active[size - 1]);
        expect(c, `size ${size} draw ${i}`).not.toBe(prev);
        if (rng.next() < 0.4) deck.requeue(c); // a miss
        prev = c;
      }
    }
  });
  it("never deals the same character twice in a row, even with only four unlocked", () => {
    const deck = new PracticeDeck(new Rng(5).next);
    let prev = "";
    for (let i = 0; i < 2000; i += 1) {
      const c = deck.draw(["K", "M", "U", "R"], none, 0, "R");
      expect(c).not.toBe(prev);
      prev = c;
    }
  });
  it("deals every character evenly when few are unlocked", () => {
    const deck = new PracticeDeck(new Rng(9).next);
    const n: Record<string, number> = {};
    for (let i = 0; i < 400; i += 1) {
      const c = deck.draw(["K", "M", "U", "R"], none, 0, "R");
      n[c] = (n[c] ?? 0) + 1;
    }
    for (const c of ["K", "M", "U", "R"]) expect(n[c]).toBe(100);
  });
  it("gives the newest character only a modest edge once many are unlocked", () => {
    const deck = new PracticeDeck(new Rng(3).next);
    const active = [..."KMURESNAPTL"];
    let newest = 0;
    for (let i = 0; i < 1100; i += 1) if (deck.draw(active, none, 0, "L") === "L") newest += 1;
    expect(newest / 1100).toBeGreaterThan(1 / 11);
    expect(newest / 1100).toBeLessThan(0.2);
  });
  it("brings a missed character back soon, but not immediately", () => {
    const deck = new PracticeDeck(new Rng(1).next);
    const active = [..."KMURESNAP"];
    const first = deck.draw(active, none, 0, "P");
    deck.requeue(first, 3);
    const next = [0, 1, 2, 3, 4].map(() => deck.draw(active, none, 0, "P"));
    expect(next[0]).not.toBe(first);
    expect(next.slice(0, 5)).toContain(first);
  });
  it("adds a new character to the very next round", () => {
    const deck = new PracticeDeck(new Rng(2).next);
    deck.draw(["K", "M"], none, 0, "M");
    const seen = new Set(Array.from({ length: 6 }, () => deck.draw(["K", "M", "U"], none, 0, "U")));
    expect(seen.has("U")).toBe(true);
  });
  it("gives lapsed characters an extra card", () => {
    const states = new Map([["E", { ...ReviewScheduler.fresh(0), seen: 5, lapses: 3, box: 1, due: 0 }]]);
    const deck = new PracticeDeck(new Rng(4).next);
    const active = [..."KMURESNAP"];
    let e = 0;
    for (let i = 0; i < 1000; i += 1) if (deck.draw(active, states, 10, "P") === "E") e += 1;
    expect(e / 1000).toBeGreaterThan(1 / active.length);
  });
});
