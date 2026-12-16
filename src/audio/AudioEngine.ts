import type { KeyEvent } from "../core/Timing.ts";

export type OutputMode = "sounder" | "tone" | "both";

interface Manifest {
  readonly loops: readonly string[];
  readonly files: Readonly<Record<string, readonly string[]>>;
}

export interface PlaybackOptions {
  readonly mode: OutputMode;
  readonly toneHz: number;
  /** Seconds of AudioContext time to wait before the first element, so scheduling is never late. */
  readonly leadIn?: number;
  readonly onElement?: (index: number, on: boolean) => void;
}

/**
 * All sound for the game. Built on one AudioContext, scheduled on the audio clock (never setTimeout),
 * which is what keeps Morse timing exact.
 *
 * iOS Safari rules handled here:
 *  - The context starts suspended and may only be resumed from inside a user gesture (`unlock`).
 *  - iOS can move the context to "interrupted" (calls, Siri, backgrounding). We resume on return.
 *  - Samples are AAC .m4a, decoded once into memory. WAV and OGG are avoided on purpose.
 *  - Silent switch: Web Audio follows the ringer switch on iPhone, so the UI explains it once.
 */
export class AudioEngine {
  static readonly shared = new AudioEngine();

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer[]>();
  private manifest: Manifest | null = null;
  private loopNodes = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>();
  private loaded: Promise<void> | null = null;
  private activeStops: Array<() => void> = [];
  private lastPick = new Map<string, number>();

  constructor(private readonly baseUrl: string = import.meta.env.BASE_URL) {}

