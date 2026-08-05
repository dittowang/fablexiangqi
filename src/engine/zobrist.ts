/**
 * Zobrist hashing for xiangqi positions.
 *
 * 14 piece kinds (7 types x 2 sides) x 90 squares + one side-to-move key.
 * Keys are pairs of 32-bit words generated from a seeded deterministic PRNG
 * (core/rng mulberry32) so hashes are identical across worker / main thread /
 * vitest runs. The public `combineHash` folds (lo, hi) into a single exact
 * double: low 32 bits + 21 bits of hi => 53-bit hash, safe as a Map key and
 * as a TT verification key stored in a Float64Array.
 */
import { Rng } from '../core/rng';

/** piece code = 1 + side*7 + type, range 1..14; index below uses code-1. */
export const PIECE_CODES = 14;

const rng = new Rng(0x51a0c3e7);

function next32(): number {
  return Math.floor(rng.next() * 4294967296) | 0;
}

export const ZOB_LO = new Int32Array(PIECE_CODES * 90);
export const ZOB_HI = new Int32Array(PIECE_CODES * 90);
for (let i = 0; i < PIECE_CODES * 90; i++) {
  ZOB_LO[i] = next32();
  ZOB_HI[i] = next32();
}
export const ZOB_SIDE_LO = next32();
export const ZOB_SIDE_HI = next32();

/** Fold the incremental 32-bit pair into one exact 53-bit number. */
export function combineHash(lo: number, hi: number): number {
  return (hi & 0x1fffff) * 4294967296 + (lo >>> 0);
}
