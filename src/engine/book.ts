/**
 * Opening book — real opening theory authored as coordinate move sequences
 * from the start position, 4–12 plies deep (the 中炮 mainlines run 10–12
 * plies), ~40 lines with weights.
 *
 * Moves are [fromX, fromY, toX, toY] tuples so the data stays readable and
 * reviewable against theory. Coordinate frame is the core board frame:
 * x 0..8 = Red's left→right, y 0 = Red home rank. Traditional numbering
 * maps as: red file F → x = 9-F, black file F → x = F-1; red 进 = +y,
 * black 进 = -y.
 *
 * The zobrist-keyed map is built lazily on first probe: each line is
 * replayed with full legality checking; any illegal book move rejects the
 * remainder of its line (rejections are exposed for the test suite, which
 * asserts there are none).
 */
import { Rng } from '../core/rng';
import { START_FEN } from '../core/notation';
import { MoveInt, packMove, Position } from './board';
import { generateLegal } from './movegen';

export interface BookLine {
  /** human name of the opening, for review against theory */
  name: string;
  weight: number;
  /** [fromX, fromY, toX, toY] plies from the start position, red first */
  moves: [number, number, number, number][];
}

export const BOOK_LINES: BookLine[] = [
  {
    name: '中炮进七兵对屏风马 (central cannon, 7th-pawn push vs screen horses)',
    weight: 10,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7], // 炮二平五 马8进7
      [7, 0, 6, 2], [8, 9, 7, 9], // 马二进三 车9平8
      [8, 0, 7, 0], [1, 9, 2, 7], // 车一平二 马2进3
      [2, 3, 2, 4], [6, 6, 6, 5], // 兵七进一 卒7进1
      [7, 0, 7, 6], [7, 7, 8, 7], // 车二进六 炮8平9
      [7, 6, 6, 6], [8, 7, 8, 8], // 车二平三 炮9退1
    ],
  },
  {
    name: '中炮过河车对屏风马平炮兑车 (river-crossing chariot, cannon trade offer)',
    weight: 9,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7], // 炮二平五 马8进7
      [7, 0, 6, 2], [8, 9, 7, 9], // 马二进三 车9平8
      [8, 0, 7, 0], [6, 6, 6, 5], // 车一平二 卒7进1
      [7, 0, 7, 6], [1, 9, 2, 7], // 车二进六 马2进3
      [1, 0, 2, 2], [7, 7, 8, 7], // 马八进七 炮8平9
      [7, 6, 6, 6], [8, 7, 8, 8], // 车二平三 炮9退1
    ],
  },
  {
    name: '五七炮对屏风马 (5-7 cannons vs screen horses)',
    weight: 7,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [1, 2, 2, 2], [2, 6, 2, 5], // 炮八平七 卒3进1
      [1, 0, 0, 2], [0, 9, 1, 9], // 马八进九 车1平2
    ],
  },
  {
    name: '五六炮对屏风马 (5-6 cannons vs screen horses)',
    weight: 6,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [1, 2, 3, 2], [0, 9, 1, 9], // 炮八平六 车1平2
    ],
  },
  {
    name: '中炮左马对屏风马 (central cannon, left horse first)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [1, 0, 2, 2], [1, 9, 2, 7], // 马八进七 马2进3
      [0, 0, 1, 0], [0, 9, 1, 9], // 车九平八 车1平2
    ],
  },
  {
    name: '顺炮直车 (same-direction cannons, straight chariot)',
    weight: 7,
    moves: [
      [7, 2, 4, 2], [7, 7, 4, 7], // 炮二平五 炮8平5
      [7, 0, 6, 2], [7, 9, 6, 7], // 马二进三 马8进7
      [8, 0, 7, 0], [8, 9, 7, 9], // 车一平二 车9平8
      [7, 0, 7, 6], [1, 9, 2, 7], // 车二进六 马2进3
      [1, 0, 2, 2], [2, 6, 2, 5], // 马八进七 卒3进1
    ],
  },
  {
    name: '顺炮横车 (same-direction cannons vs rank chariot)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [7, 7, 4, 7],
      [7, 0, 6, 2], [7, 9, 6, 7],
      [8, 0, 7, 0], [8, 9, 8, 8], // 车一平二 车9进1
      [7, 0, 7, 4], [8, 8, 3, 8], // 车二进四 车9平4
    ],
  },
  {
    name: '中炮对列炮 (opposing-direction cannons)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [1, 7, 4, 7], // 炮二平五 炮2平5
      [7, 0, 6, 2], [7, 9, 6, 7],
      [8, 0, 7, 0], [8, 9, 7, 9],
      [1, 0, 2, 2], [1, 9, 2, 7],
    ],
  },
  {
    name: '飞相局对屏风马 (elephant opening)',
    weight: 6,
    moves: [
      [6, 0, 4, 2], [7, 9, 6, 7], // 相三进五 马8进7
      [7, 0, 6, 2], [6, 6, 6, 5],
      [8, 0, 7, 0], [8, 9, 7, 9],
      [1, 2, 3, 2], [1, 9, 2, 7], // 炮八平六 马2进3
    ],
  },
  {
    name: '飞相对左中炮 (elephant opening vs left central cannon)',
    weight: 4,
    moves: [
      [6, 0, 4, 2], [7, 7, 4, 7], // 相三进五 炮8平5
      [7, 0, 6, 2], [7, 9, 6, 7],
      [8, 0, 7, 0], [8, 9, 7, 9],
      [5, 0, 4, 1], [1, 9, 2, 7], // 仕四进五 马2进3
    ],
  },
  {
    name: '对兵局 (opposing pawn openings)',
    weight: 5,
    moves: [
      [2, 3, 2, 4], [6, 6, 6, 5], // 兵七进一 卒7进1
      [1, 0, 2, 2], [7, 9, 6, 7],
      [0, 0, 1, 0], [8, 9, 8, 8], // 车九平八 车9进1
    ],
  },
  {
    name: '仙人指路对卒底炮 (immortal points the way vs pawn-base cannon)',
    weight: 4,
    moves: [
      [2, 3, 2, 4], [1, 7, 2, 7], // 兵七进一 炮2平3
      [6, 0, 4, 2], [2, 9, 4, 7], // 相三进五 象3进5
    ],
  },
  {
    name: '过宫炮 (palace-crossing cannon)',
    weight: 4,
    moves: [
      [7, 2, 3, 2], [7, 9, 6, 7], // 炮二平六 马8进7
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [6, 6, 6, 5],
      [5, 0, 4, 1], [1, 9, 2, 7], // 仕四进五 马2进3
    ],
  },
  {
    name: '起马局 (horse opening)',
    weight: 4,
    moves: [
      [7, 0, 6, 2], [6, 6, 6, 5], // 马二进三 卒7进1
      [2, 3, 2, 4], [7, 9, 6, 7], // 兵七进一 马8进7
      [1, 0, 2, 2], [1, 9, 2, 7],
      [8, 0, 7, 0], [8, 9, 7, 9],
    ],
  },
  {
    name: '士角炮 (advisor-corner cannon)',
    weight: 3,
    moves: [
      [7, 2, 5, 2], [7, 9, 6, 7], // 炮二平四 马8进7
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
    ],
  },
  {
    name: '中炮对反宫马 (central cannon vs opposite-palace horse)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [1, 9, 2, 7], // 炮二平五 马2进3
      [7, 0, 6, 2], [7, 7, 5, 7], // 马二进三 炮8平6
      [8, 0, 7, 0], [7, 9, 6, 7], // 车一平二 马8进7
      [2, 3, 2, 4], [3, 9, 4, 8], // 兵七进一 士4进5
    ],
  },
  {
    name: '中炮对单提马 (central cannon vs single-lift horse)',
    weight: 3,
    moves: [
      [7, 2, 4, 2], [1, 9, 2, 7],
      [7, 0, 6, 2], [7, 9, 8, 7], // 马二进三 马8进9
      [8, 0, 7, 0], [8, 9, 7, 9],
    ],
  },
  {
    name: '中炮过河车对屏风马飞象 (river chariot vs elephant lift)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [6, 6, 6, 5],
      [7, 0, 7, 6], [2, 9, 4, 7], // 车二进六 象3进5
    ],
  },
  {
    name: '中炮两头蛇 (two-headed snake pawn structure)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [6, 3, 6, 4], [1, 9, 2, 7], // 兵三进一 马2进3
      [2, 3, 2, 4], [6, 6, 6, 5], // 兵七进一 卒7进1
      [1, 0, 2, 2], [2, 9, 4, 7], // 马八进七 象3进5
    ],
  },
  {
    name: '中炮进三兵对屏风马 (3rd-pawn push)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [6, 3, 6, 4], [0, 9, 0, 8], // 兵三进一 车1进1
    ],
  },
  {
    name: '边马局 (rim horse opening)',
    weight: 3,
    moves: [
      [1, 0, 0, 2], [7, 9, 6, 7], // 马八进九 马8进7
      [1, 2, 2, 2], [8, 9, 7, 9], // 炮八平七 车9平8
      [0, 0, 1, 0], [1, 9, 2, 7], // 车九平八 马2进3
    ],
  },
  {
    name: '对相局 (opposing elephant openings)',
    weight: 4,
    moves: [
      [6, 0, 4, 2], [6, 9, 4, 7], // 相三进五 象7进5
      [7, 0, 6, 2], [7, 9, 6, 7],
      [8, 0, 7, 0], [8, 9, 7, 9],
      [6, 3, 6, 4], [6, 6, 6, 5],
    ],
  },
  {
    name: '仙人指路对起马 (immortal points the way vs horse)',
    weight: 3,
    moves: [
      [2, 3, 2, 4], [7, 9, 6, 7],
      [1, 0, 2, 2], [8, 9, 8, 8], // 马八进七 车9进1
      [0, 0, 1, 0], [8, 8, 3, 8], // 车九平八 车9平4
    ],
  },
  {
    name: '中炮过河车对屏风马补士 (river chariot vs advisor shore-up)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [6, 6, 6, 5],
      [7, 0, 7, 6], [3, 9, 4, 8], // 车二进六 士4进5
    ],
  },
  {
    name: '顺炮缓开车 (same-direction cannons, delayed chariot)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 7, 4, 7],
      [7, 0, 6, 2], [7, 9, 6, 7],
      [2, 3, 2, 4], [8, 9, 7, 9], // 兵七进一 车9平8
      [1, 0, 2, 2], [1, 9, 2, 7],
    ],
  },
  {
    name: '中炮直车七路马 (central cannon, left horse then chariots)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [1, 0, 2, 2], [8, 9, 7, 9], // 马八进七 车9平8
      [7, 0, 6, 2], [1, 9, 2, 7],
      [8, 0, 7, 0], [6, 6, 6, 5],
    ],
  },
  {
    name: '中炮对左炮封车 (vs left cannon blockading the chariot)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [7, 7, 7, 3], // 车一平二 炮8进4
      [1, 0, 2, 2], [2, 6, 2, 5], // 马八进七 卒3进1
    ],
  },
  {
    name: '中炮巡河车对屏风马 (river-patrol chariot)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [7, 0, 7, 4], [6, 6, 6, 5], // 车二进四 卒7进1
      [1, 0, 2, 2], [2, 9, 4, 7], // 马八进七 象3进5
    ],
  },
  {
    name: '中炮对屏风马左马盘河 (vs left horse to the river)',
    weight: 5,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [2, 3, 2, 4], [6, 6, 6, 5],
      [7, 0, 7, 6], [6, 7, 5, 5], // 车二进六 马7进6
    ],
  },
  {
    name: '五八炮对屏风马 (5-8 cannons, cannon crosses to the rank of pawns)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [1, 2, 1, 6], [2, 6, 2, 5], // 炮八进四 卒3进1
    ],
  },
  {
    name: '中炮横车对屏风马 (central cannon, rank chariot swings left)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [8, 0, 8, 1], [6, 6, 6, 5], // 车一进一 卒7进1
      [8, 1, 3, 1], [8, 9, 7, 9], // 车一平六 车9平8
      [7, 0, 6, 2], [1, 9, 2, 7], // 马二进三 马2进3
    ],
  },
  {
    name: '中炮对半途列炮 (half-way opposing cannons)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 7, 4, 7], // 车一平二 炮2平5
    ],
  },
  {
    name: '飞相对右中炮 (elephant opening vs right central cannon)',
    weight: 4,
    moves: [
      [6, 0, 4, 2], [1, 7, 4, 7], // 相三进五 炮2平5
      [1, 0, 2, 2], [1, 9, 2, 7], // 马八进七 马2进3
      [0, 0, 1, 0], [0, 9, 1, 9], // 车九平八 车1平2
    ],
  },
  {
    name: '过宫炮对左中炮 (palace-crossing cannon vs left central cannon)',
    weight: 3,
    moves: [
      [7, 2, 3, 2], [7, 7, 4, 7], // 炮二平六 炮8平5
      [7, 0, 6, 2], [7, 9, 6, 7], // 马二进三 马8进7
      [8, 0, 7, 0], [8, 9, 7, 9], // 车一平二 车9平8
    ],
  },
  {
    name: '飞相对进7卒 (elephant opening vs 7th-pawn push)',
    weight: 3,
    moves: [
      [6, 0, 4, 2], [6, 6, 6, 5], // 相三进五 卒7进1
      [7, 0, 6, 2], [7, 9, 6, 7], // 马二进三 马8进7
      [8, 0, 7, 0], [8, 9, 7, 9], // 车一平二 车9平8
    ],
  },
  {
    name: '中炮巡河炮对屏风马 (river-patrol cannon)',
    weight: 3,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7],
      [7, 0, 6, 2], [8, 9, 7, 9],
      [8, 0, 7, 0], [1, 9, 2, 7],
      [1, 2, 1, 4], [2, 6, 2, 5], // 炮八进二 卒3进1
    ],
  },
  {
    name: '仙人指路对还中炮 (immortal points the way vs counter central cannon)',
    weight: 3,
    moves: [
      [2, 3, 2, 4], [1, 7, 4, 7], // 兵七进一 炮2平5
      [1, 0, 2, 2], [1, 9, 2, 7], // 马八进七 马2进3
      [0, 0, 1, 0], [0, 9, 1, 9], // 车九平八 车1平2
    ],
  },
  {
    name: '五六炮对反宫马 (5-6 cannons vs opposite-palace horse)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [1, 9, 2, 7], // 炮二平五 马2进3
      [7, 0, 6, 2], [7, 7, 5, 7], // 马二进三 炮8平6
      [8, 0, 7, 0], [7, 9, 6, 7], // 车一平二 马8进7
      [1, 2, 3, 2], [0, 9, 1, 9], // 炮八平六 车1平2
    ],
  },
  {
    name: '飞相对士角炮 (elephant opening vs advisor-corner cannon)',
    weight: 3,
    moves: [
      [6, 0, 4, 2], [1, 7, 3, 7], // 相三进五 炮2平4
      [1, 0, 2, 2], [1, 9, 2, 7], // 马八进七 马2进3
      [0, 0, 1, 0], [0, 9, 1, 9], // 车九平八 车1平2
    ],
  },
  {
    name: '中炮对三步虎 (central cannon vs three-step tiger)',
    weight: 4,
    moves: [
      [7, 2, 4, 2], [7, 9, 6, 7], // 炮二平五 马8进7
      [7, 0, 6, 2], [7, 7, 8, 7], // 马二进三 炮8平9
      [8, 0, 7, 0], [8, 9, 7, 9], // 车一平二 车9平8
      [1, 0, 2, 2], [6, 6, 6, 5], // 马八进七 卒7进1
    ],
  },
];

