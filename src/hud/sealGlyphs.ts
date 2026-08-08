/**
 * Seal-script-flavored (篆书风) glyph library — hand-authored stroke data.
 *
 * Every visible character in the HUD is painted from this data; no fonts.
 * Each glyph is an array of strokes; each stroke a polyline in a 0..100
 * box (y down). Rendering: even-width round-capped strokes with slight
 * endpoint taper, softly rounded corners, optional seeded jitter so the
 * ink reads hand-pressed, never vector-crisp.
 *
 * Legibility law: stylization is allowed, but every character must be
 * unambiguously readable by a Chinese reader. Structure follows regular
 * script; the seal flavor comes from even stroke weight, rounded turns
 * and slight vertical elongation.
 */
import { Rng } from '../core/rng';

export interface GlyphStroke {
  /** polyline points in glyph box 0..1 */
  pts: [number, number][];
  /** width factor for this stroke */
  w?: number;
}

export interface Glyph {
  strokes: GlyphStroke[];
  /** glyph-level width factor (dense glyphs draw thinner) */
  wf: number;
}

/** raw stroke: flat [x0,y0,x1,y1,...] in 0..100, or {p, w} */
type RawStroke = number[] | { p: number[]; w: number };
/** raw glyph: stroke list, or {s, w} with glyph width factor override */
type RawGlyph = RawStroke[] | { s: RawStroke[]; w: number };

// ---------------------------------------------------------------------------
// Stroke data
// ---------------------------------------------------------------------------

