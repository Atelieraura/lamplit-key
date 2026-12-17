import { AudioEngine } from "./AudioEngine.ts";

interface TrackInfo {
  readonly file: string;
  readonly title: string;
  readonly subtitle: string;
  readonly loopStart: number;
  readonly loopEnd: number;
}

interface MusicManifest {
  readonly album: string;
  readonly tracks: Readonly<Record<string, TrackInfo>>;
}

interface Player {
  readonly id: string;
  readonly src: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly startedAt: number;
  retired: boolean;
}

/**
 * The soundtrack. Exactly one track is ever audible: the menu theme everywhere, and a track of its own inside each level.
 *
 * The rules, which hold however fast the player taps, however slow the network is, and however many levels exist:
 *
 *  1. The engine is a reconciler. Callers only state what they want (`request`, `setEnabled`). The engine computes the
 *     single target track and makes the world match it. There is no per-level code anywhere.
 *  2. Anything that is not the target is retired immediately: a short fade, then a hard stop on a wall clock timer that
 *     does not depend on the audio clock or on reading AudioParam values (both unreliable in Safari).
 *  3. A new track only starts after the old one is completely silent. Tracks never overlap, so there is never a moment
 *     with two musics playing.
 *  4. A level whose id has no track in the manifest is simply silent: the menu theme still stops. Add a track to the
 *     manifest later and that level starts using it with no code change.
 *  5. Music failing to load is never an error. The game is fully playable without it.
 *  6. Memory: the menu buffer and the current level buffer are kept decoded, everything else is dropped.
 *
 * The live state is mirrored to `document.documentElement.dataset.music` (for example "menu" or "l03,menu:fading") so
 * automated tests can check the rules above on a real browser.
 */
export class MusicEngine {
  static readonly shared = new MusicEngine();

  private static readonly FADE_OUT_MS = 450;
  private static readonly FADE_IN_S = 1.6;

  private readonly audio: AudioEngine = AudioEngine.shared;
  private bus: GainNode | null = null;
  private duckNode: GainNode | null = null;
  private manifest: Promise<MusicManifest | null> | null = null;
  private readonly players = new Set<Player>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private wanted = "menu";
  private enabled = true;
  private volume = 0.6;
  private started = false;
  private generation = 0;
  private quietAt = 0; // performance.now() time when every retired player will be gone
  private readonly baseUrl: string = import.meta.env.BASE_URL;

  /** The track the player should be hearing right now, or null when music is off. */
  get target(): string | null {
    return this.enabled ? this.wanted : null;
  }

  /** Call once the audio context is unlocked (inside the first tap). */
  start(): void {
    const ctx = this.audio.context;
    const out = this.audio.output;
    if (this.started || !ctx || !out) return;
    this.duckNode = ctx.createGain();
    this.bus = ctx.createGain();
    this.bus.gain.value = this.volume;
    this.duckNode.connect(this.bus).connect(out);
    this.started = true;
    this.reconcile();
  }

