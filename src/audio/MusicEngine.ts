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

interface Playing {
  readonly id: string;
  readonly src: AudioBufferSourceNode;
  readonly gain: GainNode;
}

/**
 * The soundtrack. One looping track at a time: the menu theme everywhere, and a track of its own inside each of
 * the ten levels. Tracks crossfade, so changing tabs never restarts the music and moving between a level and the
 * menu is a slow dissolve rather than a cut.
 *
 * Design notes
 *  - Callers only say what they want (`request`). The engine works out whether to fetch, fade or do nothing, and a
 *    token makes sure a slow download can never override a newer request.
 *  - Every track is a perfect loop stored with a short margin on both sides, so the engine loops the interior
 *    (loopStart to loopEnd) and encoder padding at the file edges is never heard.
 *  - Only the playing track is kept decoded, which keeps memory to one buffer on a phone. Files are cached by the
 *    service worker, so coming back to a track is fast.
 *  - Music failing to load is never an error. The game is fully playable without it.
 *  - Music ducks under Morse transmissions (`duck`) so Wren is always clear.
 */
export class MusicEngine {
  static readonly shared = new MusicEngine();

  private static readonly FADE_IN = 2.4;
  private static readonly FADE_OUT = 1.8;

  private audio: AudioEngine = AudioEngine.shared;
  private bus: GainNode | null = null;
  private duckNode: GainNode | null = null;
  private manifest: Promise<MusicManifest | null> | null = null;
  private current: Playing | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private wanted = "menu";
  private enabled = true;
  private volume = 0.6;
  private started = false;
  private token = 0;
  private readonly baseUrl: string = import.meta.env.BASE_URL;

  /** What the player is hearing, or has asked to hear. Handy for a future now playing label. */
  get trackId(): string {
    return this.current?.id ?? this.wanted;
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
    void this.sync();
  }

  /** Ask for a track: "menu" or a level id such as "l04". Safe to call as often as you like. */
  request(id: string): void {
    this.wanted = id;
    void this.sync();
  }

  setEnabled(on: boolean): void {
    if (this.enabled === on) return;
    this.enabled = on;
    void this.sync();
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    const ctx = this.audio.context;
    if (this.bus && ctx) this.bus.gain.setTargetAtTime(this.volume, ctx.currentTime, 0.05);
  }

  /** Lowers the music for `ms` so a Morse transmission sits clearly on top, then lets it swell back. */
  duck(ms: number): void {
    const ctx = this.audio.context;
    if (!this.duckNode || !ctx || !this.current) return;
    const g = this.duckNode.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.38, now, 0.06);
    g.setTargetAtTime(1, now + ms / 1000 + 0.25, 0.5);
  }

  private async sync(): Promise<void> {
    const ctx = this.audio.context;
    if (!this.started || !ctx || !this.duckNode) return;
    const token = ++this.token;
    if (!this.enabled) {
      this.fadeOutCurrent();
      this.buffers.clear();
      return;
    }
    if (this.current?.id === this.wanted) return;
    const id = this.wanted;
    const info = (await this.loadManifest())?.tracks[id];
    if (!info || token !== this.token) return;
    const buf = await this.load(id, info);
    if (!buf || token !== this.token) return;
    this.crossfadeTo(id, buf, info);
  }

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

  private crossfadeTo(id: string, buf: AudioBuffer, info: TrackInfo): void {
    const ctx = this.audio.context;
    if (!ctx || !this.duckNode) return;
    const now = ctx.currentTime;
    this.fadeOutCurrent();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = info.loopStart;
    src.loopEnd = info.loopEnd;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + MusicEngine.FADE_IN);
    src.connect(gain).connect(this.duckNode);
    // Start inside the loop region at a random point, so returning to a track never always begins at bar one.
    src.start(0, info.loopStart + Math.random() * 0.01);
    this.current = { id, src, gain };
    for (const key of [...this.buffers.keys()]) if (key !== id) this.buffers.delete(key); // keep one decoded track
  }

  private fadeOutCurrent(): void {
    const ctx = this.audio.context;
    const cur = this.current;
    if (!ctx || !cur) return;
    this.current = null;
    const now = ctx.currentTime;
    cur.gain.gain.cancelScheduledValues(now);
    cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
    cur.gain.gain.linearRampToValueAtTime(0, now + MusicEngine.FADE_OUT);
    try {
      cur.src.stop(now + MusicEngine.FADE_OUT + 0.1);
    } catch {
      /* already stopped */
    }
  }
}
