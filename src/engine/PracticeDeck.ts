import { ReviewScheduler, type ItemState } from "./ReviewScheduler.ts";

/**
 * Chooses what to practise next, the way a well shuffled deck of cards does.
 *
 * Why not pure random? Random picks repeat, and with only a few characters unlocked the same one keeps coming back.
 * Why not "weighted random"? A heavy weight on the newest character makes it dominate the session.
 *
 * Instead the deck holds one card for every unlocked character, shuffles, and deals them out. Rules:
 *  - a character is never dealt twice in a row (unless it is the only one unlocked)
 *  - every character appears once per round, so nothing is neglected
 *  - the newest character, and characters that are due for review or were missed before, get one extra card
 *    per round once there are enough characters for that not to crowd the rest out
 *  - a character that was just missed is slipped back in a few cards ahead (`requeue`), so it returns soon, but not
 *    immediately
 * The random source is injected, so the deck is deterministic in tests.
 */
export class PracticeDeck {
  private bag: string[] = [];
  private last: string | undefined;
  private signature = "";

  constructor(private readonly rand: () => number) {}

  draw(active: readonly string[], states: ReadonlyMap<string, ItemState>, now: number, newest?: string): string {
    if (active.length === 0) return "";
    const sig = active.join("");
    if (sig !== this.signature) {
      this.signature = sig; // the unlocked set changed, deal a fresh round that includes the new character
      this.bag = [];
    }
    if (this.bag.length === 0) this.bag = this.round(active, states, now, newest);
    let idx = this.bag.findIndex((c) => c !== this.last);
    if (idx < 0 && active.length > 1) {
      // everything left is the card just dealt (a missed character re-queued into a nearly empty deck): deal a new round
      this.bag.push(...this.round(active, states, now, newest));
      idx = this.bag.findIndex((c) => c !== this.last);
    }
    if (idx < 0) idx = 0; // only possible when a single character is unlocked
    const [card] = this.bag.splice(idx, 1);
    this.last = card as string;
    return this.last;
  }

  /** Brings a missed character back after about `ahead` other cards. */
  requeue(ch: string, ahead = 3): void {
    const at = Math.min(ahead, this.bag.length);
    this.bag.splice(at, 0, ch);
    this.separate(this.bag);
  }

  private round(active: readonly string[], states: ReadonlyMap<string, ItemState>, now: number, newest?: string): string[] {
    const cards = [...active];
    if (active.length >= 6) {
      if (newest) {
        const s = states.get(newest);
        if (!s || s.box <= 2) cards.push(newest);
      }
      for (const c of active) {
        const s = states.get(c);
        if (c !== newest && s && (s.lapses > 0 || ReviewScheduler.isDue(s, now)) && s.box < 5) cards.push(c);
      }
    }
    for (let i = cards.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rand() * (i + 1));
      [cards[i], cards[j]] = [cards[j] as string, cards[i] as string];
    }
    return this.separate(cards);
  }

  /** Swaps neighbours apart so the same character is never dealt back to back inside a round. */
  private separate(cards: string[]): string[] {
    for (let i = 1; i < cards.length; i += 1) {
      if (cards[i] !== cards[i - 1]) continue;
      const j = cards.findIndex((c, k) => k > i && c !== cards[i] && c !== cards[i + 1] );
      if (j > 0) [cards[i], cards[j]] = [cards[j] as string, cards[i] as string];
    }
    return cards;
  }
}
