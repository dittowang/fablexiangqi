/**
 * Search + eval + book tests.
 */
import { describe, expect, it } from 'vitest';
import { sq, BLACK, RED, Side } from '../src/core/types';
import { START_FEN, parseFen, toFen } from '../src/core/notation';
import { objToMove, Position } from '../src/engine/board';
import { generateLegal, legalMoves } from '../src/engine/movegen';
import { evaluate } from '../src/engine/eval';
import { MATE, searchMove } from '../src/engine/search';
import { buildBook } from '../src/engine/book';
import { adjudicate, MoveCheckFlag } from '../src/engine/rules';

/** Mirror a FEN: flip ranks, swap piece colors, swap side to move. */
function mirrorFen(fen: string): string {
  const parsed = parseFen(fen);
  const flipped = parsed.pieces.map((p) => ({
    ...p,
    side: (1 - p.side) as Side,
    y: 9 - p.y,
  }));
  return toFen(flipped, (1 - parsed.sideToMove) as Side);
}

describe('search finds mate', () => {
  it('finds a double-chariot ladder mate-in-2', () => {
    // Red: R(1,7), R(2,6), P(4,4) screen, K(4,0). Black: bare general (4,9).
    // 1. R(1,7)-(1,8)! (seals palace rank 8) forced K(3,9)/(5,9),
    // 2. R(2,6)-(2,9) mate along rank 9.
    const pos = Position.fromFen('4k4/9/1R7/2R6/9/4P4/9/9/9/4K4 w');
    const infos: number[] = [];
    const r = searchMove(pos, [pos.hash], {
      timeMs: 5000,
      maxDepth: 8,
      seed: 1,
      difficulty: 'hard',
      useBook: false,
      onIteration: (i) => infos.push(i.depth),
    });
    expect(r.move).not.toBeNull();
    // mate delivered on ply 3 => root score MATE - 3
    expect(r.scoreCp).toBeGreaterThanOrEqual(MATE - 3);
    // info posted per completed depth, strictly increasing
    expect(infos.length).toBeGreaterThan(0);
    expect([...infos].sort((a, b) => a - b)).toEqual(infos);
    // the mating line must actually be forced: play the pv and verify mate
    const sim = Position.fromFen('4k4/9/1R7/2R6/9/4P4/9/9/9/4K4 w');
    expect(r.pv.length).toBeGreaterThanOrEqual(3);
    for (const mv of r.pv) {
      const legal = legalMoves(sim).some((m) => m.from === mv.from && m.to === mv.to);
      expect(legal).toBe(true);
      sim.makeMove(objToMove(sim, mv));
    }
    expect(generateLegal(sim).length).toBe(0); // mated
    expect(sim.isCheckSide(sim.sideToMove)).toBe(true);
  });
});

describe('quiescence', () => {
  it('does not hang a chariot for a defended soldier at the horizon', () => {
    // Rx(4,5) wins a 100cp soldier but loses the 900cp chariot to the
    // horse (3,7) recapture — visible only through quiescence.
    const pos = Position.fromFen('3ak4/9/3n5/9/4p4/9/9/4R4/9/3AKA3 w');
    const r = searchMove(pos, [pos.hash], {
      timeMs: 1500,
      seed: 7,
      difficulty: 'hard',
      useBook: false,
    });
    expect(r.move).not.toBeNull();
    const grabbed = r.move!.from === sq(4, 2) && r.move!.to === sq(4, 5);
    expect(grabbed).toBe(false);
  });
});

describe('eval symmetry', () => {
  const positions = [
    START_FEN,
    '3ak4/9/3n5/9/4p4/9/9/4R4/9/3AKA3 w',
    '3ak4/4a4/9/4p4/2p6/9/4C4/4N4/9/3K5 w',
    '4k4/9/1R7/2R6/9/4P4/9/9/9/4K4 w',
    'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR b',
  ];
  it('mirrored positions evaluate to exactly the negated score', () => {
    for (const fen of positions) {
      const pos = Position.fromFen(fen);
      const mir = Position.fromFen(mirrorFen(fen));
      expect(evaluate(mir) + evaluate(pos), fen).toBe(0);
    }
  });
  it('the symmetric start position evaluates to 0', () => {
    expect(evaluate(Position.fromFen(START_FEN))).toBe(0);
  });
});

