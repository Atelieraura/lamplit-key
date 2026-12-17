import { Component, createRef } from "react";
import { SignalBus } from "../core/SignalBus.ts";

/** The brass lamp in the header. It lights for every signal, sent or received. Driven by a ref, never by state. */
export class SignalLamp extends Component {
  private readonly el = createRef<HTMLDivElement>();
  private off: (() => void) | null = null;

  override componentDidMount(): void {
    this.off = SignalBus.shared.subscribe((on) => this.el.current?.classList.toggle("on", on));
  }

  override componentWillUnmount(): void {
    this.off?.();
  }

  override render() {
    return <div className="lamp" ref={this.el} aria-hidden="true" />;
  }
}
