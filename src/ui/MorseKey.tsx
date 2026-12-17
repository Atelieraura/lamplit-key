import { Component, createRef } from "react";
import { AudioEngine, type OutputMode } from "../audio/AudioEngine.ts";
import { HapticsService } from "../core/HapticsService.ts";
import { LeverPhysics } from "../core/LeverPhysics.ts";
import { PressBinder } from "../core/PressBinder.ts";
import { SignalBus } from "../core/SignalBus.ts";

interface Props {
  mode: OutputMode;
  toneHz: number;
  onDown?: (t: number) => void;
  onUp?: (t: number) => void;
  caption?: string;
}

const PIVOT_X = 71;
const PIVOT_Y = 98;
const TRAVEL = 4; // degrees, tuned so the contact tip lands exactly on its post

/**
 * The straight key. A brass lever on a walnut base, a bakelite knob, a return spring and a contact that glows when
 * the circuit closes. The lever is driven by a spring and damper (LeverPhysics) and written straight to the SVG, so
 * React never re-renders while keying. Sound starts on pointer down from the audio clock.
 */
export class MorseKey extends Component<Props> {
  private readonly bed = createRef<HTMLDivElement>();
  private readonly lever = createRef<SVGGElement>();
  private readonly spring = createRef<SVGGElement>();
  private readonly glow = createRef<SVGCircleElement>();
  private physics: LeverPhysics | null = null;
  private release: (() => void) | null = null;
  private unbind: (() => void) | null = null;
  private held = false;

  override componentDidMount(): void {
    this.physics = new LeverPhysics(TRAVEL, (a) => this.draw(a));
    if (this.bed.current) this.unbind = PressBinder.bind(this.bed.current, { down: this.down, up: this.up });
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
  }

