import { Component, type ReactNode } from "react";
import { AudioEngine } from "./audio/AudioEngine.ts";
import { MusicEngine } from "./audio/MusicEngine.ts";
import { HapticsService } from "./core/HapticsService.ts";
import { SaveStore } from "./core/SaveStore.ts";
import { DeskScreen } from "./screens/DeskScreen.tsx";
import { EarScreen } from "./screens/EarScreen.tsx";
import { PrimerScreen } from "./screens/PrimerScreen.tsx";
import { StoryScreen } from "./screens/StoryScreen.tsx";
import { SignalLamp } from "./ui/SignalLamp.tsx";

type Tab = "primer" | "ear" | "line" | "desk";

interface State {
  tab: Tab;
  ready: boolean;
  lighting: boolean;
  error: string;
  /** True while a level is open: the tab bar and brand header give way to the level's own bar. */
  immersive: boolean;
}

const ICONS: Record<Tab, ReactNode> = {
  primer: <svg viewBox="0 0 24 24"><circle cx="6" cy="14" r="2" /><path d="M11 14h8" /><path d="M5 6h14" /></svg>,
  ear: <svg viewBox="0 0 24 24"><path d="M7 10a5 5 0 0 1 10 0c0 3-3 3-3 6a2.5 2.5 0 0 1-5 0" /><path d="M10 10a2 2 0 0 1 4 0" /></svg>,
  line: <svg viewBox="0 0 24 24"><path d="M3 18c4-9 8 2 12-6 2-4 4-3 6-6" /><circle cx="21" cy="6" r="1.4" /></svg>,
  desk: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></svg>,
};
const LABELS: Record<Tab, string> = { primer: "Primer", ear: "Ear", line: "The Line", desk: "Desk" };

export class App extends Component<object, State> {
  override state: State = { tab: "primer", ready: false, lighting: false, error: "", immersive: false };
  private readonly store = SaveStore.shared;
  private off: (() => void) | null = null;

  override componentDidMount(): void {
    this.off = this.store.subscribe(() => {
      this.applySettings();
      this.forceUpdate();
    });
    document.getElementById("boot")?.remove();
  }

  override componentWillUnmount(): void {
    this.off?.();
  }

  private applySettings(): void {
    const s = this.store.snapshot.settings;
    HapticsService.shared.setEnabled(s.haptics);
    AudioEngine.shared.setVolume(s.volume);
    MusicEngine.shared.setVolume(s.musicVolume);
    MusicEngine.shared.setEnabled(s.music);
    if (AudioEngine.shared.state !== "none") {
      AudioEngine.shared.setAmbience("amb-room", s.ambience ? 0.12 : 0);
      AudioEngine.shared.setAmbience("amb-line", s.ambience ? 0.07 : 0);
    }
  }

  /** Browsers only allow sound after a tap, so the first screen is a single lamp to light. */
  private light = async (): Promise<void> => {
    if (this.state.lighting) return;
    this.setState({ lighting: true, error: "" });
    HapticsService.shared.arm();
    try {
      await AudioEngine.shared.unlock();
      MusicEngine.shared.start();
      this.applySettings();
      // Ambience loops arrive after the essential sounds, so start them once they are ready.
      void AudioEngine.shared.full.then(() => this.applySettings());
      HapticsService.shared.fire("success");
      this.setState({ ready: true, lighting: false });
    } catch (e) {
      const why = e instanceof Error ? e.message : "unknown error";
      this.setState({ lighting: false, error: `The line would not open (${why}). Try again, or open the game in Safari or Chrome.` });
    }
  };

  override render() {
    const { tab, ready, lighting, error, immersive } = this.state;
    return (
      <div className={`app${immersive ? " immersive" : ""}`}>
        {immersive ? null : <header className="hdr">
          <div className="brand">Lamplit Key<small>Learn to hear it</small></div>
          <SignalLamp />
        </header>}
        {ready ? (
          <>
            {tab === "primer" ? <PrimerScreen store={this.store} /> : null}
            {tab === "ear" ? <EarScreen store={this.store} /> : null}
            {tab === "line" ? <StoryScreen store={this.store} onImmersive={(on) => this.setState({ immersive: on })} /> : null}
            {tab === "desk" ? <DeskScreen store={this.store} /> : null}
            {immersive ? null : <nav className="tabs" aria-label="Sections">
              {(Object.keys(ICONS) as Tab[]).map((t) => (
                <button key={t} className={`tab${tab === t ? " on" : ""}`} onClick={() => this.setState({ tab: t })}>
                  {ICONS[t]}
                  {LABELS[t]}
                </button>
              ))}
            </nav>}
          </>
        ) : (
          <div className="intro">
            <h1>Lamplit Key</h1>
            <p>A dark room, a brass key and a voice on the line. Learn Morse, then learn to hear it.</p>
            <button className="btn" style={{ minHeight: 54, padding: "0 34px" }} onClick={this.light} disabled={lighting}>
              {lighting ? "Lighting the lamp" : "Light the lamp"}
            </button>
            {error ? <p className="hint" style={{ color: "var(--bad)" }}>{error}</p> : <p className="hint">Sound on. Best with headphones.</p>}
          </div>
        )}
      </div>
    );
  }
}
