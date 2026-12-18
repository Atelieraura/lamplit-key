import { Component } from "react";

interface Props {
  /** 1 to 10. The water rises as the levels go on and drops as steps are solved. */
  level: number;
  solved: number;
  steps: number;
  open: boolean;
}

/** The room the player is stuck in: a rain streaked window, a lamp, a sealed door and rising water. */
export class Scene extends Component<Props> {
  override render() {
    const { level, solved, steps, open } = this.props;
    const pressure = Math.min(1, level / 10) * 0.55 + 0.15;
    const water = 150 - 150 * Math.max(0.1, pressure - (solved / Math.max(1, steps)) * 0.18);
    return (
      <svg className="scene" viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`Sealed station room, level ${level}`}>
        <defs>
          <linearGradient id="sc-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a1c12" /><stop offset="1" stopColor="#120b07" /></linearGradient>
          <radialGradient id="sc-lamp" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#ffb454" stopOpacity="0.7" /><stop offset="1" stopColor="#ffb454" stopOpacity="0" /></radialGradient>
          <linearGradient id="sc-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2c4a4a" stopOpacity="0.85" /><stop offset="1" stopColor="#0f1d1f" /></linearGradient>
          <clipPath id="sc-win"><rect x="22" y="20" width="84" height="70" rx="42" /></clipPath>
        </defs>
        <rect width="360" height="150" fill="url(#sc-wall)" />
        <rect x="18" y="16" width="92" height="78" rx="46" fill="#5a4020" />
        <rect x="22" y="20" width="84" height="70" rx="42" fill="#0a1114" />
        <g clipPath="url(#sc-win)" stroke="#6f9a8a" strokeOpacity="0.55" strokeWidth="1">
          <g>
            {Array.from({ length: 14 }, (_, i) => (
              <line key={i} x1={26 + i * 6} y1={-20} x2={22 + i * 6} y2={-4}>
                <animateTransform attributeName="transform" type="translate" from="0 0" to="-6 120" dur={`${0.7 + (i % 4) * 0.12}s`} repeatCount="indefinite" begin={`${(i % 5) * 0.11}s`} />
              </line>
            ))}
          </g>
        </g>
        <line x1="64" y1="20" x2="64" y2="90" stroke="#5a4020" strokeWidth="3" />
        {/* desk and lamp */}
        <rect x="140" y="104" width="120" height="8" rx="3" fill="#3b2616" />
        <circle cx="200" cy="78" r="46" fill="url(#sc-lamp)" />
        <path d="M200 104 v-18 M188 104 h24" stroke="#b8914a" strokeWidth="3" strokeLinecap="round" />
        <path d="M188 86 q12 -26 24 0 z" fill="#b8914a" />
        <circle cx="200" cy="82" r="4" fill="#ffe2aa" />
        {/* door */}
        <rect x="282" y="26" width="58" height="96" rx="4" fill={open ? "#1c120b" : "#3b2616"} stroke="#7a5c2a" strokeWidth="2" />
        {open ? <rect x="288" y="32" width="46" height="84" fill="#ffb454" opacity="0.5" /> : <g><circle cx="296" cy="76" r="5" fill="#b8914a" /><rect x="290" y="50" width="10" height="8" rx="2" fill="#6b1f1f" /></g>}
        {/* rising water */}
        <rect x="0" y={water} width="360" height={150 - water} fill="url(#sc-water)" />
        <path d={`M0 ${water} q30 -5 60 0 t60 0 t60 0 t60 0 t60 0 t60 0`} fill="none" stroke="#8fb5a8" strokeOpacity="0.5" />
      </svg>
    );
  }
}