describe('transposition table', () => {
  const positions = [
    START_FEN,
    '3ak4/4a4/9/4p4/2p6/9/4C4/4N4/9/3K5 w',
    '3ak4/9/3n5/9/4p4/9/9/4R4/9/3AKA3 w',
  ];
  it('same best move at depth 5 with TT on and off (3 positions)', () => {
    for (const fen of positions) {
      const on = searchMove(Position.fromFen(fen), [], {
        timeMs: 60_000,
        maxDepth: 5,
        seed: 3,
        difficulty: 'hard',
        useBook: false,
        useTT: true,
      });
      const off = searchMove(Position.fromFen(fen), [], {
        timeMs: 60_000,
        maxDepth: 5,
        seed: 3,
        difficulty: 'hard',
        useBook: false,
        useTT: false,
      });
      expect(on.move, fen).not.toBeNull();
      expect(off.move, fen).not.toBeNull();
      expect(`${on.move!.from}-${on.move!.to}`, fen).toBe(`${off.move!.from}-${off.move!.to}`);
    }
  }, 120_000);
});

describe('opening book', () => {
  it('every authored book move is legal (zero rejects)', () => {
    const { map, rejected } = buildBook();
    expect(rejected).toEqual([]);
    expect(map.size).toBeGreaterThan(30);
  });
  it('hard difficulty plays a legal book move instantly from the start', () => {
    const pos = Position.fromFen(START_FEN);
    const r = searchMove(pos, [pos.hash], {
      timeMs: 5,
      seed: 42,
      difficulty: 'hard',
      useBook: true,
    });
    expect(r.move).not.toBeNull();
    expect(r.nodes).toBe(0); // came from book, not search
    const legal = legalMoves(pos).some(
      (m) => m.from === r.move!.from && m.to === r.move!.to,
    );
    expect(legal).toBe(true);
  });
  it('book choice is deterministic per seed and varies across seeds', () => {
    const pick = (seed: number) => {
      const pos = Position.fromFen(START_FEN);
      const r = searchMove(pos, [pos.hash], {
        timeMs: 5,
        seed,
        difficulty: 'hard',
        useBook: true,
      });
      return `${r.move!.from}-${r.move!.to}`;
    };
    expect(pick(5)).toBe(pick(5));
    const picks = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(pick));
    expect(picks.size).toBeGreaterThan(1); // weighted-random across lines
  });
});

describe('difficulty', () => {
  it('easy is deterministic for a fixed seed and legal', () => {
    const run = () => {
      const pos = Position.fromFen('3ak4/4a4/9/4p4/2p6/9/4C4/4N4/9/3K5 w');
      return searchMove(pos, [pos.hash], {
        timeMs: 2000,
        seed: 99,
        difficulty: 'easy',
      });
    };
    const a = run();
    const b = run();
    expect(a.move).not.toBeNull();
    expect(`${a.move!.from}-${a.move!.to}`).toBe(`${b.move!.from}-${b.move!.to}`);
    expect(a.depth).toBeLessThanOrEqual(3); // easy caps at depth 3
  });
});

describe('self-play smoke', () => {
  it('hard vs hard, 40 plies from the start: all moves legal, adjudicate never throws', () => {
    const pos = Position.fromFen(START_FEN);
    const hashes: number[] = [pos.hash];
    const flags: MoveCheckFlag[] = [];
    let pliesSinceCapture = 0;
    for (let ply = 0; ply < 40; ply++) {
      const r = searchMove(pos, hashes, {
        timeMs: 120,
        seed: 1000 + ply,
        difficulty: 'hard',
      });
      if (r.move === null) break; // no legal moves; adjudicate below decides
      // verify against a FRESH movegen on a rebuilt position
      const fresh = Position.fromFen(pos.toFen());
      const legal = generateLegal(fresh).map((m) => ({
        from: m & 127,
        to: (m >> 7) & 127,
      }));
      expect(
        legal.some((m) => m.from === r.move!.from && m.to === r.move!.to),
        `ply ${ply}: ${r.move.from}->${r.move.to} in ${pos.toFen()}`,
      ).toBe(true);
      const side = pos.sideToMove;
      const packed = objToMove(pos, r.move);
      const isCapture = pos.board[r.move.to] !== 0;
      pos.makeMove(packed);
      pliesSinceCapture = isCapture ? 0 : pliesSinceCapture + 1;
      flags.push({ side, check: pos.isCheckSide(pos.sideToMove) });
      hashes.push(pos.hash);
      let result: ReturnType<typeof adjudicate> = null;
      expect(() => {
        result = adjudicate(pos, hashes, flags, pliesSinceCapture);
      }).not.toThrow();
      if (result !== null) break;
    }
    // side-agnostic sanity: both generals still on the board
    expect(pos.board[pos.generalSq[RED]]).toBeGreaterThan(0);
    expect(pos.board[pos.generalSq[BLACK]]).toBeGreaterThan(0);
  }, 60_000);
});
