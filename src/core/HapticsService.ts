/**
 * Haptics for web, with the iOS Safari rules baked in.
 *
 * - Android and desktop Chrome: the Vibration API.
 * - iOS Safari 17.4+: there is no Vibration API. The only Taptic route is the native
 *   `<input type="checkbox" switch>` control, which ticks when its state changes.
 *   Rules learned the hard way (see the Noctiluca and Hadopsalm builds):
 *     1. The switch must be rendered, on screen and full size. display:none, 1px or off-screen variants are skipped.
 *     2. Since iOS 26.5 a scripted label.click() no longer ticks. A real finger must land on a real switch.
 *        So a control that wants a guaranteed tick gets an invisible switch laid over it (`attach`).
 *     3. A finger that lands on a switch cannot start a scroll. Overlay only controls that never scroll.
 *     4. React rewrites className on re-render, so overlays are positioned with inline style only.
 * Needs "System Haptics" on in iOS Settings. Everything here fails silently where unsupported.
 */
export type HapticKind = "tick" | "key" | "success" | "error";

export class HapticsService {
  static readonly shared = new HapticsService();

  private enabled = true;
  private label: HTMLLabelElement | null = null;
  private lastScriptTick = 0;
  private lastOverlayTick = 0;
  private readonly canVibrate = typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
  readonly isIOS =
    typeof navigator !== "undefined" &&
    (/iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  /** True on iPhone and iPad, where the overlay switch route is the only way to get a tick. */
  get needsOverlay(): boolean {
    return this.isIOS && !this.canVibrate;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
  }

  /** Builds the hidden fallback switch early so WebKit has laid it out long before the first tap. */
  arm(): void {
    if (typeof document === "undefined" || !document.body) return;
    if (this.label?.isConnected) return;
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.id = "lk-haptic-switch";
    input.tabIndex = -1;
    input.style.cssText = "margin:0;";
    const label = document.createElement("label");
    label.htmlFor = input.id;
    label.setAttribute("aria-hidden", "true");
    label.style.cssText =
      "position:fixed;left:0;bottom:0;opacity:0.01;pointer-events:none;z-index:-1;margin:0;padding:0;";
    label.appendChild(input);
    document.body.appendChild(label);
    this.label = label;
  }

  fire(kind: HapticKind = "tick"): void {
    if (!this.enabled) return;
    if (this.canVibrate) {
      try {
        navigator.vibrate(HapticsService.PATTERNS[kind]);
      } catch {
        /* optional */
      }
      return;
    }
    const pulses = kind === "error" ? 3 : kind === "success" ? 2 : 1;
    for (let i = 0; i < pulses; i += 1) window.setTimeout(() => this.scriptTick(), i * 70);
  }

  /**
   * Lays a real, invisible switch over `host`. A finger landing on it produces the Taptic tick on iOS,
   * and the press and release are reported through the callbacks so the host still behaves normally.
   * Returns a disposer. A no-op on platforms that do not need it.
   */
  attach(host: HTMLElement, handlers: { onDown?: (e: PointerEvent) => void; onUp?: (e: PointerEvent) => void }): () => void {
    if (!this.isIOS || this.canVibrate) return () => undefined;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    host.style.isolation = "isolate";
    const sw = document.createElement("input");
    sw.type = "checkbox";
    sw.tabIndex = -1;
    sw.setAttribute("switch", "");
    sw.setAttribute("aria-hidden", "true");
    sw.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0.011;z-index:5;touch-action:none;appearance:auto;";
    const down = (e: PointerEvent) => handlers.onDown?.(e);
    const up = (e: PointerEvent) => {
      this.lastOverlayTick = Date.now();
      handlers.onUp?.(e);
    };
    sw.addEventListener("pointerdown", down);
    sw.addEventListener("pointerup", up);
    sw.addEventListener("pointercancel", up);
    host.append(sw);
    return () => {
      sw.removeEventListener("pointerdown", down);
      sw.removeEventListener("pointerup", up);
      sw.removeEventListener("pointercancel", up);
      sw.remove();
    };
  }

  private scriptTick(): void {
    const now = Date.now();
    if (now - this.lastScriptTick < 40 || now - this.lastOverlayTick < 300) return;
    this.lastScriptTick = now;
    try {
      this.arm();
      this.label?.click();
    } catch {
      /* optional */
    }
  }

  private static readonly PATTERNS: Readonly<Record<HapticKind, number | number[]>> = {
    tick: 6,
    key: 9,
    success: [12, 50, 12],
    error: [20, 40, 20, 40, 20],
  };
}
