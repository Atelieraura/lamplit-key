import { Component } from "react";
import { HapticsService } from "../core/HapticsService.ts";
import { KeyerDecoder } from "../core/KeyerDecoder.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { Rng } from "../core/Rng.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { KochCurriculum } from "../engine/KochCurriculum.ts";
import { ReviewScheduler } from "../engine/ReviewScheduler.ts";
import { Transmission } from "../engine/Transmission.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { MorseKey } from "../ui/MorseKey.tsx";
import { PaperTape } from "../ui/PaperTape.tsx";
import { TypewriterKeyboard } from "../ui/TypewriterKeyboard.tsx";

type Mode = "learn" | "send" | "read";

interface State {
  mode: Mode;
  sel: string;
  target: string;
  typed: string;
  pending: string;
  flash: { ch: string; kind: "ok" | "no" } | undefined;
  lit: boolean;
  streak: number;
}

const syllables = (code: string): string => [...code].map((c, i) => (c === "." ? (i === code.length - 1 ? "dit" : "di") : "dah")).join(" ");

/**
 * The Primer: learn each character on the typewriter keyboard, send it on the key, then read it back from its shape.
 * New characters join in Koch order, one at a time, once the set so far is solid.
 */
export class PrimerScreen extends Component<{ store: SaveStore }, State> {
  private readonly rng = new Rng();
  private koch: KochCurriculum;
  private decoder: KeyerDecoder;
  private timer = 0;
  private flashTimer = 0;

  constructor(props: { store: SaveStore }) {
    super(props);
    const d = props.store.snapshot;
    this.koch = new KochCurriculum(d.primer.count);
    this.decoder = new KeyerDecoder(d.settings.keyWpm);
    this.state = { mode: "learn", sel: "K", target: this.koch.pick(new Map(), Date.now(), this.rng.next), typed: "", pending: "", flash: undefined, lit: false, streak: 0 };
  }

  override componentDidMount(): void {
    this.timer = window.setInterval(() => this.handle(this.decoder.tick(performance.now())), 60);
  }

  override componentWillUnmount(): void {
    window.clearInterval(this.timer);
    window.clearTimeout(this.flashTimer);
    Transmission.stop();
  }

  private get settings() {
    return this.props.store.snapshot.settings;
  }

  private play(ch: string): void {
    const s = this.settings;
    this.setState({ lit: true });
    const ms = Transmission.play(ch, { charWpm: 12, effWpm: 12, mode: s.mode, toneHz: s.toneHz });
    window.setTimeout(() => this.setState({ lit: false }), ms + 400);
  }

  private setMode(mode: Mode): void {
    this.decoder.reset();
    this.setState({ mode, typed: "", pending: "", flash: undefined }, () => (mode !== "learn" ? this.nextTarget() : undefined));
  }

  private nextTarget(): void {
    const items = new Map(Object.entries(this.props.store.snapshot.primer.items));
    this.setState({ target: this.koch.pick(items, Date.now(), this.rng.next), typed: "", pending: "" });
    this.decoder.reset();
  }

  private grade(ch: string, ok: boolean): void {
    const now = Date.now();
    this.props.store.update((d) => {
      d.primer.items[ch] = ReviewScheduler.grade(d.primer.items[ch], ok ? "correct" : "wrong", now, this.rng.next());
      d.primer.recent.push(ok);
      if (d.primer.recent.length > 24) d.primer.recent.shift();
      if (this.koch.evaluate(d.primer.recent)) {
        d.primer.count = this.koch.count;
        d.primer.recent = [];
      }
    });
    HapticsService.shared.fire(ok ? "success" : "error");
    this.setState({ flash: { ch, kind: ok ? "ok" : "no" }, streak: ok ? this.state.streak + 1 : 0 });
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.setState({ flash: undefined });
      if (ok) this.nextTarget();
    }, ok ? 650 : 900);
  }

  private handle(events: ReturnType<KeyerDecoder["tick"]>): void {
    for (const e of events) {
      if (e.type === "symbol") this.setState({ pending: e.pending });
      if (e.type === "char" && this.state.mode === "send") {
        this.setState({ typed: e.char, pending: "" });
        this.grade(this.state.target, e.char === this.state.target);
      }
    }
  }

  private onKey = (ch: string): void => {
    const { mode, target } = this.state;
    if (mode === "learn") {
      this.setState({ sel: ch });
      this.play(ch);
    } else if (mode === "read") {
      if (!this.state.flash) this.grade(target, ch === target);
    }
  };

  override render() {
    const { mode, sel, target, typed, pending, flash, lit, streak } = this.state;
    const d = this.props.store.snapshot;
    const s = d.settings;
    const shown = mode === "learn" ? sel : target;
    const code = MorseCodec.encodeChar(shown) ?? "";
    const enabled = mode === "learn" ? undefined : new Set(this.koch.active);
    const total = KochCurriculum.ORDER.length;
    return (
      <>
        <div className="main">
          <div className="eyebrow">The Primer</div>
          <h2>Learn the alphabet</h2>
          <p className="lede">Every character is a rhythm of short and long. Tap a key to hear it, then send it, then read it.</p>
          <div className="seg" style={{ marginTop: 14 }}>
            {(["learn", "send", "read"] as const).map((m) => (
              <button key={m} className={mode === m ? "on" : ""} onClick={() => this.setMode(m)}>{m}</button>
            ))}
          </div>
          <div className={`card center${flash?.kind === "no" ? " shake" : ""}`}>
            <div className="say-big">{mode === "send" && !flash ? target : shown}</div>
            <div style={{ minHeight: 30 }}>
              {mode !== "read" || flash ? <Glyph code={code} big lit={lit} /> : <span className="lede">Which character is this? <Glyph code={code} big /></span>}
            </div>
            {mode === "read" && !flash ? <div style={{ marginTop: 10 }}><Glyph code={code} big /></div> : null}
            <p className="lede">{mode === "learn" ? syllables(code) : mode === "send" ? "Send this character on the key." : "Tap the matching key."}</p>
            {mode === "learn" ? <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => this.play(sel)}>Hear it again</button> : null}
          </div>
          {mode === "send" ? <div style={{ marginTop: 12 }}><PaperTape text={typed} pending={pending} placeholder="Your keying prints here" /></div> : null}
          {mode !== "learn" ? (
            <div className="stat">
              <div><b>{streak}</b><span>Streak</span></div>
              <div><b>{this.koch.count}</b><span>Characters</span></div>
              <div><b>{Math.round(this.decoder.wpm)}</b><span>Your wpm</span></div>
            </div>
          ) : null}
          <div className="bar"><i style={{ width: `${(this.koch.count / total) * 100}%` }} /></div>
          <p className="lede" style={{ fontSize: 12 }}>{this.koch.count} of {total} characters unlocked. A new one arrives after 20 answers at 90 percent.</p>
        </div>
        <div className="dock">
          {mode === "send" ? (
            <MorseKey
              mode={s.mode}
              toneHz={s.toneHz}
              onDown={(t) => this.handle(this.decoder.press(t))}
              onUp={(t) => this.handle(this.decoder.release(t))}
            />
          ) : (
            <TypewriterKeyboard enabled={enabled} showCodes={mode === "learn"} hint={mode === "learn" ? sel : undefined} flash={flash} onKey={this.onKey} />
          )}
        </div>
      </>
    );
  }
}
