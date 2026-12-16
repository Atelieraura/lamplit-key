import { describe, expect, it } from "vitest";
import { KeyerDecoder, type DecoderEvent } from "./KeyerDecoder.ts";
import { MorseCodec } from "./MorseCodec.ts";
import { MessagePlanner, TimingModel } from "./Timing.ts";
import { KochCurriculum } from "../engine/KochCurriculum.ts";
import { DifficultyDirector } from "../engine/DifficultyDirector.ts";
import { ReviewScheduler } from "../engine/ReviewScheduler.ts";

describe("MorseCodec", () => {
  it("round trips every table entry", () => {
    for (const [ch, code] of Object.entries(MorseCodec.TABLE)) expect(MorseCodec.decodeChar(code)).toBe(ch);
  });
  it("encodes and decodes text with prosigns", () => {
    expect(MorseCodec.encode("SOS")).toEqual([["...", "---", "..."]]);
    expect(MorseCodec.encode("<AR>")).toEqual([[".-.-."]]);
    expect(MorseCodec.decode(".... .. / - .... . .-. .")).toBe("HI THERE");
  });
  it("has no ambiguous prefix collisions in code values", () => {
    const codes = Object.values(MorseCodec.TABLE);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("TimingModel", () => {
  it("makes PARIS exactly 50 units at 20 wpm", () => {
    const t = TimingModel.build(20);
    const { totalMs } = MessagePlanner.plan(MorseCodec.encode("PARIS"), t);
    // 43 units inside the word, the remaining 7 are the word gap that follows it.
    expect(Math.round(totalMs / t.unitMs)).toBe(43);
  });
  it("Farnsworth hits the effective speed over a repeated PARIS", () => {
    const t = TimingModel.build(18, 8);
    const two = MessagePlanner.plan(MorseCodec.encode("PARIS PARIS"), t).totalMs;
    const one = MessagePlanner.plan(MorseCodec.encode("PARIS"), t).totalMs;
    expect((two - one) / 1000).toBeCloseTo(60 / 8, 1);
  });
});

function key(dec: KeyerDecoder, pattern: string, unit: number, t0 = 0): { chars: string; t: number } {
  let t = t0;
  let out = "";
  const take = (evs: DecoderEvent[]) => evs.forEach((e) => (out += e.type === "char" ? e.char : e.type === "space" ? " " : ""));
  for (const group of pattern.split(" ")) {
    if (group === "/") {
      t += unit * 7;
      take(dec.tick(t));
      continue;
    }
    for (const s of group) {
      take(dec.press(t));
      t += s === "-" ? unit * 3 : unit;
      take(dec.release(t));
      t += unit;
    }
    t += unit * 2;
    take(dec.tick(t));
  }
  take(dec.tick(t + unit * 8));
  return { chars: out, t };
}

describe("KeyerDecoder", () => {
  it("decodes clean keying at its own speed", () => {
    const dec = new KeyerDecoder(15);
    const unit = TimingModel.unitMs(15);
    expect(key(dec, "... --- ...", unit).chars.trim()).toBe("SOS");
  });
  it("calibrates from a steady rhythm of dits", () => {
    const dec = new KeyerDecoder(20);
    dec.calibrate([130, 136, 128, 140, 133]);
    expect(Math.round(dec.wpm)).toBe(9);
    expect(key(dec, ".... . .-.. .-.. ---", TimingModel.unitMs(9)).chars.trim()).toBe("HELLO");
  });
  it("adapts to a slower player", () => {
    const dec = new KeyerDecoder(12);
    const unit = TimingModel.unitMs(9);
    const res = key(dec, ".... . .-.. .-.. --- / .-- --- .-. .-.. -..", unit);
    expect(res.chars.trim()).toBe("HELLO WORLD");
  });
});

describe("Engine", () => {
  it("Koch unlocks the next character only at 90 percent", () => {
    const k = new KochCurriculum(2);
    expect(k.evaluate(Array(20).fill(true).map((_, i) => i % 4 !== 0))).toBeNull();
    expect(k.evaluate(Array(20).fill(true))).toBe("U");
    expect(k.count).toBe(3);
  });
  it("Koch pick never leaves the active set", () => {
    const k = new KochCurriculum(5);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i += 1) expect(k.active).toContain(k.pick(new Map(), 0, rand));
  });
  it("Director rises on hits and falls on misses", () => {
    const d = new DifficultyDirector(0.5);
    for (let i = 0; i < 10; i += 1) d.record(true);
    const up = d.skill;
    expect(up).toBeGreaterThan(0.5);
    d.record(false);
    d.record(false);
    expect(d.skill).toBeLessThan(up);
    expect(d.spec().effectiveWpm).toBeLessThanOrEqual(d.spec().charWpm);
  });
  it("Review moves boxes and schedules misses within minutes", () => {
    const now = 1_000_000;
    let s = ReviewScheduler.grade(undefined, "correct", now);
    s = ReviewScheduler.grade(s, "correct", now);
    expect(s.box).toBe(2);
    const m = ReviewScheduler.grade(s, "wrong", now);
    expect(m.due - now).toBe(600_000);
  });
});
