import type { Puzzle } from "../content/levels.ts";

/** Pure puzzle checks and scoring for the story levels. No audio, no UI, so it is fully testable. */
export class StoryEngine {
  static normalize(s: string): string {
    return s.toUpperCase().replace(/\s+/g, "");
  }

  static check(p: Puzzle, answer: string | readonly string[] | boolean): boolean {
    switch (p.kind) {
      case "yesno":
        return answer === p.yes;
      case "pick":
        return typeof answer === "string" && answer === p.answer;
      case "type":
        return typeof answer === "string" && StoryEngine.normalize(answer) === StoryEngine.normalize(p.answer);
      case "send":
        return typeof answer === "string" && StoryEngine.normalize(answer) === StoryEngine.normalize(p.text);
      case "order":
        return Array.isArray(answer) && answer.length === p.answer.length && answer.every((a, i) => a === p.answer[i]);
    }
  }

  /** Three stars for a clean run. Slow replays and wrong answers cost a star each, down to one. */
  static stars(oilUsed: number, wrong: number): number {
    return Math.max(1, 3 - Math.min(2, oilUsed + Math.floor(wrong / 2)));
  }
}
