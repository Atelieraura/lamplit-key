import type { OutputMode } from "../audio/AudioEngine.ts";
import type { ItemState } from "../engine/ReviewScheduler.ts";

export interface Settings {
  haptics: boolean;
  mode: OutputMode;
  toneHz: number;
  volume: number;
  keyWpm: number;
  ambience: boolean;
  music: boolean;
  musicVolume: number;
}

export interface TrainTrack {
  count: number;
  recent: boolean[];
  items: Record<string, ItemState>;
}

export interface SaveData {
  v: 1;
  settings: Settings;
  primer: TrainTrack;
  ear: TrainTrack & { skill: number; tally: number[]; best: number[] };
  story: { solved: Record<string, number> };
}

const KEY = "lamplit-key:v1";

/** Everything lives on the device. Storage can be blocked (private mode, full), so every access is guarded. */
export class SaveStore {
  static readonly shared = new SaveStore();
  private data: SaveData = SaveStore.fresh();
  private readonly listeners = new Set<() => void>();

  private constructor() {
    this.data = this.load();
  }

  static fresh(): SaveData {
    return {
      v: 1,
      settings: { haptics: true, mode: "both", toneHz: 620, volume: 0.9, keyWpm: 10, ambience: true, music: true, musicVolume: 0.6 },
      primer: { count: 4, recent: [], items: {} },
      ear: { count: 2, recent: [], items: {}, skill: 0.05, tally: [0, 0, 0, 0, 0], best: [0, 0, 0, 0, 0] },
      story: { solved: {} },
    };
  }

  get snapshot(): SaveData {
    return this.data;
  }

  update(fn: (d: SaveData) => void): void {
    fn(this.data);
    this.persist();
    this.listeners.forEach((l) => l());
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  reset(): void {
    this.data = SaveStore.fresh();
    this.persist();
    this.listeners.forEach((l) => l());
  }

  private load(): SaveData {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return SaveStore.fresh();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const base = SaveStore.fresh();
      return {
        v: 1,
        settings: { ...base.settings, ...parsed.settings },
        primer: { ...base.primer, ...parsed.primer },
        ear: { ...base.ear, ...parsed.ear },
        story: { ...base.story, ...parsed.story },
      };
    } catch {
      return SaveStore.fresh();
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable, the session still works */
    }
  }
}
