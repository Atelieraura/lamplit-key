import { Component } from "react";
import { HapticsService } from "../core/HapticsService.ts";
import { KeyerDecoder } from "../core/KeyerDecoder.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { Rng } from "../core/Rng.ts";
import { SaveStore } from "../core/SaveStore.ts";
import { KochCurriculum } from "../engine/KochCurriculum.ts";
import { PracticeDeck } from "../engine/PracticeDeck.ts";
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
  /** After a miss the right answer is shown for a moment, then the drill moves on to a different character. */
  reveal: boolean;
  lit: boolean;
  streak: number;
}

const syllables = (code: string): string => [...code].map((c, i) => (c === "." ? (i === code.length - 1 ? "dit" : "di") : "dah")).join(" ");

/**
 * The Primer: learn each character on the typewriter keyboard, send it on the key, then read it back from its shape.
 * One screen, no scrolling: a mode switch, a stage card, a slim status line, and the instrument docked below.
 */
export class PrimerScreen extends Component<{ store: SaveStore }, State> {
  private readonly rng = new Rng();
  private readonly deck = new PracticeDeck(this.rng.next);
  private koch: KochCurriculum;
  private decoder: KeyerDecoder;
  private timer = 0;
  private flashTimer = 0;

  constructor(props: { store: SaveStore }) {
    super(props);
    const d = props.store.snapshot;
    this.koch = new KochCurriculum(d.primer.count);
    this.decoder = new KeyerDecoder(d.settings.keyWpm);
    this.state = { mode: "learn", sel: "K", target: this.draw(), typed: "", pending: "", flash: undefined, reveal: false, lit: false, streak: 0 };
  }

  override componentDidMount(): void {
    this.timer = window.setInterval(() => this.handle(this.decoder.tick(performance.now())), 60);
  }

  override componentWillUnmount(): void {
    window.clearInterval(this.timer);
    window.clearTimeout(this.flashTimer);
    Transmission.stop();
  }

  private draw(): string {
    const items = new Map(Object.entries(this.props.store.snapshot.primer.items));
    return this.deck.draw(this.koch.active, items, Date.now(), this.koch.newest);
  }

  private play(ch: string): void {
    const s = this.props.store.snapshot.settings;
    this.setState({ lit: true });
    const ms = Transmission.play(ch, { charWpm: 12, effWpm: 12, mode: s.mode, toneHz: s.toneHz });
    window.setTimeout(() => this.setState({ lit: false }), ms + 400);
  }

  private setMode(mode: Mode): void {
    window.clearTimeout(this.flashTimer);
    this.decoder.reset();
    this.setState({ mode, typed: "", pending: "", flash: undefined, reveal: false }, () => {
      if (mode !== "learn") this.nextTarget();
    });
  }

  private nextTarget(): void {
    this.decoder.reset();
    this.setState({ target: this.draw(), typed: "", pending: "", flash: undefined, reveal: false });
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
    window.clearTimeout(this.flashTimer);
    if (ok) {
      this.setState({ flash: { ch, kind: "ok" }, streak: this.state.streak + 1 });
      this.flashTimer = window.setTimeout(() => this.nextTarget(), 650);
    } else {
      // show the right answer and play it, then move on to a different character; the miss comes back a few cards later
      this.deck.requeue(ch);
      this.setState({ flash: { ch, kind: "no" }, reveal: true, streak: 0 });
      this.play(ch);
      this.flashTimer = window.setTimeout(() => this.nextTarget(), 1900);
    }
  }

  private handle(events: ReturnType<KeyerDecoder["tick"]>): void {
    for (const e of events) {
      if (e.type === "symbol") this.setState({ pending: e.pending });
      if (e.type === "char" && this.state.mode === "send" && !this.state.flash) {
        this.setState({ typed: e.char, pending: "" });
        this.grade(this.state.target, e.char === this.state.target);
      }
    }
  }

  private onKey = (ch: string): void => {
    const { mode, target, flash } = this.state;
    if (mode === "learn") {
      this.setState({ sel: ch });
      this.play(ch);
    } else if (mode === "read" && !flash) {
      this.grade(target, ch === target);
    }
  };

  override render() {
    const { mode, sel, target, typed, pending, flash, reveal, lit, streak } = this.state;
    const d = this.props.store.snapshot;
    const s = d.settings;
    const shown = mode === "learn" ? sel : target;
    const code = MorseCodec.encodeChar(shown) ?? "";
    const enabled = mode === "learn" ? undefined : new Set(this.koch.active);
    const total = KochCurriculum.ORDER.length;
    const hideLetter = mode === "read" && !flash; // reading drill: the shape is the question
    const hint =
      mode === "learn" ? syllables(code)
      : reveal ? `It was ${target}. It will come back soon.`
      : flash?.kind === "ok" ? "Clean."
      : mode === "send" ? "Send this letter on the key."
      : "Which letter is this? Tap its key.";
    return (
      <>
        <div className="main">
          <div className="topline">
            <div className="seg">
              {(["learn", "send", "read"] as const).map((m) => (
                <button key={m} className={mode === m ? "on" : ""} onClick={() => this.setMode(m)}>{m}</button>
              ))}
            </div>
          </div>
          <div className={`card fill${flash?.kind === "no" ? " shake" : ""}`}>
            {hideLetter ? <Glyph code={code} huge /> : (
              <>
                <div className="say-big">{shown}</div>
                <Glyph code={code} big lit={lit || reveal} />
              </>
            )}
            <p className="hint" style={{ color: reveal ? "var(--bad)" : undefined }}>{hint}</p>
            {mode === "learn" ? <button className="btn sm ghost" onClick={() => this.play(sel)}>Hear it again</button> : null}
          </div>
          {mode === "send" ? <PaperTape text={typed} pending={pending} placeholder="Your keying prints here" /> : null}
          <div className="hud">
            {mode === "learn" ? (
              <span><b>{this.koch.count}</b>of {total} letters unlocked</span>
            ) : (
              <>
                <span><b>{streak}</b>streak</span>
                <span><b>{this.koch.count}</b>of {total}</span>
                {mode === "send" ? <span><b>{Math.round(this.decoder.wpm)}</b>wpm</span> : null}
              </>
            )}
          </div>
          <div className="bar"><i style={{ width: `${(this.koch.count / total) * 100}%` }} /></div>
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
