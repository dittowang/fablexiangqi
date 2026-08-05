/**
 * FEN parsing/serialization for xiangqi, shared by UI and engine.
 * Standard xiangqi FEN: ranks 9→0 (black side first), letters
 * k/a/b/n/r/c/p (black lowercase, red uppercase; K A B N R C P),
 * side to move 'w' (red) or 'b' (black).
 *
 * START_FEN is the classical initial position.
 */
import { BLACK, FILES, Piece, PieceType, RANKS, RED, Side } from './types';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';

const LETTER_TO_TYPE: Record<string, PieceType> = {
  k: PieceType.General,
  a: PieceType.Advisor,
  b: PieceType.Elephant,
  n: PieceType.Horse,
  r: PieceType.Chariot,
  c: PieceType.Cannon,
  p: PieceType.Soldier,
};
const TYPE_TO_LETTER: Record<PieceType, string> = {
  [PieceType.General]: 'k',
  [PieceType.Advisor]: 'a',
  [PieceType.Elephant]: 'b',
  [PieceType.Horse]: 'n',
  [PieceType.Chariot]: 'r',
  [PieceType.Cannon]: 'c',
  [PieceType.Soldier]: 'p',
};

export interface ParsedFen {
  pieces: Piece[];
  sideToMove: Side;
}

/**
 * Parse a FEN. Piece ids are assigned deterministically: red pieces get
 * 0..15, black 16..31, ordered by (type, then x, then y) so the same
 * position always yields the same ids. (Stable ids let the scene reuse
 * unit instances across setPosition calls.)
 */
export function parseFen(fen: string): ParsedFen {
  const [boardPart, sidePart] = fen.trim().split(/\s+/);
  const rows = boardPart.split('/');
  if (rows.length !== RANKS) throw new Error(`bad FEN: ${rows.length} ranks`);
  const raw: { side: Side; type: PieceType; x: number; y: number }[] = [];
  for (let r = 0; r < RANKS; r++) {
    const y = RANKS - 1 - r; // first FEN row is rank 9 (black home)
    let x = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '9') {
        x += ch.charCodeAt(0) - 48;
      } else {
        const lower = ch.toLowerCase();
        const type = LETTER_TO_TYPE[lower];
        if (type === undefined) throw new Error(`bad FEN char ${ch}`);
        const side: Side = ch === lower ? BLACK : RED;
        raw.push({ side, type, x, y });
        x++;
      }
    }
    if (x !== FILES) throw new Error(`bad FEN rank width ${x}`);
  }
  raw.sort((a, b) => a.side - b.side || a.type - b.type || a.x - b.x || a.y - b.y);
  let redId = 0;
  let blackId = 16;
  const pieces: Piece[] = raw.map((p) => ({
    id: p.side === RED ? redId++ : blackId++,
    side: p.side,
    type: p.type,
    x: p.x,
    y: p.y,
    alive: true,
  }));
  return { pieces, sideToMove: sidePart === 'b' ? BLACK : RED };
}

export function toFen(pieces: readonly Piece[], sideToMove: Side): string {
  const grid: (Piece | null)[][] = Array.from({ length: RANKS }, () =>
    Array(FILES).fill(null),
  );
  for (const p of pieces) if (p.alive) grid[p.y][p.x] = p;
  const rows: string[] = [];
  for (let y = RANKS - 1; y >= 0; y--) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < FILES; x++) {
      const p = grid[y][x];
      if (!p) {
        empty++;
        continue;
      }
      if (empty > 0) {
        row += empty;
        empty = 0;
      }
      const letter = TYPE_TO_LETTER[p.type];
      row += p.side === RED ? letter.toUpperCase() : letter;
    }
    if (empty > 0) row += empty;
    rows.push(row);
  }
  return `${rows.join('/')} ${sideToMove === BLACK ? 'b' : 'w'}`;
}
