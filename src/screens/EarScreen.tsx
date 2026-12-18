import { Component } from "react";
import { HapticsService } from "../core/HapticsService.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { EarSession, STAGES, type Outcome, type Trial } from "../engine/EarSession.ts";
import { Transmission } from "../engine/Transmission.ts";
import { AudioEngine } from "../audio/AudioEngine.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { PaperTape } from "../ui/PaperTape.tsx";
import { TypewriterKeyboard } from "../ui/TypewriterKeyboard.tsx";

interface State {
  stage: number;
  trial: Trial | null;
  typed: string;
  outcome: Outcome | null;
  playing: boolean;
  heard: boolean;
  count: number;
}

const ALL = new Set([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"]);

/** Ear training: no dots and dashes on screen, only sound. The answer is typed on the same typewriter keyboard. */
export class EarScreen extends Component<{ store: SaveStore }, State> {
  private readonly session: EarSession;
  private playTimer = 0;

  constructor(props: { store: SaveStore }) {
    super(props);
    this.session = new EarSession(props.store);
    let stage = 0;
    while (stage < 4 && EarSession.unlocked(props.store.snapshot, stage + 1)) stage += 1;
    this.state = { stage, trial: null, typed: "", outcome: null, playing: false, heard: false, count: 0 };
  }

  override componentDidMount(): void {
    this.begin(this.state.stage);
  }

  override componentWillUnmount(): void {
    window.clearTimeout(this.playTimer);
    Transmission.stop();
    AudioEngine.shared.setAmbience("amb-radio", 0);
  }

  private begin(stage: number): void {
    this.setState({ stage, trial: this.session.next(stage), typed: "", outcome: null, heard: false });
  }

  private listen = (): void => {
    const { trial } = this.state;
    if (!trial || Transmission.busy) return;
    const s = this.props.store.snapshot.settings;
    AudioEngine.shared.setAmbience("amb-radio", trial.spec.noise * 0.5);
    const stage = trial.stage;
    // stage 0 and 1 use a relaxed pace so the shapes of the sounds are clear
    const charWpm = stage === 0 ? 12 : trial.spec.charWpm;
    const effWpm = stage === 0 ? 12 : trial.spec.effectiveWpm;
    const ms = Transmission.play(trial.text, { charWpm, effWpm, mode: s.mode, toneHz: s.toneHz, jitterHz: trial.spec.pitchJitterHz });
    this.setState({ playing: true, heard: true });
    window.clearTimeout(this.playTimer);
    this.playTimer = window.setTimeout(() => this.setState({ playing: false }), ms + 300);
  };

  private submit = (answer?: string): void => {
    const { trial, typed, outcome } = this.state;
    if (!trial || outcome || !this.state.heard) return;
    const given = answer ?? typed;
    if (!given) return;
    const res = this.session.grade(trial, given);
    HapticsService.shared.fire(res.ok ? "success" : "error");
    this.setState({ outcome: res, count: this.state.count + 1 });
  };

  private key = (ch: string): void => {
    if (this.state.outcome) return;
    this.setState({ typed: (this.state.typed + ch).slice(0, 40) });
  };

  override render() {
    const { stage, trial, typed, outcome, playing, heard, count } = this.state;
    const d = this.props.store.snapshot;
    const def = STAGES[stage] ?? STAGES[0];
    const enabled = stage === 1 || stage === 2 ? this.session.active : ALL;
    return (
      <>
        <div className="main">
          <div className="topline">
            <div className="chips">
              {STAGES.map((st, i) => {
                const open = EarSession.unlocked(d, i);
                return (
                  <button key={st.name} className={`chip${i === stage ? " on" : ""}${open ? "" : " n"}`} style={{ minHeight: 34, minWidth: 38, padding: "0 12px" }} disabled={!open} onClick={() => this.begin(i)} aria-label={`Stage ${i + 1}, ${st.name}`}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <div className="hud" style={{ marginLeft: "auto" }}><span><b>{count}</b>heard</span></div>
          </div>
          <div style={{ flex: "none" }}>
            <div className="eyebrow" style={{ marginBottom: 2 }}>{def.name}</div>
            <p className="hint blurb">{def.blurb}</p>
          </div>
          <div className="card fill lampcard">
            <button className={`lampbtn${playing ? " live" : ""}`} onClick={this.listen} aria-label="Listen" disabled={!trial}>
              <span>
                <svg viewBox="0 0 24 24"><path d="M5 3l16 9-16 9z" /></svg>
              </span>
            </button>
            <p className="hint">{heard ? "Tap the lamp to hear it again." : "Tap the lamp and listen."}</p>
          </div>
          {stage > 0 ? <PaperTape text={typed} cursor={!outcome} placeholder="Type what you heard" /> : null}
          {outcome && trial ? (
            <div className={`fb rise ${outcome.ok ? "good" : "bad"}`} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{outcome.ok ? "Clean copy." : "Not quite."}</b> It was <b>{outcome.expected}</b>
                {stage === 1 ? <> <Glyph code={MorseCodec.encodeChar(outcome.expected) ?? ""} /></> : null}
                {outcome.unlocked ? <div>New letter unlocked: <b>{outcome.unlocked}</b></div> : null}
              </div>
              <button className="btn sm" onClick={() => this.begin(stage)}>Next</button>
            </div>
          ) : null}
        </div>
        <div className="dock">
          {stage === 0 ? (
            <div className="kb row" style={{ gap: 12, padding: "12px 14px" }}>
              <button className="btn red grow" style={{ minHeight: 60 }} onClick={() => this.submit("E")}>Short is no</button>
              <button className="btn grow" style={{ minHeight: 60 }} onClick={() => this.submit("T")}>Long is yes</button>
            </div>
          ) : (
            <TypewriterKeyboard
              enabled={enabled}
              onKey={this.key}
              onBack={() => this.setState({ typed: this.state.typed.slice(0, -1) })}
              onSpace={stage >= 3 ? () => this.key(" ") : undefined}
              onEnter={() => this.submit()}
              enterLabel="CHECK"
            />
          )}
        </div>
      </>
    );
  }
}
