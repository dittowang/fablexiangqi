/**
 * Shared piece values + piece-square tables.
 *
 * Lives in its own module so board.ts can maintain an INCREMENTAL
 * material+PST score (Position.base) without a board↔eval import cycle.
 *
 * (a) MATERIAL — soldier 100 before the river / 200 after, advisor 200,
 *     elephant 200, horse 400, cannon 450, chariot 900.
 * (b) PIECE-SQUARE TABLES — authored with xiangqi sense per type:
 *     soldiers grow strong advanced + central after crossing; cannons value
 *     the central file and back-rank threats; horses value forward
 *     development away from the rim; chariots value open advancement and
 *     ranks 7–8 pressure on the enemy palace; advisors/elephants/generals
 *     prefer their canonical guard points.
 *
 * Tables are authored from RED's perspective, rank 0 (red home) → rank 9;
 * black uses the rank-mirrored square. SVAL bakes material+PST+side-sign
 * per (pieceCode, square) so make/unmake updates cost two array reads.
 */
import { PieceType } from '../core/types';

export const MAT_ADVISOR = 200;
export const MAT_ELEPHANT = 200;
export const MAT_HORSE = 400;
export const MAT_CANNON = 450;
export const MAT_CHARIOT = 900;
export const MAT_SOLDIER_HOME = 100;
export const MAT_SOLDIER_CROSSED = 200;

/** victim value for MVV-LVA ordering (general huge so Kx never orders last) */
export const ORDER_VALUE: number[] = [10000, 200, 200, 400, 900, 450, 150];

/* eslint-disable prettier/prettier */
const PST_SOLDIER = [
  0,  0,  0,  0,  0,  0,  0,  0,  0, // y0
  0,  0,  0,  0,  0,  0,  0,  0,  0, // y1
  0,  0,  0,  0,  0,  0,  0,  0,  0, // y2
  0,  0,  0,  0,  0,  0,  0,  0,  0, // y3 start rank
  2,  4,  6,  8, 10,  8,  6,  4,  2, // y4 river bank
  6, 10, 14, 18, 20, 18, 14, 10,  6, // y5 crossed
 10, 16, 22, 28, 32, 28, 22, 16, 10, // y6 enemy soldier line
 14, 22, 30, 40, 44, 40, 30, 22, 14, // y7 palace approach
 16, 24, 32, 42, 46, 42, 32, 24, 16, // y8 palace rank
  8, 10, 12, 14, 14, 14, 12, 10,  8, // y9 old soldier, weaker
];

const PST_HORSE = [
 -8, -2,  2,  2, -4,  2,  2, -2, -8, // y0 undeveloped; center-blocked
 -6,  2,  6,  8,  8,  8,  6,  2, -6, // y1
 -4,  6, 10, 12, 12, 12, 10,  6, -4, // y2 屏风 posts
 -2,  8, 14, 16, 16, 16, 14,  8, -2, // y3
  0, 10, 16, 20, 20, 20, 16, 10,  0, // y4 river bank
  2, 12, 20, 24, 24, 24, 20, 12,  2, // y5
  4, 14, 24, 30, 32, 30, 24, 14,  4, // y6
  4, 16, 30, 34, 36, 34, 30, 16,  4, // y7 卧槽 approach
  2, 12, 26, 30, 30, 30, 26, 12,  2, // y8
  0,  8, 12, 16, 16, 16, 12,  8,  0, // y9 rim of enemy home
];

const PST_CHARIOT = [
 -2,  6,  4,  8, 10,  8,  4,  6, -2, // y0
  2,  8,  6, 10, 12, 10,  6,  8,  2, // y1
  2,  8,  6, 10, 12, 10,  6,  8,  2, // y2
  4, 10,  8, 12, 14, 12,  8, 10,  4, // y3
  6, 12, 10, 14, 16, 14, 10, 12,  6, // y4
  8, 14, 12, 16, 18, 16, 12, 14,  8, // y5
 10, 16, 14, 18, 20, 18, 14, 16, 10, // y6
 14, 20, 18, 24, 26, 24, 18, 20, 14, // y7 pressure ranks
 16, 24, 22, 28, 30, 28, 22, 24, 16, // y8 enemy palace rank
 12, 18, 16, 22, 24, 22, 16, 18, 12, // y9
];