const RAW: Record<string, RawGlyph> = {
  // ----- Chinese numerals 一..九 -----
  一: [[8, 52, 92, 52]],
  二: [
    [20, 32, 80, 32],
    [10, 70, 90, 70],
  ],
  三: [
    [18, 24, 82, 24],
    [24, 50, 76, 50],
    [10, 78, 90, 78],
  ],
  四: [
    [14, 24, 14, 78],
    [14, 24, 86, 24],
    [86, 24, 86, 78],
    [40, 26, 36, 50, 27, 62],
    [60, 26, 60, 48, 64, 58, 72, 60],
    [14, 78, 86, 78],
  ],
  五: [
    [16, 20, 84, 20],
    [48, 20, 44, 46, 38, 74],
    [40, 46, 66, 46, 68, 60, 68, 74],
    [10, 76, 90, 76],
  ],
  六: [
    [50, 8, 51, 22],
    [10, 38, 90, 38],
    [36, 52, 30, 64, 22, 78],
    [64, 52, 70, 64, 78, 78],
  ],
  七: [
    [10, 46, 88, 34],
    [46, 10, 46, 60, 50, 72, 62, 76, 84, 74, 88, 66],
  ],
  八: [
    [46, 18, 38, 44, 26, 66, 16, 80],
    [54, 18, 62, 44, 74, 66, 84, 80],
  ],
  九: [
    [46, 10, 40, 40, 28, 66, 14, 84],
    [24, 32, 62, 32, 62, 56, 64, 72, 72, 80, 82, 78, 88, 68],
  ],

  // ----- Arabic digits 0-9 (stroke-drawn, matching weight) -----
  '0': [
    [50, 16, 61, 21, 66, 36, 66, 62, 61, 79, 50, 84, 39, 79, 34, 62, 34, 36, 39, 21, 50, 16],
  ],
  '1': [
    [36, 30, 50, 16],
    [50, 16, 50, 84],
  ],
  '2': [
    [32, 30, 36, 20, 48, 15, 62, 18, 68, 28, 66, 40, 54, 56, 40, 68, 30, 82],
    [30, 82, 72, 82],
  ],
  '3': [
    [32, 24, 42, 16, 56, 16, 66, 24, 66, 36, 56, 45, 47, 47],
    [47, 47, 60, 50, 68, 60, 66, 74, 55, 84, 41, 84, 31, 76],
  ],
  '4': [
    [60, 14, 58, 14, 30, 58, 78, 58],
    [60, 14, 60, 86],
  ],
  '5': [
    [66, 16, 36, 16, 33, 46],
    [33, 46, 44, 40, 56, 40, 67, 48, 70, 62, 63, 76, 48, 84, 34, 78],
  ],
  '6': [
    [62, 14, 48, 22, 38, 38, 34, 56, 36, 72, 46, 84, 58, 84, 67, 74, 67, 60, 58, 51, 46, 52, 37, 60],
  ],
  '7': [
    [30, 16, 72, 16],
    [72, 16, 58, 46, 47, 84],
  ],
  '8': [
    [50, 14, 62, 18, 66, 30, 60, 42, 50, 46, 40, 42, 34, 30, 38, 18, 50, 14],
    [50, 46, 64, 52, 69, 64, 64, 78, 50, 84, 36, 78, 31, 64, 36, 52, 50, 46],
  ],
  '9': [
    [64, 34, 58, 46, 46, 50, 36, 44, 32, 32, 38, 20, 50, 15, 61, 20, 64, 34],
    [64, 34, 64, 56, 56, 76, 44, 86],
  ],

  // ----- movement 進 退 平 前 後 -----
  進: {
    w: 0.78,
    s: [
      // 隹
      [50, 8, 40, 20],
      [42, 20, 42, 72],
      [66, 4, 58, 14],
      [70, 14, 70, 72],
      [42, 26, 92, 26],
      [46, 41, 90, 41],
      [46, 56, 90, 56],
      [42, 72, 92, 72],
      // 辶
      [16, 22, 22, 32],
      [12, 44, 26, 48, 16, 58, 28, 62],
      [10, 68, 22, 80, 48, 86, 76, 86, 94, 80],
    ],
  },
  退: {
    w: 0.8,
    s: [
      // 艮
      [42, 8, 42, 42],
      [42, 8, 86, 8],
      [86, 8, 86, 42],
      [42, 25, 86, 25],
      [42, 42, 86, 42],
      [42, 42, 42, 58, 54, 51],
      [68, 44, 52, 58],
      [58, 50, 78, 62, 92, 70],
      // 辶
      [16, 16, 22, 26],
      [12, 38, 26, 42, 16, 52, 28, 56],
      [10, 64, 22, 78, 48, 86, 76, 86, 94, 80],
    ],
  },
  平: [
    [16, 20, 84, 20],
    [34, 34, 29, 48],
    [66, 34, 71, 48],
    [8, 60, 92, 60],
    [50, 20, 50, 92],
  ],
  前: {
    w: 0.85,
    s: [
      [34, 6, 28, 18],
      [66, 6, 72, 18],
      [10, 24, 90, 24],
      // 月
      [27, 34, 25, 58, 18, 84],
      [27, 34, 47, 34],
      [47, 34, 47, 80, 41, 86],
      [29, 49, 45, 49],
      [29, 63, 45, 63],
      // 刂
      [61, 36, 61, 60],
      [78, 30, 78, 80, 70, 88],
    ],
  },
  後: {
    w: 0.8,
    s: [
      // 彳
      [26, 8, 14, 24],
      [30, 24, 14, 44],
      [22, 38, 22, 86],
      // 幺
      [56, 8, 44, 22, 56, 28],
      [56, 28, 42, 44, 56, 48],
      [64, 40, 70, 48],
      // 夂 (bottom-right)
      [60, 54, 48, 70, 36, 84],
      [46, 58, 74, 58, 56, 76, 46, 84],
      [52, 68, 68, 78, 88, 88],
    ],
  },

  // ----- piece characters -----
  帥: {
    w: 0.85,
    s: [
      [32, 6, 18, 16],
      [18, 20, 18, 78],
      [40, 20, 40, 78],
      [18, 20, 40, 20],
      [18, 48, 40, 48],
      [18, 78, 40, 78],
      // 巾
      [56, 34, 56, 70],
      [56, 34, 92, 34],
      [92, 34, 92, 70, 87, 74],
      [74, 16, 74, 92],
    ],
  },
  // NOTE: drawn in the simplified 将 structure (丬+夕+寸) — a real hanzi
  // that reads cleanly at every size. A traditional 爿-radical redraw was
  // attempted and reverted: at seal weight the bed-frame rungs box up and
  // stop reading as 爿 (audit shots/tick/jiang.png). Register variance with
  // neighbouring traditional forms (漢勝) is accepted and documented.
  將: {
    w: 0.8,
    s: [
      // 丬
      [26, 8, 26, 88],
      [14, 26, 22, 38],
      [12, 58, 22, 48],
      // 夕 with dot
      [46, 8, 38, 26, 30, 42],
      [46, 10, 72, 10, 58, 32, 44, 44],
      [54, 20, 60, 30],
      // 寸
      [40, 52, 94, 52],
      [74, 42, 74, 86, 65, 91],
      [52, 62, 58, 72],
    ],
  },
  仕: [
    [30, 10, 16, 34],
    [24, 28, 24, 88],
    [42, 32, 94, 32],
    [68, 12, 68, 74],
    [48, 74, 88, 74],
  ],
  士: [
    [12, 32, 88, 32],
    [50, 10, 50, 78],
    [22, 78, 78, 78],
  ],
  相: [
    [26, 8, 26, 90],
    [8, 30, 46, 30],
    [24, 38, 12, 60],
    [28, 38, 44, 58],
    // 目
    [56, 16, 56, 84],
    [88, 16, 88, 84],
    [56, 16, 88, 16],
    [56, 39, 88, 39],
    [56, 61, 88, 61],
    [56, 84, 88, 84],
  ],
  象: {
    w: 0.8,
    s: [
      [50, 4, 38, 14],
      [42, 6, 64, 6, 58, 17],
      // 口
      [36, 20, 66, 20],
      [36, 20, 36, 34],
      [66, 20, 66, 34],
      [36, 34, 66, 34],
      // spine 弯钩 with a small upward hook
      [51, 34, 58, 52, 55, 72, 46, 86, 55, 83],
      // parallel left sweeps
      [48, 40, 33, 50, 16, 56],
      [50, 50, 34, 62, 20, 72],
      [62, 44, 52, 58, 42, 72],
      // right 捺
      [58, 58, 74, 70, 90, 82],
    ],
  },
  馬: {
    w: 0.8,
    s: [
      // left spine poking above the mane bars — the telltale 馬 silhouette
      // (a closed narrow ladder box + long tail dashes reads as 鳥)
      [20, 2, 20, 50],
      // three wide mane bars over the boxed body
      [20, 14, 76, 14],
      [20, 26, 76, 26],
      [20, 38, 76, 38],
      [76, 12, 76, 50],
      // 横折钩 in one gesture: wide bar → right descender → left-up hook
      [8, 50, 90, 50, 90, 80, 80, 89, 72, 84],
      // 灬 — four short dots tucked high under the bar (not tail feathers)
      [22, 62, 18, 72],
      [39, 63, 37, 72],
      [55, 63, 55, 72],
      [70, 62, 75, 72],
    ],
  },
  車: [
    [14, 14, 86, 14],
    [50, 4, 50, 94],
    [30, 30, 70, 30],
    [30, 30, 30, 58],
    [70, 30, 70, 58],
    [30, 44, 70, 44],
    [30, 58, 70, 58],
    [10, 76, 90, 76],
  ],
  炮: {
    w: 0.85,
    s: [
      // 火
      [12, 30, 20, 44],
      [42, 26, 34, 40],
      [28, 8, 28, 44, 22, 66, 10, 86],
      [30, 50, 38, 68, 46, 80],
      // 包
      [60, 6, 50, 18],
      [58, 10, 86, 10, 86, 26],
      [58, 30, 82, 30],
      [58, 30, 58, 52],
      [82, 30, 82, 52],
      [58, 52, 82, 52],
      [58, 56, 58, 74, 74, 74, 88, 74, 88, 60],
    ],
  },
  砲: {
    w: 0.85,
    s: [
      // 石
      [8, 18, 46, 18],
      [30, 18, 20, 38, 10, 52],
      [16, 52, 42, 52],
      [16, 52, 16, 78],
      [42, 52, 42, 78],
      [16, 78, 42, 78],
      // 包
      [62, 6, 52, 18],
      [60, 10, 88, 10, 88, 26],
      [60, 30, 84, 30],
      [60, 30, 60, 52],
      [84, 30, 84, 52],
      [60, 52, 84, 52],
      [60, 56, 60, 74, 76, 74, 90, 74, 90, 60],
    ],
  },
  兵: [
    [48, 6, 30, 12],
    [32, 14, 32, 48],
    [32, 28, 70, 28],
    [64, 28, 64, 50],
    [12, 50, 88, 50],
    [40, 60, 32, 70, 22, 82],
    [60, 60, 68, 70, 78, 82],
  ],
  卒: [
    [50, 4, 50, 14],
    [14, 16, 86, 16],
    [32, 24, 22, 46],
    [32, 24, 44, 44],
    [68, 24, 58, 46],
    [68, 24, 80, 44],
    [10, 56, 90, 56],
    [50, 56, 50, 94],
  ],
  傌: {
    w: 0.78,
    s: [
      [26, 8, 12, 30],
      [19, 26, 19, 88],
      // 馬 compressed — same structure as the standalone glyph
      [40, 4, 40, 50],
      [40, 16, 82, 16],
      [40, 28, 82, 28],
      [40, 40, 82, 40],
      [82, 16, 82, 50],
      [32, 50, 92, 50, 92, 80, 83, 88, 76, 84],
      [44, 61, 40, 71],
      [57, 62, 55, 71],
      [69, 62, 69, 71],
      [80, 61, 85, 71],
    ],
  },
  俥: {
    w: 0.85,
    s: [
      [26, 8, 12, 30],
      [19, 26, 19, 88],
      // 車 compressed
      [38, 14, 94, 14],
      [66, 4, 66, 94],
      [50, 30, 82, 30],
      [50, 30, 50, 56],
      [82, 30, 82, 56],
      [50, 43, 82, 43],
      [50, 56, 82, 56],
      [36, 74, 96, 74],
    ],
  },

  // ----- river / armies 楚 河 漢 界 汉 -----
  楚: {
    w: 0.66,
    s: [
      // 林 — each 木: 横, 竖, then 撇/捺 sweeping from the bar junction,
      // LONGER than the vertical's tail so the unit reads 木 (not 未/术)
      // even at plaque stroke weight
      [10, 15, 42, 15],
      [26, 4, 26, 36],
      [26, 16, 11, 34],
      [26, 16, 41, 32],
      [56, 15, 88, 15],
      [72, 4, 72, 36],
      [72, 16, 57, 34],
      [72, 16, 87, 32],
      // 疋 (as in 定/是 feet) — 横; 竖 dropping from its left third with an
      // up-flick 提; 撇 from the bar curving down-left; long 捺 launching
      // from the 撇's midpoint down-right to the corner
      [30, 46, 64, 46],
      [36, 46, 36, 87, 53, 79],
      [62, 46, 55, 60, 46, 70],
      [54, 58, 72, 71, 93, 85],
    ],
  },
  河: [
    [18, 14, 26, 26],
    [12, 40, 20, 52],
    [10, 70, 26, 56],
    [36, 14, 92, 14],
    [42, 30, 66, 30],
    [42, 30, 42, 56],
    [66, 30, 66, 56],
    [42, 56, 66, 56],
    [80, 14, 80, 80, 71, 87],
  ],
  漢: {
    w: 0.75,
    s: [
      [16, 12, 24, 24],
      [10, 38, 18, 50],
      [8, 70, 24, 54],
      // 𦰩 — 廿, then a SHORT flat 口 (no middle bar: must not read 日),
      // then 二 with the centre vertical piercing both bars, then 人 legs
      // splitting BELOW the second bar (never a 大 fused into the box → 莫)
      [52, 4, 52, 18],
      [74, 4, 74, 18],
      [42, 11, 86, 11],
      [48, 22, 78, 22],
      [48, 22, 48, 34],
      [78, 22, 78, 34],
      [48, 34, 78, 34],
      [63, 34, 63, 68],
      [44, 47, 82, 47],
      [38, 60, 90, 60],
      [61, 68, 45, 89],
      [66, 68, 83, 89],
    ],
  },
  汉: [
    [18, 14, 26, 26],
    [12, 40, 20, 52],
    [10, 70, 26, 56],
    [40, 20, 82, 20, 80, 32],
    [80, 32, 66, 56, 42, 84],
    [48, 46, 68, 66, 90, 84],
  ],
  界: [
    // 田
    [28, 8, 72, 8],
    [28, 8, 28, 42],
    [72, 8, 72, 42],
    [28, 25, 72, 25],
    [50, 8, 50, 42],
    [28, 42, 72, 42],
    // 介
    [50, 46, 36, 62, 18, 76],
    [50, 46, 64, 62, 82, 76],
    [40, 66, 40, 88],
    [60, 66, 60, 92],
  ],

  // ----- results 勝 敗 和 -----
  勝: {
    w: 0.72,
    s: [
      // 月
      [22, 10, 20, 52, 13, 86],
      [22, 10, 42, 10],
      [42, 10, 42, 82, 36, 88],
      [24, 32, 40, 32],
      [24, 52, 40, 52],
      // 龹
      [60, 4, 55, 13],
      [76, 4, 81, 13],
      [56, 20, 84, 20],
      [52, 30, 88, 30],
      [66, 30, 54, 46],
      [72, 30, 88, 46],
      // 力
      [56, 56, 86, 56, 82, 86, 74, 92],
      [68, 56, 62, 74, 50, 90],
    ],
  },
  敗: {
    w: 0.78,
    s: [
      // 貝
      [16, 8, 44, 8],
      [16, 8, 16, 56],
      [44, 8, 44, 56],
      [16, 24, 44, 24],
      [16, 40, 44, 40],
      [16, 56, 44, 56],
      [24, 60, 14, 76],
      [37, 60, 46, 76],
      // 攵
      [66, 6, 54, 24],
      [56, 22, 88, 22, 66, 56, 50, 78],
      [58, 48, 74, 66, 92, 84],
    ],
  },
  和: [
    [38, 6, 24, 12],
    [8, 26, 46, 26],
    [27, 12, 27, 88],
    [25, 36, 12, 58],
    [29, 36, 43, 56],
    // 口
    [56, 32, 90, 32],
    [56, 32, 56, 68],
    [90, 32, 90, 68],
    [56, 68, 90, 68],
  ],

  // ----- annotations 妙 缓 失 -----
  妙: [
    // 女 — 撇点 folding into the open loop, a crossing 撇, level 横
    // (strokes must cross, not flank a spine, or it reads as 火 → 炒)
    [30, 12, 14, 46, 34, 80],
    [44, 18, 33, 50, 10, 82],
    [4, 42, 48, 42],
    // 少
    [72, 8, 72, 46],
    [58, 22, 62, 36],
    [88, 20, 84, 34],
    [92, 46, 76, 66, 54, 86],
  ],
  缓: {
    w: 0.78,
    s: [
      // 纟
      [34, 8, 20, 26, 32, 28],
      [32, 28, 18, 48, 30, 50],
      [14, 72, 36, 58],
      // 爰
      [56, 4, 46, 14],
      [58, 12, 57, 20],
      [70, 10, 70, 18],
      [83, 8, 81, 16],
      [50, 28, 86, 28],
      [52, 40, 84, 40],
      [48, 52, 90, 52],
      [66, 52, 52, 70, 40, 86],
      [50, 66, 68, 76, 92, 88],
    ],
  },
  失: [
    [40, 4, 28, 14],
    [24, 22, 76, 22],
    [12, 46, 88, 46],
    [52, 8, 47, 46, 36, 68, 18, 88],
    [52, 50, 68, 68, 88, 88],
  ],
  // 佳 (review "best line" label seal) = 亻 + 圭
  佳: {
    w: 0.85,
    s: [
      [26, 8, 12, 30],
      [19, 26, 19, 88],
      // 圭 — twin 土 on a shared spine
      [66, 6, 66, 88],
      [44, 22, 88, 22],
      [38, 46, 92, 46],
      [48, 66, 84, 66],
      [36, 88, 94, 88],
    ],
  },

  // ----- actions 悔 棋 提 示 新 局 复 盘 音 跳 过 -----
  悔: {
    w: 0.82,
    s: [
      [26, 8, 26, 88],
      [12, 26, 18, 40],
      [40, 24, 35, 38],
      // 每 = 𠂉 over 母 — NOTHING protrudes below 母's bottom bar
      [60, 6, 48, 16],
      [46, 18, 90, 18],
      // 母: 竖折 (left side leaning in, then bottom bar), 横折 (top bar,
      // right side down to the bottom), long crossing 横, two inner dots
      [54, 28, 48, 64, 90, 64],
      [54, 28, 86, 28, 83, 64],
      [43, 46, 93, 46],
      [64, 34, 67, 41],
      [67, 52, 70, 59],
    ],
  },
  棋: {
    w: 0.8,
    s: [
      [26, 8, 26, 90],
      [8, 30, 46, 30],
      [24, 38, 12, 60],
      [28, 38, 44, 58],
      // 其
      [60, 12, 60, 62],
      [82, 12, 82, 62],
      [54, 12, 88, 12],
      [60, 28, 82, 28],
      [60, 44, 82, 44],
      [50, 62, 94, 62],
      [59, 68, 52, 82],
      [83, 68, 90, 82],
    ],
  },
  提: {
    w: 0.78,
    s: [
      // 扌
      [10, 24, 42, 24],
      [28, 6, 28, 78, 19, 71],
      [12, 52, 40, 40],
      // 是
      [54, 6, 86, 6],
      [54, 6, 54, 32],
      [86, 6, 86, 32],
      [54, 19, 86, 19],
      [54, 32, 86, 32],
      [48, 42, 92, 42],
      [64, 42, 64, 66],
      [64, 56, 78, 56],
      [58, 44, 54, 68, 44, 88],
      [56, 70, 72, 80, 94, 88],
    ],
  },
  示: [
    [26, 14, 74, 14],
    [8, 36, 92, 36],
    [50, 36, 50, 88],
    [32, 48, 20, 70],
    [68, 48, 80, 70],
  ],
  新: {
    w: 0.75,
    s: [
      // 亲
      [30, 2, 30, 10],
      [12, 14, 48, 14],
      [22, 22, 26, 32],
      [40, 22, 36, 32],
      [10, 40, 50, 40],
      [30, 40, 30, 90],
      [28, 52, 14, 72],
      [32, 52, 46, 70],
      // 斤
      [88, 4, 62, 12],
      [64, 12, 62, 48, 54, 88],
      [62, 44, 94, 44],
      [79, 44, 79, 92],
    ],
  },
  局: [
    [20, 10, 80, 10],
    [80, 10, 80, 30],
    [22, 30, 80, 30],
    [20, 10, 20, 48, 12, 84],
    [32, 46, 88, 46, 88, 72],
    [42, 58, 70, 58],
    [42, 58, 42, 80],
    [70, 58, 70, 80],
    [42, 80, 70, 80],
  ],
  复: [
    [52, 2, 34, 11],
    [27, 14, 73, 14],
    [36, 22, 64, 22],
    [36, 22, 36, 46],
    [64, 22, 64, 46],
    [36, 34, 64, 34],
    [36, 46, 64, 46],
    [50, 46, 40, 60, 26, 74],
    [38, 54, 70, 54, 52, 74, 42, 82],
    [48, 66, 66, 78, 90, 88],
  ],
  盘: {
    w: 0.8,
    s: [
      [44, 2, 32, 10],
      [32, 12, 32, 46],
      [32, 12, 72, 12],
      [72, 12, 72, 42, 66, 48],
      [20, 30, 84, 30],
      [51, 18, 53, 24],
      [51, 36, 53, 42],
      // 皿
      [28, 54, 76, 54],
      [28, 54, 28, 78],
      [76, 54, 76, 78],
      [44, 54, 44, 78],
      [60, 54, 60, 78],
      [12, 80, 88, 80],
    ],
  },
  音: [
    [50, 2, 50, 12],
    [20, 14, 80, 14],
    [34, 22, 38, 32],
    [66, 22, 62, 32],
    [12, 38, 88, 38],
    // 日
    [32, 48, 68, 48],
    [32, 48, 32, 88],
    [68, 48, 68, 88],
    [32, 68, 68, 68],
    [32, 88, 68, 88],
  ],
  跳: {
    w: 0.72,
    s: [
      // ⻊
      [14, 8, 38, 8],
      [14, 8, 14, 26],
      [38, 8, 38, 26],
      [14, 26, 38, 26],
      [26, 26, 26, 72],
      [14, 48, 26, 48],
      [10, 76, 40, 64],
      // 兆
      [62, 6, 60, 36, 52, 62, 42, 82],
      [74, 6, 74, 44, 78, 64, 88, 70, 94, 58],
      [50, 24, 46, 36],
      [52, 50, 44, 62],
      [84, 22, 88, 34],
      [86, 46, 92, 54],
    ],
  },
  过: [
    // 寸
    [40, 24, 92, 24],
    [68, 10, 68, 62, 59, 56],
    [50, 36, 56, 46],
    // 辶
    [18, 16, 24, 26],
    [14, 38, 28, 42, 18, 52, 30, 56],
    [10, 64, 22, 78, 48, 86, 76, 86, 94, 80],
  ],

  // ----- difficulty 初 中 高 -----
  初: {
    w: 0.85,
    s: [
      [26, 4, 32, 12],
      [10, 20, 42, 20, 22, 42],
      [28, 32, 28, 86],
      [26, 52, 12, 72],
      [30, 52, 42, 68],
      // 刀
      [52, 18, 88, 18, 84, 58, 72, 86],
      [68, 18, 60, 48, 44, 82],
    ],
  },
  中: [
    [24, 22, 76, 22],
    [24, 22, 24, 56],
    [76, 22, 76, 56],
    [24, 56, 76, 56],
    [50, 4, 50, 94],
  ],
  高: [
    [50, 2, 50, 10],
    [14, 12, 86, 12],
    [38, 20, 62, 20],
    [38, 20, 38, 34],
    [62, 20, 62, 34],
    [38, 34, 62, 34],
    [22, 42, 78, 42],
    [22, 42, 22, 88],
    [78, 42, 78, 84, 71, 89],
    [38, 54, 62, 54],
    [38, 54, 38, 72],
    [62, 54, 62, 72],
    [38, 72, 62, 72],
  ],

  // ----- endgame reason words 死 困 长 投 子 -----
  死: [
    [8, 16, 90, 16],
    [36, 16, 28, 40, 14, 66],
    [38, 28, 56, 28, 40, 50, 26, 60],
    [62, 16, 62, 60, 72, 70, 84, 70, 90, 60],
    [74, 28, 58, 44],
  ],
  // 毙 = 比 over 死 (stalemate 困毙)
  毙: {
    w: 0.74,
    s: [
      // 比 (top): both units share the baseline y=30. Left = 横 crossing the
      // 竖 mid-height, foot flicking up-right (竖提). Right = short 撇 off
      // the 竖弯钩, which bends right ALONG the baseline and hooks up.
      [10, 14, 32, 14],
      [22, 3, 22, 30, 37, 24],
      [67, 3, 55, 12],
      [58, 3, 58, 20, 64, 28, 80, 29, 88, 21],
      // 死 (bottom, compressed)
      [8, 42, 90, 42],
      [36, 42, 29, 61, 15, 79],
      [38, 50, 55, 50, 41, 65, 28, 73],
      [61, 42, 61, 71, 70, 79, 84, 79, 90, 69],
      [73, 50, 58, 63],
    ],
  },
  困: [
    [14, 12, 86, 12],
    [14, 12, 14, 88],
    [86, 12, 86, 88],
    [14, 88, 86, 88],
    [50, 18, 50, 82],
    [28, 38, 72, 38],
    [46, 44, 32, 62],
    [54, 44, 68, 62],
  ],
  长: [
    [34, 6, 34, 66, 48, 56],
    [14, 28, 84, 28],
    [34, 34, 56, 56, 88, 84],
    [56, 12, 44, 22],
  ],
  投: [
    [8, 24, 40, 24],
    [26, 6, 26, 78, 17, 71],
    [10, 52, 38, 40],
    // 殳
    [58, 10, 54, 28],
    [58, 10, 82, 10, 84, 26, 92, 30],
    [54, 42, 86, 42, 60, 66, 46, 82],
    [56, 58, 72, 70, 92, 84],
  ],
  子: [
    [24, 12, 70, 12, 52, 32],
    [52, 32, 56, 52, 54, 78, 44, 86, 36, 80],
    [10, 48, 90, 48],
  ],
};

