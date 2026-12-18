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
import { SignalLamp } from "../ui/SignalLamp.tsx";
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
  /** The briefing card is shown before the first listen, and can be reopened with the i button. */
  brief: boolean;
  /** First tap on Exit asks for a second tap, so progress is never lost by accident. */
  sure: boolean;
}

/** One level: listen to Wren, solve the step, repeat. Wrong answers never end the level, they only cost stars. */
class LevelPlay extends Component<PlayProps, PlayState> {
  private decoder: KeyerDecoder;
  private tick = 0;
  private timers: number[] = [];

  constructor(props: PlayProps) {
    super(props);
    this.decoder = new KeyerDecoder(props.store.snapshot.settings.keyWpm);
    this.state = { step: 0, oil: 0, wrong: 0, playing: false, heard: false, order: [], typed: "", pending: "", shake: false, done: 0, note: "", brief: true, sure: false };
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

  private leave = (): void => {
    const { sure, heard, step } = this.state;
    if (!sure && (heard || step > 0)) {
      this.setState({ sure: true });
      this.later(() => this.setState({ sure: false }), 2600);
      return;
    }
    this.props.onExit();
  };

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
          <div className="row2">
            <button className="btn red" style={{ minHeight: 56 }} onClick={() => this.answer(false)}>Short, no</button>
            <button className="btn" style={{ minHeight: 56 }} onClick={() => this.answer(true)}>Long, yes</button>
          </div>
        );
      case "pick":
        return (
          <div className="opts">
            {p.options.map((o) => (
              <button key={o} className="chip" onClick={() => this.answer(o)}>{o}</button>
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
            <div className="slots">
              {p.answer.map((_, i) => {
                const v = order[i];
                return v ? (
                  <button key={i} className="slot f" onClick={() => this.setState({ order: order.filter((x) => x !== v) })}>{v}</button>
                ) : (
                  <div key={i} className="slot">{i + 1}</div>
                );
              })}
            </div>
            <button className="btn block" disabled={order.length !== p.answer.length} onClick={() => this.answer(order)}>Throw the switches</button>
          </>
        );
      case "type":
        return <PaperTape text={typed} cursor placeholder="Type the code" />;
      case "send":
        return (
          <>
            <PaperTape text={typed} pending={pending} placeholder="Your keying prints here" />
            <div className="row2">
              <button className="btn ghost" onClick={() => { this.decoder.reset(); this.setState({ typed: "", pending: "" }); }}>Clear</button>
              <button className="btn" disabled={!typed} onClick={() => this.answer(typed)}>Transmit</button>
            </div>
          </>
        );
    }
  }

  override render() {
    const { level, store, onExit } = this.props;
    const { step, oil, playing, shake, done, note, brief, sure } = this.state;
    const s = store.snapshot.settings;
    const st = this.step;
    const bar = (
      <div className="lvbar">
        <button className={`back${sure ? " sure" : ""}`} onClick={done ? onExit : this.leave} aria-label="Leave this level">
          <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>
          {done ? "Back" : sure ? "Leave?" : "Exit"}
        </button>
        <div className="ttl">
          <b>{level.title}</b>
          <span>Level {level.n} · {level.place}</span>
          {level.steps.length > 1 ? <div className="dots">{level.steps.map((_, i) => <i key={i} className={i <= step ? "on" : ""} />)}</div> : null}
        </div>
        <div className="tools">
          {!done ? <button className="info" onClick={() => this.setState({ brief: !brief })} aria-label="Wren's briefing">i</button> : null}
          <SignalLamp />
        </div>
      </div>
    );
    if (done) {
      return (
        <>
          {bar}
          <div className="main">
            <Scene level={level.n} solved={level.steps.length} steps={level.steps.length} open />
            <div className="card fill rise">
              <div className="eyebrow">Level {level.n} clear</div>
              <div className="stars" style={{ fontSize: 30 }}>{"★".repeat(done)}{"☆".repeat(3 - done)}</div>
              <p className="wren" style={{ textAlign: "left" }}>{level.win}</p>
              <button className="btn block" onClick={onExit}>Back to the line</button>
            </div>
          </div>
        </>
      );
    }
    if (!st) return null;
    const p = st.puzzle;
    return (
      <>
        {bar}
        <div className="main">
          <Scene level={level.n} solved={step} steps={level.steps.length} open={false} />
          {brief ? (
            <div className="card fill brief rise">
              <p className="wren">{level.brief}</p>
              <button className="btn block" onClick={() => this.setState({ brief: false })}>{this.state.heard || step > 0 ? "Back to the line" : "Begin"}</button>
            </div>
          ) : (
            <>
              <div className={`card fill lampcard lg${shake ? " shake" : ""}`}>
                <p className="q">{p.q}</p>
                <button className={`lampbtn${playing ? " live" : ""}`} onClick={() => this.play(false)} aria-label="Listen to Wren">
                  <span><svg viewBox="0 0 24 24"><path d="M5 3l16 9-16 9z" /></svg></span>
                </button>
                <div className="row" style={{ justifyContent: "center" }}>
                  <button className="btn sm ghost" onClick={() => this.play(true)}>Slow replay</button>
                  <span className="oil" aria-label="Lamp oil left">{[0, 1, 2].map((i) => <i key={i} className={i < oil ? "used" : ""} />)}</span>
                </div>
              </div>
              {note ? <div className="fb bad rise">{note}</div> : null}
              {this.renderAnswer(p)}
            </>
          )}
        </div>
        <div className="dock">
          {!brief && p.kind === "type" ? (
            <TypewriterKeyboard
              enabled={SETS[p.charset]}
              onKey={(c) => this.setState((x) => ({ typed: (x.typed + c).slice(0, 12) }))}
              onBack={() => this.setState((x) => ({ typed: x.typed.slice(0, -1) }))}
              onEnter={() => this.answer(this.state.typed)}
              enterLabel="ENTER"
            />
          ) : null}
          {!brief && p.kind === "send" ? (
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

interface ListProps {
  store: SaveStore;
  /** Tells the app a level is open, so it can hide the tab bar and give the level the whole screen. */
  onImmersive?: (on: boolean) => void;
}

interface ListState {
  open: LevelSpec | null;
}

export class StoryScreen extends Component<ListProps, ListState> {
  override state: ListState = { open: null };

  override componentDidUpdate(_: ListProps, prev: ListState): void {
    if (!!prev.open !== !!this.state.open) this.props.onImmersive?.(!!this.state.open);
  }

  override componentWillUnmount(): void {
    this.props.onImmersive?.(false);
  }

  override render() {
    const { store } = this.props;
    const { open } = this.state;
    if (open) return <LevelPlay key={open.id} level={open} store={store} onExit={() => this.setState({ open: null })} />;
    const solved = store.snapshot.story.solved;
    const nextIdx = LEVELS.findIndex((l) => !(solved[l.id] ?? 0));
    return (
      <div className="main">
        <div style={{ flex: "none" }}>
          <div className="eyebrow" style={{ marginBottom: 2 }}>The Dark Line</div>
          <p className="hint">Sealed in a flooding station with one voice on the line. Choose a room.</p>
        </div>
        <div className="grid2">
          {LEVELS.map((l, i) => {
            const prev = i === 0 || (solved[LEVELS[i - 1]?.id ?? ""] ?? 0) > 0;
            const stars = solved[l.id] ?? 0;
            return (
              <button key={l.id} className={`tile${prev ? "" : " lock"}${i === nextIdx ? " next" : ""}`} onClick={() => this.setState({ open: l })} aria-label={`Level ${l.n}, ${l.title}${prev ? "" : ", locked"}`}>
                <span className="num">{String(l.n).padStart(2, "0")}</span>
                <b>{l.title}</b>
                <span className="stars">{stars ? "★".repeat(stars) + "☆".repeat(3 - stars) : prev ? "new" : "locked"}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
}
