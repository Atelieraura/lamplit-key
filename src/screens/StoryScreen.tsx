import { Component } from "react";
import { AudioEngine } from "../audio/AudioEngine.ts";
import { MusicEngine } from "../audio/MusicEngine.ts";
import { LEVELS, type LevelSpec, type Puzzle } from "../content/levels.ts";
import { HapticsService } from "../core/HapticsService.ts";
import { KeyerDecoder } from "../core/KeyerDecoder.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { StoryEngine } from "../engine/StoryEngine.ts";
import { Transmission } from "../engine/Transmission.ts";
import { MorseKey } from "../ui/MorseKey.tsx";
import { PaperTape } from "../ui/PaperTape.tsx";
import { Scene } from "../ui/Scene.tsx";
import { TypewriterKeyboard } from "../ui/TypewriterKeyboard.tsx";

const SETS = {
  letters: new Set([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]),
  digits: new Set([..."0123456789"]),
  mixed: new Set([..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"]),
} as const;

interface PlayProps {
  level: LevelSpec;
  store: SaveStore;
  onExit: () => void;
}

interface PlayState {
  step: number;
  oil: number;
  wrong: number;
  playing: boolean;
  heard: boolean;
  order: string[];
  typed: string;
  pending: string;
  shake: boolean;
  done: number;
  note: string;
}

/** One level: listen to Wren, solve the step, repeat. Wrong answers never end the level, they only cost stars. */
class LevelPlay extends Component<PlayProps, PlayState> {
  private decoder: KeyerDecoder;
  private tick = 0;
  private timers: number[] = [];

  constructor(props: PlayProps) {
    super(props);
    this.decoder = new KeyerDecoder(props.store.snapshot.settings.keyWpm);
    this.state = { step: 0, oil: 0, wrong: 0, playing: false, heard: false, order: [], typed: "", pending: "", shake: false, done: 0, note: "" };
  }

  override componentDidMount(): void {
    this.tick = window.setInterval(() => this.feed(this.decoder.tick(performance.now())), 60);
    AudioEngine.shared.setAmbience("amb-radio", this.props.level.noise * 0.5);
    MusicEngine.shared.request(this.props.level.id); // each level has its own track
  }

  override componentWillUnmount(): void {
    window.clearInterval(this.tick);
    this.timers.forEach((t) => window.clearTimeout(t));
    Transmission.stop();
    AudioEngine.shared.setAmbience("amb-radio", 0);
    MusicEngine.shared.request("menu"); // leaving a level, by any route, returns to the menu theme
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private feed(events: ReturnType<KeyerDecoder["tick"]>): void {
    for (const e of events) {
      if (e.type === "symbol") this.setState({ pending: e.pending });
      else if (e.type === "char") this.setState((s) => ({ typed: s.typed + e.char, pending: "" }));
      else if (e.type === "space") this.setState((s) => ({ typed: s.typed + " " }));
    }
  }

  private get step() {
    return this.props.level.steps[this.state.step];
  }

  private play(slow: boolean): void {
    const st = this.step;
    if (!st || Transmission.busy) return;
    const { level } = this.props;
    const s = this.props.store.snapshot.settings;
    const ms = Transmission.play(st.transmission, {
      charWpm: slow ? 10 : level.charWpm,
      effWpm: slow ? 5 : level.effWpm,
      mode: s.mode,
      toneHz: s.toneHz,
      jitterHz: 0,
    });
    this.setState((p) => ({ playing: true, heard: true, oil: slow ? p.oil + 1 : p.oil }));
    this.later(() => this.setState({ playing: false }), ms + 300);
  }

  private answer(value: string | readonly string[] | boolean): void {
    const st = this.step;
    if (!st || !this.state.heard) {
      this.setState({ note: "Listen to Wren first." });
      return;
    }
    if (StoryEngine.check(st.puzzle, value)) {
      HapticsService.shared.fire("success");
      const last = this.state.step >= this.props.level.steps.length - 1;
      if (last) {
        const stars = StoryEngine.stars(this.state.oil, this.state.wrong);
        this.props.store.update((d) => {
          d.story.solved[this.props.level.id] = Math.max(d.story.solved[this.props.level.id] ?? 0, stars);
        });
        this.setState({ done: stars, note: "" });
      } else {
        this.setState((p) => ({ step: p.step + 1, heard: false, order: [], typed: "", pending: "", note: "" }));
        this.decoder.reset();
      }
    } else {
      HapticsService.shared.fire("error");
      this.setState((p) => ({ wrong: p.wrong + 1, shake: true, order: [], typed: "", pending: "", note: "That is not what Wren sent. Listen again." }));
      this.decoder.reset();
      this.later(() => this.setState({ shake: false }), 400);
    }
  }

  private renderAnswer(p: Puzzle) {
    const { order, typed, pending } = this.state;
    switch (p.kind) {
      case "yesno":
        return (
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn red grow" style={{ minHeight: 58 }} onClick={() => this.answer(false)}>Short, no</button>
            <button className="btn grow" style={{ minHeight: 58 }} onClick={() => this.answer(true)}>Long, yes</button>
          </div>
        );
      case "pick":
        return (
          <div className="chips">
            {p.options.map((o) => (
              <button key={o} className="chip" style={{ minHeight: 54, flex: "1 1 40%" }} onClick={() => this.answer(o)}>{o}</button>
            ))}
          </div>
        );
      case "order":
        return (
          <>
            <div className="chips">
              {p.options.map((o) => (
                <button key={o} className={`chip${order.includes(o) ? " n" : ""}`} disabled={order.includes(o)} onClick={() => this.setState({ order: [...order, o] })}>{o}</button>
              ))}
            </div>
            <div className="card" style={{ minHeight: 56 }}>
              <div className="eyebrow">Your order</div>
              <div className="chips" style={{ marginTop: 0 }}>
                {order.map((o, i) => (
                  <button key={o} className="chip on" onClick={() => this.setState({ order: order.filter((x) => x !== o) })}>{i + 1}. {o}</button>
                ))}
              </div>
            </div>
            <button className="btn block" style={{ marginTop: 12 }} disabled={order.length !== p.answer.length} onClick={() => this.answer(order)}>Throw the switches</button>
          </>
        );
      case "type":
        return <div style={{ marginTop: 12 }}><PaperTape text={typed} cursor placeholder="Type the code" /></div>;
      case "send":
        return (
          <>
            <div style={{ marginTop: 12 }}><PaperTape text={typed} pending={pending} placeholder="Your keying prints here" /></div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn ghost grow" onClick={() => { this.decoder.reset(); this.setState({ typed: "", pending: "" }); }}>Clear</button>
              <button className="btn grow" disabled={!typed} onClick={() => this.answer(typed + (this.decoder.pendingCode ? "" : ""))}>Transmit</button>
            </div>
          </>
        );
    }
  }

  override render() {
    const { level, store, onExit } = this.props;
    const { step, oil, playing, shake, done, note } = this.state;
    const s = store.snapshot.settings;
    const st = this.step;
    if (done) {
      return (
        <div className="main">
          <Scene level={level.n} solved={level.steps.length} steps={level.steps.length} open />
          <div className="card center rise">
            <div className="eyebrow">Level {level.n} clear</div>
            <div className="stars" style={{ fontSize: 30 }}>{"★".repeat(done)}{"☆".repeat(3 - done)}</div>
            <p className="wren" style={{ textAlign: "left", marginTop: 12 }}>{level.win}</p>
            <button className="btn block" style={{ marginTop: 14 }} onClick={onExit}>Back to the line</button>
          </div>
        </div>
      );
    }
    if (!st) return null;
    const p = st.puzzle;
    return (
      <>
        <div className="main">
          <Scene level={level.n} solved={step} steps={level.steps.length} open={false} />
          <div className="eyebrow" style={{ marginTop: 12 }}>Level {level.n} · {level.place}{level.steps.length > 1 ? ` · ${step + 1} of ${level.steps.length}` : ""}</div>
          {step === 0 && !this.state.heard ? <p className="wren">{level.brief}</p> : null}
          <div className={`card center${shake ? " shake" : ""}`}>
            <p className="lede" style={{ marginTop: 0, color: "var(--tape)" }}>{p.q}</p>
            <button className={`lampbtn${playing ? " live" : ""}`} style={{ marginTop: 6 }} onClick={() => this.play(false)} aria-label="Listen to Wren">
              <span><svg viewBox="0 0 24 24"><path d="M5 3l16 9-16 9z" /></svg></span>
            </button>
            <div className="row" style={{ marginTop: 12, justifyContent: "center" }}>
              <button className="btn ghost" onClick={() => this.play(true)}>Slow replay · lamp oil</button>
              <span className="stars">{"●".repeat(Math.max(0, 3 - oil))}{"○".repeat(Math.min(3, oil))}</span>
            </div>
          </div>
          {note ? <div className="fb bad rise">{note}</div> : null}
          {this.renderAnswer(p)}
          <div style={{ height: 8 }} />
        </div>
        <div className="dock">
          {p.kind === "type" ? (
            <TypewriterKeyboard
              enabled={SETS[p.charset]}
              onKey={(c) => this.setState((x) => ({ typed: (x.typed + c).slice(0, 12) }))}
              onBack={() => this.setState((x) => ({ typed: x.typed.slice(0, -1) }))}
              onEnter={() => this.answer(this.state.typed)}
              enterLabel="ENTER"
            />
          ) : null}
          {p.kind === "send" ? (
            <MorseKey
              mode={s.mode}
              toneHz={s.toneHz}
              onDown={(t) => this.feed(this.decoder.press(t))}
              onUp={(t) => this.feed(this.decoder.release(t))}
            />
          ) : null}
        </div>
      </>
    );
  }
}

interface State {
  open: LevelSpec | null;
}

export class StoryScreen extends Component<{ store: SaveStore }, State> {
  override state: State = { open: null };

  override render() {
    const { store } = this.props;
    const { open } = this.state;
    if (open) return <LevelPlay key={open.id} level={open} store={store} onExit={() => this.setState({ open: null })} />;
    const solved = store.snapshot.story.solved;
    return (
      <div className="main">
        <div className="eyebrow">The Dark Line</div>
        <h2>Ten rooms, one voice</h2>
        <p className="lede">You are sealed in a flooding signal station. Wren, the station mind, can only reach you through the old telegraph. Listen. Decode. Get out.</p>
        {LEVELS.map((l, i) => {
          const prev = i === 0 || (solved[LEVELS[i - 1]?.id ?? ""] ?? 0) > 0;
          const stars = solved[l.id] ?? 0;
          return (
            <button key={l.id} className={`lvl${prev ? "" : " lock"}`} onClick={() => this.setState({ open: l })}>
              <span className="num">{l.n}</span>
              <span><b>{l.title}</b><em>{l.place}</em></span>
              <span className="stars">{stars ? "★".repeat(stars) + "☆".repeat(3 - stars) : prev ? "·" : "🔒"}</span>
            </button>
          );
        })}
      </div>
    );
  }
}
