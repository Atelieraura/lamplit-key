import { Component, createRef } from "react";
import { AudioEngine } from "../audio/AudioEngine.ts";
import { HapticsService } from "../core/HapticsService.ts";
import { MorseCodec } from "../core/MorseCodec.ts";
import { PressBinder } from "../core/PressBinder.ts";

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"] as const;

interface CapProps {
  ch: string;
  label?: string;
  wide?: boolean;
  dead?: boolean;
  hint?: boolean;
  flash?: "ok" | "no" | undefined;
  code?: string | undefined;
  onPress: (ch: string) => void;
}

/** One typewriter key: a brass rimmed cap on a stem, with a lever that swings when pressed. */
class KeyCap extends Component<CapProps> {
  private readonly el = createRef<HTMLDivElement>();
  private unbind: (() => void) | null = null;

  override componentDidMount(): void {
    if (this.props.dead || !this.el.current) return;
    const el = this.el.current;
    this.unbind = PressBinder.bind(el, {
      down: () => {
        el.classList.add("down");
        AudioEngine.shared.playSample("key-down", 0, 0.55, 0.9);
        if (!HapticsService.shared.needsOverlay) HapticsService.shared.fire("tick");
      },
      up: () => {
        el.classList.remove("down");
        AudioEngine.shared.playSample("key-up", 0, 0.45, 0.9);
        this.props.onPress(this.props.ch);
      },
    });
  }

  override componentWillUnmount(): void {
    this.unbind?.();
  }

  override render() {
    const { ch, label, wide, dead, hint, flash, code } = this.props;
    const cls = ["tk", wide ? "wide" : "", dead ? "dead" : "", hint ? "hint" : "", flash ?? ""].filter(Boolean).join(" ");
    return (
      <div className={cls} ref={this.el} role="button" aria-label={label ?? ch} aria-disabled={dead || undefined}>
        <div className="lev" />
        <div className="stem" />
        <div className="cap">
          {label ?? ch}
          {code ? <small>{code.replace(/\./g, "·").replace(/-/g, "−")}</small> : null}
        </div>
      </div>
    );
  }
}

interface Props {
  /** Keys that work. Everything else is shown as a dead key. Undefined means all keys work. */
  enabled?: ReadonlySet<string> | undefined;
  showCodes?: boolean;
  hint?: string | undefined;
  flash?: { ch: string; kind: "ok" | "no" } | undefined;
  onKey: (ch: string) => void;
  onBack?: (() => void) | undefined;
  onSpace?: (() => void) | undefined;
  onEnter?: (() => void) | undefined;
  enterLabel?: string;
  digitsOnly?: boolean;
}

/** The answer keyboard. Stays docked, never scrolls, so every key can carry a real haptic on iPhone. */
export class TypewriterKeyboard extends Component<Props> {
  override render() {
    const { enabled, showCodes, hint, flash, onKey, onBack, onSpace, onEnter, enterLabel } = this.props;
    const live = (c: string) => !enabled || enabled.has(c);
    return (
      <div className="kb">
        {ROWS.map((row) => (
          <div className="kb-row" key={row}>
            {[...row].map((c) => (
              <KeyCap
                key={`${c}${live(c) ? "1" : "0"}${hint === c ? "h" : ""}${flash?.ch === c ? flash.kind : ""}`}
                ch={c}
                dead={!live(c)}
                hint={hint === c}
                flash={flash?.ch === c ? flash.kind : undefined}
                code={showCodes ? MorseCodec.encodeChar(c) : undefined}
                onPress={onKey}
              />
            ))}
          </div>
        ))}
        {onBack || onSpace || onEnter ? (
          <div className="kb-row">
            {onBack ? <KeyCap ch="back" label="DEL" wide onPress={onBack} /> : null}
            {onSpace ? <KeyCap ch="space" label="SPACE" wide onPress={onSpace} /> : null}
            {onEnter ? <KeyCap ch="enter" label={enterLabel ?? "SEND"} wide onPress={onEnter} /> : null}
          </div>
        ) : null}
      </div>
    );
  }
}
