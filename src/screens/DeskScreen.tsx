import { Component } from "react";
import { HapticsService } from "../core/HapticsService.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { Transmission } from "../engine/Transmission.ts";
import { AudioEngine, type OutputMode } from "../audio/AudioEngine.ts";

/** Settings: how the line sounds and feels. */
export class DeskScreen extends Component<{ store: SaveStore }, { confirm: boolean }> {
  override state = { confirm: false };

  private set<K extends keyof ReturnType<() => SaveStore["snapshot"]["settings"]>>(k: K, v: SaveStore["snapshot"]["settings"][K]): void {
    this.props.store.update((d) => {
      d.settings[k] = v;
    });
  }

  private test = (): void => {
    const s = this.props.store.snapshot.settings;
    Transmission.play("LK", { charWpm: 14, effWpm: 14, mode: s.mode, toneHz: s.toneHz });
  };

  override render() {
    const s = this.props.store.snapshot.settings;
    const ios = HapticsService.shared.isIOS;
    return (
      <div className="main">
        <div className="eyebrow">The Desk</div>
        <h2>Your station</h2>
        <div className="card">
          <div className="eyebrow">Sound of the line</div>
          <div className="seg">
            {(["sounder", "tone", "both"] as OutputMode[]).map((m) => (
              <button key={m} className={s.mode === m ? "on" : ""} onClick={() => this.set("mode", m)}>{m}</button>
            ))}
          </div>
          <div className="toggle"><span>Tone pitch · {s.toneHz} Hz</span><input className="range" type="range" min={400} max={900} step={10} value={s.toneHz} onChange={(e) => this.set("toneHz", Number(e.target.value))} /></div>
          <div className="toggle"><span>Volume</span><input className="range" type="range" min={0.2} max={1} step={0.05} value={s.volume} onChange={(e) => this.set("volume", Number(e.target.value))} /></div>
          <div className="toggle"><span>Music</span><button className={`chip${s.music ? " on" : ""}`} onClick={() => this.set("music", !s.music)}>{s.music ? "On" : "Off"}</button></div>
          <div className="toggle"><span>Music volume</span><input className="range" type="range" min={0.1} max={1} step={0.05} value={s.musicVolume} disabled={!s.music} onChange={(e) => this.set("musicVolume", Number(e.target.value))} /></div>
          <div className="toggle"><span>Room and line ambience</span><button className={`chip${s.ambience ? " on" : ""}`} onClick={() => this.set("ambience", !s.ambience)}>{s.ambience ? "On" : "Off"}</button></div>
          <button className="btn ghost block" onClick={this.test}>Test the line</button>
          <p className="lede" style={{ fontSize: 12 }}>
            {AudioEngine.shared.usingFallback ? "Sound source: built in sounds. The recorded sample files could not be loaded." : "Sound source: full sample set."}
          </p>
        </div>
        <div className="card">
          <div className="eyebrow">Your hand</div>
          <div className="toggle"><span>Starting key speed · {s.keyWpm} wpm</span><input className="range" type="range" min={5} max={25} step={1} value={s.keyWpm} onChange={(e) => this.set("keyWpm", Number(e.target.value))} /></div>
          <div className="toggle"><span>Haptics</span><button className={`chip${s.haptics ? " on" : ""}`} onClick={() => this.set("haptics", !s.haptics)}>{s.haptics ? "On" : "Off"}</button></div>
          {ios ? <p className="lede" style={{ fontSize: 12.5 }}>On iPhone, taps ring a Taptic tick when System Haptics is on in Settings, Sounds and Haptics. If you hear nothing, check the silent switch on the side of the phone.</p> : null}
        </div>
        <div className="card">
          <div className="eyebrow">Keep it on your phone</div>
          <p className="lede" style={{ marginTop: 0 }}>In Safari, tap Share, then Add to Home Screen. Lamplit Key opens full screen and works offline after the first visit.</p>
        </div>
        <div className="card">
          {this.state.confirm ? (
            <div className="row">
              <button className="btn ghost grow" onClick={() => this.setState({ confirm: false })}>Keep progress</button>
              <button className="btn red grow" onClick={() => { this.props.store.reset(); this.setState({ confirm: false }); }}>Erase it</button>
            </div>
          ) : (
            <button className="btn ghost block" onClick={() => this.setState({ confirm: true })}>Reset all progress</button>
          )}
        </div>
      </div>
    );
  }
}