  get state(): AudioContextState | "none" {
    return this.ctx?.state ?? "none";
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Must be called from a pointer or touch handler. Safe to call many times. */
  async unlock(): Promise<void> {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: "interactive" });
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.ctx.addEventListener("statechange", () => {
        if (this.ctx && (this.ctx.state as string) === "interrupted") void this.ctx.resume().catch(() => undefined);
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.ctx && this.ctx.state !== "running") {
          void this.ctx.resume().catch(() => undefined);
        }
      });
      this.loaded = this.loadAll();
    }
    if (this.ctx.state !== "running") await this.ctx.resume().catch(() => undefined);
    // A one sample silent buffer keeps older iOS versions from leaving the output asleep.
    const kick = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    const s = this.ctx.createBufferSource();
    s.buffer = kick;
    s.connect(this.ctx.destination);
    s.start(0);
    await this.loaded;
  }

  setVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(Math.min(1, Math.max(0, v)), this.ctx.currentTime, 0.02);
  }

  private async loadAll(): Promise<void> {
    const res = await fetch(`${this.baseUrl}audio/audio-manifest.json`);
    this.manifest = (await res.json()) as Manifest;
    const jobs: Promise<void>[] = [];
    for (const [name, files] of Object.entries(this.manifest.files)) {
      jobs.push(
        Promise.all(files.map((f) => this.decode(f))).then((bufs) => {
          this.buffers.set(name, bufs);
        }),
      );
    }
    await Promise.all(jobs);
  }

  private async decode(file: string): Promise<AudioBuffer> {
    const res = await fetch(`${this.baseUrl}audio/${file}`);
    const data = await res.arrayBuffer();
    const ctx = this.ctx as AudioContext;
    // Safari's callback form is the most compatible across versions.
    return new Promise<AudioBuffer>((ok, fail) => ctx.decodeAudioData(data, ok, fail));
  }

  /** Round robin with no immediate repeat, so hardware never sounds like a machine gun. */
  private pick(name: string): AudioBuffer | undefined {
    const list = this.buffers.get(name);
    if (!list?.length) return undefined;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.lastPick.get(name)) i = (i + 1) % list.length;
    this.lastPick.set(name, i);
    return list[i];
  }

  /** One hardware sample at an exact audio clock time. */
  playSample(name: string, when = 0, gain = 1, rate = 1): void {
    if (!this.ctx || !this.master) return;
    const buf = this.pick(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.985 + Math.random() * 0.03);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start(Math.max(when, this.ctx.currentTime));
  }

  /** Live keying. Returns a function that ends the tone when the key is released. */
  keyDown(mode: OutputMode, toneHz: number): () => void {
    if (!this.ctx || !this.master) return () => undefined;
    const t = this.ctx.currentTime;
    this.playSample("key-down", t, 0.8);
    let stopTone: (() => void) | null = null;
    if (mode !== "sounder") stopTone = this.startTone(toneHz, t);
    if (mode !== "tone") this.playSample("sounder-close", t, 0.95);
    return () => {
      const u = (this.ctx as AudioContext).currentTime;
      stopTone?.();
      this.playSample("key-up", u, 0.7);
      if (mode !== "tone") this.playSample("sounder-open", u + 0.001, 0.9);
    };
  }

  private startTone(hz: number, at: number): () => void {
    const ctx = this.ctx as AudioContext;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = hz;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.32, at + 0.005); // 5 ms raised attack, no click
    osc.connect(g).connect(this.master as GainNode);
    osc.start(at);
    return () => {
      const u = ctx.currentTime;
      g.gain.cancelScheduledValues(u);
      g.gain.setValueAtTime(g.gain.value, u);
      g.gain.linearRampToValueAtTime(0, u + 0.006);
      osc.stop(u + 0.02);
    };
  }

  /** Schedules a whole planned message on the audio clock. Returns the message length in seconds. */
  playMessage(events: readonly KeyEvent[], opts: PlaybackOptions): number {
    if (!this.ctx || !this.master) return 0;
    const ctx = this.ctx;
    const start = ctx.currentTime + (opts.leadIn ?? 0.12);
    let end = start;
    const timers: number[] = [];
    events.forEach((ev, i) => {
      const on = start + ev.atMs / 1000;
      const off = on + ev.durationMs / 1000;
      end = Math.max(end, off);
      if (opts.mode !== "sounder") this.scheduleTone(opts.toneHz, on, off);
      if (opts.mode !== "tone") {
        this.playSample("sounder-close", on, 0.95);
        this.playSample("sounder-open", off, 0.9);
      }
      if (opts.onElement) {
        // Visual cues follow the audio clock as closely as timers allow. Audio never depends on them.
        const cb = opts.onElement;
        timers.push(window.setTimeout(() => cb(i, true), Math.max(0, (on - ctx.currentTime) * 1000)));
        timers.push(window.setTimeout(() => cb(i, false), Math.max(0, (off - ctx.currentTime) * 1000)));
      }
    });
    this.activeStops.push(() => timers.forEach((id) => window.clearTimeout(id)));
    return end - start;
  }

  private scheduleTone(hz: number, on: number, off: number): void {
    const ctx = this.ctx as AudioContext;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = hz;
    g.gain.setValueAtTime(0, on);
    g.gain.linearRampToValueAtTime(0.32, on + 0.005);
    g.gain.setValueAtTime(0.32, Math.max(on + 0.005, off - 0.006));
    g.gain.linearRampToValueAtTime(0, off);
    osc.connect(g).connect(this.master as GainNode);
    osc.start(on);
    osc.stop(off + 0.01);
  }

  stopVisualCues(): void {
    this.activeStops.forEach((s) => s());
    this.activeStops = [];
  }

  /** Looping ambience with a slow fade. Names come from the manifest ("amb-line", "amb-radio", "amb-room"). */
  setAmbience(name: string, level: number, fadeSec = 1.5): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    let node = this.loopNodes.get(name);
    if (!node) {
      const buf = this.buffers.get(name)?.[0];
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.master);
      src.start();
      node = { src, gain };
      this.loopNodes.set(name, node);
    }
    node.gain.gain.cancelScheduledValues(ctx.currentTime);
    node.gain.gain.setTargetAtTime(level, ctx.currentTime, fadeSec / 3);
  }
}
