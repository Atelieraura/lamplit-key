import { describe, expect, it } from "vitest";
import { LEVELS } from "./levels.ts";
import { SENTENCES, WORDS } from "./phrases.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { StoryEngine } from "../engine/StoryEngine.ts";
import { EarSession, STAGES } from "../engine/EarSession.ts";
import { SaveStore } from "../core/SaveStore.ts";

describe("content", () => {
  it("has ten levels, numbered in order", () => {
    expect(LEVELS.map((l) => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("every transmission encodes completely", () => {
    for (const l of LEVELS) for (const s of l.steps) {
      const clean = s.transmission.replace(/\s+/g, "");
      expect(MorseCodec.encode(s.transmission).flat().length).toBe(clean.length);
    }
  });
  it("every answer is reachable from what is sent or offered", () => {
    for (const l of LEVELS) for (const s of l.steps) {
      const p = s.puzzle;
      if (p.kind === "pick") expect(p.options).toContain(p.answer);
      if (p.kind === "order") p.answer.forEach((a) => { expect(p.options).toContain(a); expect(s.transmission).toContain(a); });
      if (p.kind === "type") expect(s.transmission.replace(/\s/g, "")).toContain(p.answer);
      if (p.kind === "send") expect(s.transmission).toContain(p.text);
      if (p.kind === "yesno") expect(s.transmission).toBe(p.yes ? "T" : "E");
      expect(StoryEngine.check(p, p.kind === "yesno" ? p.yes : p.kind === "pick" ? p.answer : p.kind === "order" ? p.answer : p.kind === "type" ? p.answer : p.text)).toBe(true);
    }
  });
  it("phrase banks only use sendable characters", () => {
    for (const t of [...WORDS, ...SENTENCES]) expect([...t.replace(/ /g, "")].every((c) => MorseCodec.has(c))).toBe(true);
  });
  it("scores stars", () => {
    expect(StoryEngine.stars(0, 0)).toBe(3);
    expect(StoryEngine.stars(1, 2)).toBe(1);
  });
  it("ear session builds trials for every stage and grades them", () => {
    const store = SaveStore.shared;
    const ses = new EarSession(store, 42);
    for (let st = 0; st < STAGES.length; st += 1) {
      const t = ses.next(st);
      expect(t.text.length).toBeGreaterThan(0);
      expect(ses.grade(t, t.text).ok).toBe(true);
    }
  });
});