  /** Ask for a track: "menu" or any level id. Safe to call as often as you like. */
  request(id: string): void {
    if (this.wanted === id) return;
    this.wanted = id;
    this.reconcile();
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    this.reconcile();
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    const ctx = this.audio.context;
    if (this.bus && ctx) this.bus.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.05);
  }

  /** Lowers the music for `ms` so a Morse transmission sits clearly on top, then lets it swell back. */
  duck(ms: number): void {
    const ctx = this.audio.context;
    if (!this.duckNode || !ctx || !this.live()) return;
    const g = this.duckNode.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.38, now, 0.06);
    g.setTargetAtTime(1, now + ms / 1000 + 0.25, 0.5);
  }

  // ------------------------------------------------------------------------------------------ reconciler

  private live(id?: string): Player | undefined {
    for (const p of this.players) if (!p.retired && (id === undefined || p.id === id)) return p;
    return undefined;
  }

  private reconcile(): void {
    if (!this.started) return;
    const gen = ++this.generation; // invalidates every load and wait that is still in flight
    const target = this.target;
    for (const p of [...this.players]) if (!p.retired && p.id !== target) this.retire(p);
    if (target === null) {
      for (const id of [...this.buffers.keys()]) this.buffers.delete(id); // music is off, free the memory
      return;
    }
    if (this.live(target)) return;
    void this.play(target, gen);
  }

  private async play(id: string, gen: number): Promise<void> {
    const info = (await this.loadManifest())?.tracks[id];
    if (!info || gen !== this.generation) return; // no track for this level: silence, and the menu theme is already gone
    const buf = await this.load(id, info);
    if (!buf || gen !== this.generation) return;
    const wait = this.quietAt - performance.now();
    if (wait > 0) {
      await new Promise<void>((ok) => window.setTimeout(ok, wait));
      if (gen !== this.generation) return;
    }
    this.begin(id, buf, info);
  }

  private begin(id: string, buf: AudioBuffer, info: TrackInfo): void {
    const ctx = this.audio.context;
    if (!ctx || !this.duckNode) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = info.loopStart;
    src.loopEnd = info.loopEnd;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + MusicEngine.FADE_IN_S);
    src.connect(gain).connect(this.duckNode);
    src.start(0, info.loopStart);
    this.players.add({ id, src, gain, startedAt: now, retired: false });
    for (const key of [...this.buffers.keys()]) if (key !== id && key !== "menu") this.buffers.delete(key);
    this.publish();
  }

  /** Fades a player out quickly and then kills it for certain with a timer that does not depend on the audio clock. */
  private retire(p: Player): void {
    p.retired = true;
    const ctx = this.audio.context;
    const fade = MusicEngine.FADE_OUT_MS;
    if (ctx) {
      const now = ctx.currentTime;
      // estimate the level we are at instead of reading AudioParam.value, which Safari does not keep current
      const level = Math.min(1, Math.max(0, (now - p.startedAt) / MusicEngine.FADE_IN_S));
      try {
        p.gain.gain.cancelScheduledValues(now);
        p.gain.gain.setValueAtTime(level, now);
        p.gain.gain.linearRampToValueAtTime(0, now + fade / 1000);
        p.src.stop(now + fade / 1000 + 0.05);
      } catch {
        /* the hard stop below still runs */
      }
    }
    this.quietAt = Math.max(this.quietAt, performance.now() + fade + 120);
    window.setTimeout(() => {
      try {
        p.src.stop();
      } catch {
        /* already stopped */
      }
      try {
        p.gain.gain.cancelScheduledValues(0);
        p.gain.gain.value = 0;
        p.src.disconnect();
        p.gain.disconnect();
      } catch {
        /* already disconnected */
      }
      this.players.delete(p);
      this.publish();
    }, fade + 100);
    this.publish();
  }

  private publish(): void {
    if (typeof document === "undefined") return;
    document.documentElement.dataset.music = [...this.players].map((p) => p.id + (p.retired ? ":fading" : "")).join(",");
  }

  // ------------------------------------------------------------------------------------------ loading

  private async loadManifest(): Promise<MusicManifest | null> {
    this.manifest ??= (async () => {
      try {
        const res = await fetch(`${this.baseUrl}music/music-manifest.json`, { cache: "no-cache" });
        if (!res.ok) return null;
        const data = (await res.json()) as MusicManifest;
        return data && data.tracks ? data : null;
      } catch {
        return null;
      }
    })();
    const m = await this.manifest;
    if (!m) this.manifest = null; // allow a retry on the next request
    return m;
  }

  private async load(id: string, info: TrackInfo): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(id);
    if (cached) return cached;
    const ctx = this.audio.context;
    if (!ctx) return null;
    try {
      const res = await fetch(`${this.baseUrl}music/${info.file}`);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      const buf = await new Promise<AudioBuffer | null>((ok) => ctx.decodeAudioData(data, ok, () => ok(null)));
      if (buf) this.buffers.set(id, buf);
      return buf;
    } catch {
      return null;
    }
  }
}