const PST_CANNON = [
  0,  2,  4,  6,  8,  6,  4,  2,  0, // y0
  0,  2,  4,  6, 10,  6,  4,  2,  0, // y1
  2,  4,  6, 10, 14, 10,  6,  4,  2, // y2 home rank, central file prized
  2,  4,  6, 10, 14, 10,  6,  4,  2, // y3
  4,  6,  8, 12, 16, 12,  8,  6,  4, // y4
  4,  6,  8, 12, 16, 12,  8,  6,  4, // y5
  4,  8, 10, 14, 18, 14, 10,  8,  4, // y6
  6, 10, 12, 16, 22, 16, 12, 10,  6, // y7
  8, 12, 14, 20, 26, 20, 14, 12,  8, // y8 back-rank threats
 10, 14, 16, 24, 30, 24, 16, 14, 10, // y9 沉底炮
];

const PST_GENERAL = [
  0,  0,  0,  8, 12,  8,  0,  0,  0, // y0 bottom of palace = safest
  0,  0,  0,  0,  2,  0,  0,  0,  0, // y1
  0,  0,  0, -8, -8, -8,  0,  0,  0, // y2 exposed front of palace
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
];

const PST_ADVISOR = [
  0,  0,  0,  3,  0,  3,  0,  0,  0, // y0 corners
  0,  0,  0,  0,  6,  0,  0,  0,  0, // y1 center guard point
  0,  0,  0,  3,  0,  3,  0,  0,  0, // y2
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
];

const PST_ELEPHANT = [
  0,  0,  4,  0,  0,  0,  4,  0,  0, // y0 home points
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0,  0,  0,  0,  8,  0,  0,  0,  0, // y2 center 连环 point
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0,  0,  4,  0,  0,  0,  4,  0,  0, // y4 river-edge points
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0,
];
/* eslint-enable prettier/prettier */

const PST_BY_TYPE: number[][] = [
  PST_GENERAL,
  PST_ADVISOR,
  PST_ELEPHANT,
  PST_HORSE,
  PST_CHARIOT,
  PST_CANNON,
  PST_SOLDIER,
];

function materialAt(type: PieceType, redY: number): number {
  switch (type) {
    case PieceType.Advisor:
      return MAT_ADVISOR;
    case PieceType.Elephant:
      return MAT_ELEPHANT;
    case PieceType.Horse:
      return MAT_HORSE;
    case PieceType.Chariot:
      return MAT_CHARIOT;
    case PieceType.Cannon:
      return MAT_CANNON;
    case PieceType.Soldier:
      return redY >= 5 ? MAT_SOLDIER_CROSSED : MAT_SOLDIER_HOME;
    default:
      return 0; // general: material handled by mate scores
  }
}

/**
 * SVAL[(code-1)*90 + square] = signed material+PST for that piece code on
 * that ACTUAL board square (red positive, black negative; black squares
 * rank-mirrored into the red-perspective tables).
 */
export const SVAL = new Int32Array(14 * 90);
for (let code = 1; code <= 14; code++) {
  const side = code <= 7 ? 0 : 1;
  const type = ((code - 1) % 7) as PieceType;
  for (let s = 0; s < 90; s++) {
    const x = s % 9;
    const y = (s / 9) | 0;
    const redY = side === 0 ? y : 9 - y;
    const redSq = x + redY * 9;
    const v = materialAt(type, redY) + PST_BY_TYPE[type][redSq];
    SVAL[(code - 1) * 90 + s] = side === 0 ? v : -v;
  }
}