/** simplified/traditional conveniences → authored key */
const ALIASES: Record<string, string> = {
  进: '進',
  后: '後',
  马: '馬',
  车: '車',
  将: '將',
  帅: '帥',
  胜: '勝',
  败: '敗',
  長: '长',
  過: '过',
  復: '复',
  盤: '盘',
};

// ---------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------

const compiled = new Map<string, Glyph>();

function compile(key: string): Glyph | null {
  const k = RAW[key] ? key : ALIASES[key];
  if (!k || !RAW[k]) return null;
  let g = compiled.get(k);
  if (g) return g;
  const raw = RAW[k];
  const rawStrokes = Array.isArray(raw) ? raw : raw.s;
  const wf = Array.isArray(raw) ? autoWidth(rawStrokes) : raw.w;
  const strokes: GlyphStroke[] = rawStrokes.map((rs) => {
    const flat = Array.isArray(rs) ? rs : rs.p;
    const w = Array.isArray(rs) ? undefined : rs.w;
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i] / 100, flat[i + 1] / 100]);
    return { pts, w };
  });
  g = { strokes, wf };
  compiled.set(k, g);
  return g;
}

function autoWidth(strokes: RawStroke[]): number {
  const n = strokes.length;
  return Math.max(0.62, Math.min(1, 1.12 - n * 0.028));
}

