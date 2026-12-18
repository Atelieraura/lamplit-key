import { Component } from "react";

interface GlyphProps {
  code: string;
  big?: boolean;
  huge?: boolean;
  lit?: boolean;
}

/** A dit is a round dot, a dah is a long bar. Used everywhere a code is shown. */
export class Glyph extends Component<GlyphProps> {
  override render() {
    const { code, big, huge, lit } = this.props;
    return (
      <span className={`glyph${big || huge ? " big" : ""}${huge ? " huge" : ""}${lit ? " lit" : ""}`} aria-label={code.replace(/\./g, "dit ").replace(/-/g, "dah ")}>
        {[...code].map((c, i) => (
          <i key={i} className={c === "-" ? "h" : "d"} />
        ))}
      </span>
    );
  }
}
