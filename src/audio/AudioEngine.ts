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
  private essentialReady: Promise<void> | null = null;
  private fullReady: Promise<void> | null = null;
  private fallbackUsed = false;
  private activeStops: Array<() => void> = [];
  private lastPick = new Map<string, number>();

  constructor(private readonly baseUrl: string = import.meta.env.BASE_URL) {}

  get state(): AudioContextState | "none" {
    return this.ctx?.state ?? "none";
  }

  /** The shared AudioContext, once unlocked. Music and sound effects live on the same clock and the same output. */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** The master output node. */
  get output(): AudioNode | null {
    return this.master;
  }

  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Names the game cannot play without. Everything else (ambience, tape, relay) loads in the background. */
  private static readonly ESSENTIAL = ["sounder-close", "sounder-open", "key-down", "key-up"] as const;

  /** True when the recorded samples were unavailable and built in synthesized sounds are standing in. */
  get usingFallback(): boolean {
    return this.fallbackUsed;
  }

  /** Resolves when the background samples (ambience and extras) have finished loading, whether or not they succeeded. */
  get full(): Promise<void> {
    return this.fullReady ?? Promise.resolve();
  }

  /**
   * Must be called from a pointer or touch handler. Safe to call many times.
   * Never fails because of the network: missing or broken sample files fall back to built in sounds, so a player can
   * always get in. It only throws if the browser has no Web Audio at all.
   */
  async unlock(): Promise<void> {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) throw new Error("This browser has no Web Audio support.");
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
      this.begin();
    }
    if (this.ctx.state !== "running") await this.ctx.resume().catch(() => undefined);
    // A one sample silent buffer keeps older iOS versions from leaving the output asleep.
    const kick = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    const src = this.ctx.createBufferSource();
    src.buffer = kick;
    src.connect(this.ctx.destination);
    src.start(0);
    // Wait for the essential sounds, but never longer than a few seconds on a slow connection.
    await Promise.race([this.essentialReady, new Promise<void>((ok) => window.setTimeout(ok, 8000))]);
    this.installFallbacks();
  }

  setVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(Math.min(1, Math.max(0, v)), this.ctx.currentTime, 0.02);
  }

  private begin(): void {
    const jobs = this.fetchManifest().then((manifest) => {
      this.manifest = manifest;
      const essential: Promise<void>[] = [];
      const rest: Promise<void>[] = [];
      for (const [name, files] of Object.entries(manifest?.files ?? {})) {
        const job = this.decodeAll(files).then((bufs) => {
          if (bufs.length) this.buffers.set(name, bufs);
        });
        (AudioEngine.ESSENTIAL as readonly string[]).includes(name) ? essential.push(job) : rest.push(job);
      }
      return { essential, rest };
    });
    this.essentialReady = jobs.then(({ essential }) => Promise.all(essential)).then(() => this.installFallbacks());
    this.fullReady = jobs.then(({ rest }) => Promise.all(rest)).then(() => this.essentialReady).then(() => undefined);
  }

  /** A missing or malformed manifest is not an error, it just means the built in sounds are used. */
  private async fetchManifest(): Promise<Manifest | null> {
    try {
      const res = await fetch(`${this.baseUrl}audio/audio-manifest.json`, { cache: "no-cache" });
      if (!res.ok) return null;
      const data = (await res.json()) as Manifest;
      return data && typeof data === "object" && data.files ? data : null;
    } catch {
      return null;
    }
  }

  private async decodeAll(files: readonly string[]): Promise<AudioBuffer[]> {
    const out = await Promise.all(files.map((f) => this.decode(f)));
    return out.filter((b): b is AudioBuffer => b !== null);
  }

  private async decode(file: string): Promise<AudioBuffer | null> {
    try {
      const res = await fetch(`${this.baseUrl}audio/${file}`);
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      const ctx = this.ctx as AudioContext;
      // Safari's callback form is the most compatible across versions.
      return await new Promise<AudioBuffer | null>((ok) => ctx.decodeAudioData(data, ok, () => ok(null)));
    } catch {
      return null;
    }
  }

  /** Fills any essential sound that failed to load with a synthesized equivalent, so the game is never silent. */
  private installFallbacks(): void {
    if (!this.ctx) return;
    for (const name of AudioEngine.ESSENTIAL) {
      if (this.buffers.get(name)?.length) continue;
      this.buffers.set(name, [this.synth(name), this.synth(name)]);
      this.fallbackUsed = true;
    }
  }

  /** Same physical model as tools/synth/synth_morse.py, in miniature: decaying modes plus a sharp contact noise. */
  private synth(name: (typeof AudioEngine.ESSENTIAL)[number]): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const sr = ctx.sampleRate;
    const table: Record<string, { modes: [number, number, number][]; noiseTau: number; noiseGain: number }> = {
      "sounder-close": { modes: [[1220, 1, 0.012], [2930, 0.75, 0.007], [5200, 0.5, 0.0045], [430, 0.55, 0.03], [178, 0.9, 0.03]], noiseTau: 0.0011, noiseGain: 1.3 },
      "sounder-open": { modes: [[1020, 1, 0.016], [2470, 0.6, 0.009], [4400, 0.35, 0.005], [400, 0.7, 0.036], [158, 1, 0.04]], noiseTau: 0.0011, noiseGain: 0.9 },
      "key-down": { modes: [[280, 1, 0.022], [1700, 0.45, 0.006], [3400, 0.25, 0.004]], noiseTau: 0.0009, noiseGain: 0.9 },
      "key-up": { modes: [[2000, 0.7, 0.014], [4000, 0.35, 0.008], [670, 0.4, 0.015]], noiseTau: 0.0007, noiseGain: 0.7 },
    };
    const spec = table[name] as { modes: [number, number, number][]; noiseTau: number; noiseGain: number };
    const len = Math.floor(sr * (name.startsWith("sounder") ? 0.32 : 0.16));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let prev = 0;
    let peak = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / sr;
      let v = 0;
      for (const [f, a, tau] of spec.modes) v += a * Math.sin(2 * Math.PI * f * (1 + (Math.random() - 0.5) * 0.002) * t) * Math.exp(-t / tau);
      const n = Math.random() * 2 - 1;
      v += (n - prev) * 0.5 * spec.noiseGain * Math.exp(-t / spec.noiseTau); // differencing keeps only the bright part
      prev = n;
      d[i] = v;
      peak = Math.max(peak, Math.abs(v));
    }
    const k = Math.floor(sr * 0.003);
    for (let i = 0; i < len; i += 1) d[i] = ((d[i] as number) / (peak || 1)) * 0.85 * (i > len - k ? (len - i) / k : 1);
    return buf;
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