export function hasGlyph(key: string): boolean {
  return !!RAW[key] || !!ALIASES[key];
}

export function glyphKeys(): string[] {
  return Object.keys(RAW);
}

// ---------------------------------------------------------------------------
// Painting
// ---------------------------------------------------------------------------

export interface DrawGlyphOptions {
  color?: string;
  /** stroke weight multiplier */
  weight?: number;
  /** seed for hand jitter; same seed = same ink, frame-stable */
  jitterSeed?: number;
  /** jitter amplitude multiplier (0 disables) */
  jitter?: number;
}

/**
 * Paint one tapered, round-capped, softly-cornered stroke.
 * `pts` are in canvas pixels. Exported for the HUD paint kit (ink lines).
 */
export function paintStroke(
  ctx: CanvasRenderingContext2D,
  pts: [number, number][],
  width: number,
  color: string,
  seed = 1,
  jitterAmp = 0,
): void {
  if (pts.length < 2) return;
  // 1) soften corners: cut interior vertices with quadratic curves
  const smooth: [number, number][] = [];
  const cut = Math.min(width * 0.9, 6);
  smooth.push(pts[0]);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const a = pts[i - 1];
    const b = pts[i + 1];
    const da = Math.hypot(p[0] - a[0], p[1] - a[1]);
    const db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ca = Math.min(cut, da * 0.4) / Math.max(1e-6, da);
    const cb = Math.min(cut, db * 0.4) / Math.max(1e-6, db);
    const p1: [number, number] = [p[0] - (p[0] - a[0]) * ca, p[1] - (p[1] - a[1]) * ca];
    const p2: [number, number] = [p[0] + (b[0] - p[0]) * cb, p[1] + (b[1] - p[1]) * cb];
    // quadratic corner sampled at 3 points
    smooth.push(p1);
    for (const t of [0.33, 0.66]) {
      const mt = 1 - t;
      smooth.push([
        mt * mt * p1[0] + 2 * mt * t * p[0] + t * t * p2[0],
        mt * mt * p1[1] + 2 * mt * t * p[1] + t * t * p2[1],
      ]);
    }
    smooth.push(p2);
  }
  smooth.push(pts[pts.length - 1]);

  // 2) resample by arc length
  let total = 0;
  const cum: number[] = [0];
  for (let i = 1; i < smooth.length; i++) {
    total += Math.hypot(smooth[i][0] - smooth[i - 1][0], smooth[i][1] - smooth[i - 1][1]);
    cum.push(total);
  }
  if (total < 0.5) {
    // dot stroke
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], width * 0.55, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const n = Math.max(6, Math.min(46, Math.ceil(total / Math.max(2, width * 0.6))));
  const rng = new Rng((seed * 2654435761) >>> 0);
  const ph1 = rng.range(0, Math.PI * 2);
  const ph2 = rng.range(0, Math.PI * 2);
  const f1 = rng.range(1.5, 3.2);
  const f2 = rng.range(4.0, 7.0);
  const samples: [number, number][] = [];
  let si = 1;
  for (let i = 0; i <= n; i++) {
    const d = (i / n) * total;
    while (si < cum.length - 1 && cum[si] < d) si++;
    const d0 = cum[si - 1];
    const d1 = cum[si];
    const t = d1 > d0 ? (d - d0) / (d1 - d0) : 0;
    const a = smooth[si - 1];
    const b = smooth[si];
    let x = a[0] + (b[0] - a[0]) * t;
    let y = a[1] + (b[1] - a[1]) * t;
    if (jitterAmp > 0) {
      const u = i / n;
      // perpendicular smooth noise
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const off =
        (Math.sin(u * f1 * Math.PI + ph1) * 0.6 + Math.sin(u * f2 * Math.PI + ph2) * 0.4) *
        jitterAmp;
      x += nx * off;
      y += ny * off;
    }
    samples.push([x, y]);
  }

  // 3) draw with endpoint taper
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const taperLen = Math.min(0.24, (width * 1.4) / total);
  let prev = samples[0];
  for (let i = 1; i < samples.length; i++) {
    const u = (i - 0.5) / n;
    const edge = Math.min(u, 1 - u);
    const k = edge >= taperLen ? 1 : 0.55 + 0.45 * (edge / taperLen);
    ctx.lineWidth = Math.max(0.4, width * k);
    ctx.beginPath();
    ctx.moveTo(prev[0], prev[1]);
    ctx.lineTo(samples[i][0], samples[i][1]);
    ctx.stroke();
    prev = samples[i];
  }
}

