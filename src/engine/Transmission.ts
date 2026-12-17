import { AudioEngine, type OutputMode } from "../audio/AudioEngine.ts";
import { MusicEngine } from "../audio/MusicEngine.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { SignalBus } from "../core/SignalBus.ts";
import { MessagePlanner, TimingModel } from "../core/Timing.ts";

export interface TransmitOptions {
  charWpm: number;
  effWpm: number;
  mode: OutputMode;
  toneHz: number;
  /** Optional per call pitch wobble so the ear never locks onto one exact tone. */
  jitterHz?: number;
  onElement?: (index: number, on: boolean) => void;
}

/** Plays a text message as Morse on the audio clock and lights the lamp in time with it. */
export class Transmission {
  private static busyUntil = 0;

  static get busy(): boolean {
    return performance.now() < Transmission.busyUntil;
  }

  /** Returns the length in milliseconds, or 0 if nothing was played. */
  static play(text: string, o: TransmitOptions): number {
    if (Transmission.busy) return 0;
    const words = MorseCodec.encode(text);
    if (!words.length) return 0;
    const timing = TimingModel.build(o.charWpm, o.effWpm);
    const { events, totalMs } = MessagePlanner.plan(words, timing);
    const hz = o.toneHz + (o.jitterHz ? (Math.random() * 2 - 1) * o.jitterHz : 0);
    const opts = {
      mode: o.mode,
      toneHz: hz,
      onElement: (i: number, on: boolean) => {
        SignalBus.shared.emit(on);
        o.onElement?.(i, on);
      },
    };
    const secs = AudioEngine.shared.playMessage(events, opts);
    Transmission.busyUntil = performance.now() + secs * 1000 + 250;
    MusicEngine.shared.duck(secs * 1000);
    return totalMs;
  }

  static stop(): void {
    AudioEngine.shared.stopVisualCues();
    SignalBus.shared.emit(false);
    Transmission.busyUntil = 0;
  }
}
