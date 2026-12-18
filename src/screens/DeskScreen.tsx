import { Component } from "react";
import { AudioEngine, type OutputMode } from "../audio/AudioEngine.ts";
import { HapticsService } from "../core/HapticsService.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { Transmission } from "../engine/Transmission.ts";

type Section = "sound" | "hand" | "more";

interface State {
  section: Section;
  confirm: boolean;
}

type Settings = SaveStore["snapshot"]["settings"];

/** Settings, split into three short pages so nothing needs scrolling: Sound, Hand and More. */
export class DeskScreen extends Component<{ store: SaveStore }, State> {
  override state: State = { section: "sound", confirm: false };

  private set<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.props.store.update((d) => {
      d.settings[k] = v;
    });
  }

  private test = (): void => {
    const s = this.props.store.snapshot.settings;
    Transmission.play("LK", { charWpm: 14, effWpm: 14, mode: s.mode, toneHz: s.toneHz });
  };

  private toggle(label: string, on: boolean, onClick: () => void) {
    return (
      <div className="toggle">
        <span>{label}</span>
        <button className={`chip${on ? " on" : ""}`} onClick={onClick}>{on ? "On" : "Off"}</button>
      </div>
    );
  }

  private slider(label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void, disabled = false) {
    return (
      <div className="toggle">
        <span>{label}</span>
        <input className="range" type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
      </div>
    );
  }

  override render() {
    const s = this.props.store.snapshot.settings;
    const { section, confirm } = this.state;
    const ios = HapticsService.shared.isIOS;
    return (
      <div className="main">
        <div className="topline">
          <div className="seg">
            {(["sound", "hand", "more"] as const).map((k) => (
              <button key={k} className={section === k ? "on" : ""} onClick={() => this.setState({ section: k, confirm: false })}>{k}</button>
            ))}
          </div>
        </div>
        {section === "sound" ? (
          <div className="card sec">
            <div className="seg" style={{ marginBottom: 6 }}>
              {(["sounder", "tone", "both"] as OutputMode[]).map((m) => (
                <button key={m} className={s.mode === m ? "on" : ""} onClick={() => this.set("mode", m)}>{m}</button>
              ))}
            </div>
            {this.slider(`Tone pitch · ${s.toneHz} Hz`, s.toneHz, 400, 900, 10, (v) => this.set("toneHz", v))}
            {this.slider("Volume", s.volume, 0.2, 1, 0.05, (v) => this.set("volume", v))}
            {this.toggle("Music", s.music, () => this.set("music", !s.music))}
            {this.slider("Music volume", s.musicVolume, 0.1, 1, 0.05, (v) => this.set("musicVolume", v), !s.music)}
            {this.toggle("Room and line ambience", s.ambience, () => this.set("ambience", !s.ambience))}
            <button className="btn ghost block" style={{ marginTop: 8 }} onClick={this.test}>Test the line</button>
          </div>
        ) : null}
        {section === "hand" ? (
          <div className="card sec">
            {this.slider(`Starting key speed · ${s.keyWpm} wpm`, s.keyWpm, 5, 25, 1, (v) => this.set("keyWpm", v))}
            {this.toggle("Haptics", s.haptics, () => this.set("haptics", !s.haptics))}
            <p className="note">
              {ios
                ? "On iPhone, taps ring a Taptic tick when System Haptics is on in Settings, Sounds and Haptics. If you hear nothing at all, check the silent switch on the side of the phone."
                : "Haptics work on phones that support vibration. The key learns your own rhythm as you send, so the starting speed only needs to be close."}
            </p>
          </div>
        ) : null}
        {section === "more" ? (
          <>
            <div className="card">
              <div className="eyebrow">Keep it on your phone</div>
              <p className="hint">In Safari, tap Share, then Add to Home Screen. Lamplit Key opens full screen and works offline after the first visit.</p>
              <p className="note">{AudioEngine.shared.usingFallback ? "Sound source: built in sounds. The recorded sample files could not be loaded." : "Sound source: full sample set."}</p>
            </div>
            <div className="card">
              {confirm ? (
                <div className="row">
                  <button className="btn ghost grow" onClick={() => this.setState({ confirm: false })}>Keep progress</button>
                  <button className="btn red grow" onClick={() => { this.props.store.reset(); this.setState({ confirm: false }); }}>Erase it</button>
                </div>
              ) : (
                <button className="btn ghost block" onClick={() => this.setState({ confirm: true })}>Reset all progress</button>
              )}
            </div>
          </>
        ) : null}
      </div>
    );
  }
}