export interface BookEntry {
  move: MoveInt;
  weight: number;
}

let bookMap: Map<number, BookEntry[]> | null = null;
let bookRejects: string[] = [];

/** Build (or return) the zobrist-keyed book map. */
export function buildBook(): { map: Map<number, BookEntry[]>; rejected: string[] } {
  if (bookMap) return { map: bookMap, rejected: bookRejects };
  const map = new Map<number, BookEntry[]>();
  const rejected: string[] = [];
  for (const line of BOOK_LINES) {
    const pos = Position.fromFen(START_FEN);
    for (let i = 0; i < line.moves.length; i++) {
      const [fx, fy, tx, ty] = line.moves[i];
      const from = fx + fy * 9;
      const to = tx + ty * 9;
      const legal = generateLegal(pos);
      const packed = packMove(from, to, pos.board[to]);
      if (!legal.includes(packed)) {
        rejected.push(`${line.name} ply ${i}: (${fx},${fy})->(${tx},${ty})`);
        break;
      }
      const key = pos.hash;
      let entries = map.get(key);
      if (!entries) {
        entries = [];
        map.set(key, entries);
      }
      const existing = entries.find((e) => e.move === packed);
      if (existing) existing.weight += line.weight;
      else entries.push({ move: packed, weight: line.weight });
      pos.makeMove(packed);
    }
  }
  bookMap = map;
  bookRejects = rejected;
  return { map, rejected };
}

/**
 * Probe the book for the position; returns a weighted-random book move
 * (seeded rng) or null when out of book.
 */
export function probeBook(pos: Position, rng: Rng): MoveInt | null {
  const { map } = buildBook();
  const entries = map.get(pos.hash);
  if (!entries || entries.length === 0) return null;
  let total = 0;
  for (const e of entries) total += e.weight;
  let r = rng.next() * total;
  for (const e of entries) {
    r -= e.weight;
    if (r <= 0) return e.move;
  }
  return entries[entries.length - 1].move;
}
