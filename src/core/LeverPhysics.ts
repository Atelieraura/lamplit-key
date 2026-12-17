/**
 * Spring and damper for a key lever. The target angle is either rest or full travel. A hard stop at full travel
 * gives the small bounce a real brass lever has. The loop only runs while the lever is moving.
 */
export class LeverPhysics {
  private angle = 0;
  private vel = 0;
  private target = 0;
  private raf = 0;
  private last = 0;

  constructor(
    private readonly travel: number,
    private readonly apply: (angle: number) => void,
    private readonly stiffness = 900,
    private readonly damping = 38,
  ) {}

  press(on: boolean): void {
    this.target = on ? this.travel : 0;
    if (on) {
      // the finger drives the lever down hard and fast
      this.vel = Math.max(this.vel, this.travel * 40);
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly step = (now: number): void => {
    const dt = Math.min(0.032, (now - this.last) / 1000);
    this.last = now;
    const force = (this.target - this.angle) * this.stiffness - this.vel * this.damping;
    this.vel += force * dt;
    this.angle += this.vel * dt;
    if (this.angle > this.travel) {
      this.angle = this.travel;
      this.vel = -this.vel * 0.22; // contact bounce
    }
    if (this.angle < 0) {
      this.angle = 0;
      this.vel = -this.vel * 0.3; // rest stop
    }
    this.apply(this.angle);
    if (Math.abs(this.vel) < 0.02 && Math.abs(this.angle - this.target) < 0.01) {
      this.angle = this.target;
      this.apply(this.angle);
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(this.step);
  };
}
