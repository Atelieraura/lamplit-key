import { HapticsService } from "./HapticsService.ts";

export interface PressHandlers {
  down: () => void;
  up: () => void;
}

/**
 * Binds press and release to an element the way each platform needs it.
 * On iPhone an invisible native switch sits over the element (the only reliable Taptic route) and reports the
 * pointer events. Everywhere else plain pointer events are used. One finger at a time, cancel is always a release,
 * so a key can never stay stuck down.
 */
export class PressBinder {
  static bind(el: HTMLElement, h: PressHandlers): () => void {
    let active = false;
    const down = () => {
      if (active) return;
      active = true;
      h.down();
    };
    const up = () => {
      if (!active) return;
      active = false;
      h.up();
    };
    if (HapticsService.shared.needsOverlay) {
      const off = HapticsService.shared.attach(el, { onDown: down, onUp: up });
      return () => {
        off();
        up();
      };
    }
    let id: number | null = null;
    const pd = (e: PointerEvent) => {
      if (id !== null) return;
      id = e.pointerId;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* optional */
      }
      e.preventDefault();
      down();
    };
    const pu = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      up();
    };
    el.addEventListener("pointerdown", pd);
    el.addEventListener("pointerup", pu);
    el.addEventListener("pointercancel", pu);
    el.addEventListener("lostpointercapture", pu);
    const ctx = (e: Event) => e.preventDefault();
    el.addEventListener("contextmenu", ctx);
    return () => {
      el.removeEventListener("pointerdown", pd);
      el.removeEventListener("pointerup", pu);
      el.removeEventListener("pointercancel", pu);
      el.removeEventListener("lostpointercapture", pu);
      el.removeEventListener("contextmenu", ctx);
      up();
    };
  }
}
