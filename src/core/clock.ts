/**
 * Central clock. Game code NEVER reads performance.now()/Date directly —
 * everything ticks from clock.t / clock.dt so the capture harness can run
 * fixed-step deterministic frames (`__fx.stepFrames`).
 */
export class GameClock {
  /** seconds since start (scaled) */
  t = 0;
  /** last frame delta, seconds (scaled) */
  dt = 0;
  /** global time scale (capture hold uses ~0.05) */
  timeScale = 1;
  /** when true, main loop does NOT auto-advance from rAF; harness steps. */
  deterministic = false;

  private lastReal = -1;

  /** Called by the main loop each rAF when not deterministic. */
  tickReal(nowMs: number): void {
    if (this.deterministic) return;
    if (this.lastReal < 0) this.lastReal = nowMs;
    const raw = Math.min(0.1, (nowMs - this.lastReal) / 1000);
    this.lastReal = nowMs;
    this.dt = raw * this.timeScale;
    this.t += this.dt;
  }

  /** Called by __fx.stepFrames in deterministic mode. */
  tickFixed(dtS: number): void {
    this.dt = dtS * this.timeScale;
    this.t += this.dt;
  }
}

export const clock = new GameClock();
