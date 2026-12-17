/** Tiny pub/sub so the brass lamp in the header glows for every signal, sent or received. */
type Listener = (on: boolean) => void;

export class SignalBus {
  static readonly shared = new SignalBus();
  private readonly listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(on: boolean): void {
    this.listeners.forEach((fn) => fn(on));
  }
}
