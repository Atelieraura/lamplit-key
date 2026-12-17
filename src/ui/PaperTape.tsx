import { Component } from "react";
import { Glyph } from "./Glyph.tsx";

interface TapeProps {
  text: string;
  pending?: string;
  placeholder?: string;
  cursor?: boolean;
}

/** The strip of paper that prints what the player keys or types. */
export class PaperTape extends Component<TapeProps> {
  override render() {
    const { text, pending, placeholder, cursor } = this.props;
    return (
      <div className="tape" role="status" aria-live="polite">
        <div className="txt">
          {text || <span style={{ opacity: 0.4, fontSize: 14, letterSpacing: "0.06em", fontWeight: 400 }}>{placeholder ?? ""}</span>}
          {cursor ? <span className="cur" /> : null}
        </div>
        <div className="pend">{pending ? <Glyph code={pending} /> : null}</div>
      </div>
    );
  }
}