/**
 * Draw one glyph with its top-left at (x, y), em box `size` px tall.
 * The ink box is slightly narrower than tall (seal elongation).
 */
export function drawGlyph(
  ctx: CanvasRenderingContext2D,
  key: string,
  x: number,
  y: number,
  size: number,
  opts: DrawGlyphOptions = {},
): void {
  const g = compile(key);
  if (!g) {
    // unknown: draw a hollow box so the defect is visible in captures
    ctx.strokeStyle = opts.color ?? '#000';
    ctx.lineWidth = Math.max(1, size * 0.05);
    ctx.strokeRect(x + size * 0.2, y + size * 0.2, size * 0.6, size * 0.6);
    return;
  }
  const boxW = size * 0.9; // vertical elongation
  const ox = x + (size - boxW) / 2;
  const baseW = size * 0.072 * g.wf * (opts.weight ?? 1);
  const color = opts.color ?? '#1a1410';
  const seedBase = (opts.jitterSeed ?? 7) * 131 + key.charCodeAt(0) * 17;
  const jAmp = (opts.jitter ?? 1) * size * 0.006;
  for (let i = 0; i < g.strokes.length; i++) {
    const s = g.strokes[i];
    const pts: [number, number][] = s.pts.map((p) => [ox + p[0] * boxW, y + p[1] * size]);
    paintStroke(ctx, pts, baseW * (s.w ?? 1), color, seedBase + i * 31, jAmp);
  }
}

/** Horizontal run of glyphs. Returns total advance. */
export function drawTextH(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  opts: DrawGlyphOptions & { gap?: number } = {},
): number {
  const gap = opts.gap ?? size * 0.12;
  let cx = x;
  for (const ch of text) {
    const isDigit = ch >= '0' && ch <= '9';
    const adv = isDigit ? size * 0.62 : size;
    drawGlyph(ctx, ch, isDigit ? cx - size * 0.19 : cx, y, size, opts);
    cx += adv + gap;
  }
  return cx - x - gap;
}

/** Vertical run of glyphs (top→bottom). Returns total height. */
export function drawTextV(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  opts: DrawGlyphOptions & { gap?: number } = {},
): number {
  const gap = opts.gap ?? size * 0.14;
  let cy = y;
  for (const ch of text) {
    const isDigit = ch >= '0' && ch <= '9';
    const adv = isDigit ? size * 0.72 : size;
    drawGlyph(ctx, ch, x, isDigit ? cy - size * 0.14 : cy, size, opts);
    cy += adv + gap;
  }
  return cy - y - gap;
}
