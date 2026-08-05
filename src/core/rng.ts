/**
 * Seedable RNG (mulberry32). ALL gameplay/visual randomness must flow
 * through an Rng instance so the capture harness can make runs
 * deterministic. Never call Math.random() in game code.
 */
export class Rng {
  private s: number;
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0;
  }
  /** [0, 1) */
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
  int(minIncl: number, maxExcl: number): number {
    return minIncl + Math.floor(this.next() * (maxExcl - minIncl));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[this.int(0, arr.length)];
  }
  /** Gaussian-ish via sum of 3 uniforms, centered 0, roughly [-1.5, 1.5] */
  noise(): number {
    return this.next() + this.next() + this.next() - 1.5;
  }
  reseed(seed: number): void {
    this.s = seed >>> 0;
  }
}

/** Shared visual rng — reseeded by __fx.deterministic(). */
export const visualRng = new Rng(20260805);
