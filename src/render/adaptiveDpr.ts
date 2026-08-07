/**
 * AdaptiveDpr — rolling-EMA frame-time governor stepping the render DPR
 * down a fixed ladder [2.0, 1.75, 1.5, 1.25] when frames run past
 * RENDER.adaptiveBudgetMs, and back up when comfortably under.
 *
 *  - EMA (alpha 0.08) smooths spikes; a single GC hitch never steps.
 *  - hysteresis: step down above budget, step up only below 0.65×budget.
 *  - 1s cooldown between steps (clock.t — deterministic-safe).
 *
 * Integration: the owner (debugStage now, main.ts after integration)
 * feeds `noteFrame(frameMs)` with measured frame cost each frame; DPR
 * changes flow through the provided apply callback — typically
 * `(dpr) => pipeline.setSize(w, h, dpr)`.
 */
import { RENDER } from '../core/config';
import { clock } from '../core/clock';

export const DPR_LADDER = [2.0, 1.75, 1.5, 1.25] as const;

export interface AdaptiveDprOpts {
  budgetMs?: number;
  /** step up when EMA < budget * this (default 0.65) */
  upFraction?: number;
  /** seconds between steps (default 1.0) */
  cooldownS?: number;
  /** starting ladder index (default 0 = 2.0) */
  startIndex?: number;
  /** frames ignored before stepping is allowed (page-load hitches; default 45) */
  warmupFrames?: number;
  /** log step changes to console (default true) */
  log?: boolean;
}

export class AdaptiveDpr {
  /** step history for tests: {t, dpr, emaMs} */
  readonly history: { t: number; dpr: number; emaMs: number }[] = [];

  private apply: (dpr: number) => void;
  private budgetMs: number;
  private upFraction: number;
  private cooldownS: number;
  private index: number;
  private ema = 0;
  private primed = false;
  private warmupLeft: number;
  private lastStepT = -Infinity;
  private log: boolean;

  constructor(apply: (dpr: number) => void, opts: AdaptiveDprOpts = {}) {
    this.apply = apply;
    this.budgetMs = opts.budgetMs ?? RENDER.adaptiveBudgetMs;
    this.upFraction = opts.upFraction ?? 0.65;
    this.cooldownS = opts.cooldownS ?? 1.0;
    this.index = opts.startIndex ?? 0;
    this.warmupLeft = opts.warmupFrames ?? 45;
    this.log = opts.log ?? true;
    this.apply(this.dpr);
  }

  get dpr(): number {
    return DPR_LADDER[this.index];
  }

  get emaMs(): number {
    return this.ema;
  }

  /** Feed one frame's measured cost in ms. */
  noteFrame(frameMs: number): void {
    if (this.warmupLeft > 0) {
      this.warmupLeft--;
      return; // page-load hitches must not poison the EMA
    }
    // clamp lone hitches (dynamic imports, shader compiles, GC) so a single
    // 100ms+ frame cannot push the EMA over budget by itself — with delta
    // feeding the EMA idles at the vsync period, leaving only a few ms of
    // margin. Sustained misses (~2× period) pass the clamp and still step.
    const sample = Math.min(frameMs, this.budgetMs * 2.5);
    if (!this.primed) {
      this.ema = sample;
      this.primed = true;
    } else {
      this.ema += 0.08 * (sample - this.ema);
    }
    if (clock.t - this.lastStepT < this.cooldownS) return;
    if (this.ema > this.budgetMs && this.index < DPR_LADDER.length - 1) {
      this.step(this.index + 1);
    } else if (this.ema < this.budgetMs * this.upFraction && this.index > 0) {
      this.step(this.index - 1);
    }
  }

  private step(nextIndex: number): void {
    this.index = nextIndex;
    this.lastStepT = clock.t;
    // stepping resets the EMA toward the budget midpoint so the new DPR
    // gets a fair measurement window instead of inheriting stale cost
    this.ema = this.budgetMs * (0.5 + this.upFraction * 0.5);
    this.history.push({ t: clock.t, dpr: this.dpr, emaMs: this.ema });
    if (this.log) console.info(`[adaptiveDpr] t=${clock.t.toFixed(2)}s → dpr ${this.dpr}`);
    this.apply(this.dpr);
  }
}
