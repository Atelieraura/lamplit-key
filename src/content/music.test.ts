import { describe, expect, it } from "vitest";
import manifestJson from "../../public/music/music-manifest.json";
import { LEVELS } from "./levels.ts";

type Track = { file: string; title: string; loopStart: number; loopEnd: number; duration: number };
const tracks = manifestJson.tracks as Record<string, Track>;
const files = Object.keys(import.meta.glob("../../public/music/*.m4a")).map((f) => f.split("/").pop());

describe("album", () => {
  it("has a menu theme and exactly one track per level", () => {
    expect(Object.keys(tracks)).toEqual(["menu", ...LEVELS.map((l) => l.id)]);
  });
  it("every file exists and has a valid loop region inside it", () => {
    for (const [id, t] of Object.entries(tracks)) {
      expect(files, id).toContain(t.file);
      expect(t.loopStart).toBeGreaterThan(0);
      expect(t.loopEnd).toBeGreaterThan(t.loopStart + 20);
      expect(t.duration).toBeGreaterThan(t.loopEnd);
    }
  });
  it("every title is unique, so it really is an album", () => {
    const titles = Object.values(tracks).map((t) => t.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