  override componentWillUnmount(): void {
    this.unbind?.();
    this.physics?.dispose();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    this.up();
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code !== "Space" || e.repeat) return;
    e.preventDefault();
    if (e.type === "keydown") this.down();
    else this.up();
  };

  private readonly down = (): void => {
    if (this.held) return;
    this.held = true;
    const { mode, toneHz } = this.props;
    this.release = AudioEngine.shared.keyDown(mode, toneHz);
    this.physics?.press(true);
    if (!HapticsService.shared.needsOverlay) HapticsService.shared.fire("key");
    SignalBus.shared.emit(true);
    this.props.onDown?.(performance.now());
  };

  private readonly up = (): void => {
    if (!this.held) return;
    this.held = false;
    this.release?.();
    this.release = null;
    this.physics?.press(false);
    SignalBus.shared.emit(false);
    this.props.onUp?.(performance.now());
  };

  private draw(a: number): void {
    this.lever.current?.setAttribute("transform", `rotate(${a.toFixed(3)} ${PIVOT_X} ${PIVOT_Y})`);
    const dy = 79 * Math.sin((a * Math.PI) / 180);
    this.spring.current?.setAttribute("transform", `translate(150 126) scale(1 ${((21 - dy) / 21).toFixed(3)}) translate(-150 -126)`);
    this.glow.current?.setAttribute("opacity", a >= TRAVEL * 0.96 ? "1" : "0");
  }

  override render() {
    return (
      <div className="keybed" ref={this.bed} role="button" aria-label="Morse key. Press and hold to send, or use the space bar.">
        <div className="say">{this.props.caption ?? "Hold to send"}</div>
        <svg viewBox="0 0 360 196" aria-hidden="true">
          <defs>
            <linearGradient id="lk-wood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#5a3d25" /><stop offset="0.5" stopColor="#3b2616" /><stop offset="1" stopColor="#24160c" />
            </linearGradient>
            <linearGradient id="lk-brass" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#f0d99a" /><stop offset="0.45" stopColor="#b8914a" /><stop offset="1" stopColor="#6e5226" />
            </linearGradient>
            <linearGradient id="lk-brass-v" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#7a5c2a" /><stop offset="0.5" stopColor="#ecd698" /><stop offset="1" stopColor="#7a5c2a" />
            </linearGradient>
            <radialGradient id="lk-bake" cx="0.38" cy="0.3" r="0.8">
              <stop offset="0" stopColor="#5b4636" /><stop offset="0.5" stopColor="#1f1610" /><stop offset="1" stopColor="#0b0705" />
            </radialGradient>
            <radialGradient id="lk-glow" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#ffe2aa" /><stop offset="0.4" stopColor="#ffb454" stopOpacity="0.8" /><stop offset="1" stopColor="#ffb454" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* walnut base with grain */}
          <rect x="10" y="138" width="340" height="52" rx="12" fill="url(#lk-wood)" />
          <rect x="10" y="138" width="340" height="3" rx="1.5" fill="rgba(255,235,200,0.18)" />
          {[150, 156, 163, 171, 178].map((y, i) => (
            <path key={y} d={`M18 ${y} C 90 ${y - 3 + i}, 200 ${y + 3 - i}, 342 ${y - 1}`} stroke="rgba(0,0,0,0.28)" strokeWidth="1" fill="none" />
          ))}
          {/* brass plate and screws */}
          <rect x="30" y="126" width="300" height="18" rx="5" fill="url(#lk-brass)" />
          <rect x="30" y="126" width="300" height="2" rx="1" fill="rgba(255,255,255,0.5)" />
          {[48, 312].map((x) => (
            <g key={x}>
              <circle cx={x} cy="135" r="5" fill="url(#lk-brass-v)" stroke="#4c3815" strokeWidth="0.8" />
              <path d={`M${x - 3.4} 133.4 L ${x + 3.4} 136.6`} stroke="#3a2a12" strokeWidth="1.2" />
            </g>
          ))}
          <text x="180" y="138" textAnchor="middle" fontFamily="Fraunces, serif" fontStyle="italic" fontSize="9" fill="#4c3815" letterSpacing="2">LAMPLIT</text>
          {/* fixed contact post and glow */}
          <rect x="213" y="120" width="18" height="8" rx="2" fill="url(#lk-brass-v)" />
          <rect x="217" y="117" width="10" height="4" rx="1.5" fill="#d9d4c8" />
          <circle ref={this.glow} cx="222" cy="116" r="15" fill="url(#lk-glow)" opacity="0" />
          {/* return spring and adjusting screw */}
          <g ref={this.spring}>
            <path d="M150 105 l-6 2 l12 3 l-12 3 l12 3 l-12 3 l12 3 l-6 2 V126" fill="none" stroke="#c9ccd0" strokeWidth="1.6" strokeLinejoin="round" />
          </g>
          <rect x="145" y="124" width="10" height="3" rx="1" fill="url(#lk-brass-v)" />
          {/* pivot post */}
          <rect x="58" y="90" width="26" height="38" rx="4" fill="url(#lk-brass-v)" />
          {/* lever assembly */}
          <g ref={this.lever} transform={`rotate(0 ${PIVOT_X} ${PIVOT_Y})`}>
            <rect x="46" y="91" width="262" height="14" rx="7" fill="url(#lk-brass)" />
            <rect x="52" y="93" width="250" height="3" rx="1.5" fill="rgba(255,255,255,0.55)" />
            <rect x="219" y="104" width="6" height="7" rx="1.5" fill="#d9d4c8" />
            <rect x="280" y="84" width="14" height="10" fill="url(#lk-brass-v)" />
            <ellipse cx="287" cy="70" rx="28" ry="19" fill="url(#lk-bake)" />
            <ellipse cx="278" cy="62" rx="14" ry="6" fill="rgba(255,255,255,0.16)" transform="rotate(-18 278 62)" />
            <ellipse cx="287" cy="86" rx="22" ry="3.5" fill="rgba(0,0,0,0.4)" />
          </g>
          <circle cx={PIVOT_X} cy={PIVOT_Y} r="7.5" fill="url(#lk-brass-v)" stroke="#4c3815" strokeWidth="1" />
          <circle cx={PIVOT_X} cy={PIVOT_Y} r="2.6" fill="#3a2a12" />
          {/* binding posts */}
          {[22, 40].map((x) => (
            <g key={x}>
              <circle cx={x} cy="116" r="6" fill="url(#lk-brass-v)" stroke="#4c3815" strokeWidth="0.8" />
              <circle cx={x} cy="116" r="2.2" fill="#2a1c0c" />
            </g>
          ))}
        </svg>
      </div>
    );
  }
}
