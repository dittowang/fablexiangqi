/**
 * Rules — focused positions for every special xiangqi rule.
 * Square convention: sq(x, y) = x + y*9, x 0..8 red-left→right, y 0 red home.
 */
import { describe, expect, it } from 'vitest';
import { sq, RED, BLACK } from '../src/core/types';
import { Position } from '../src/engine/board';
import { generateLegal, legalMovesFrom } from '../src/engine/movegen';
import { adjudicate, MoveCheckFlag } from '../src/engine/rules';
import { moveToObj, objToMove } from '../src/engine/board';

function targets(pos: Position, from: number): Set<number> {
  return new Set(legalMovesFrom(pos, from).map((m) => m.to));
}

describe('flying general (对脸)', () => {
  it('blocks a screen piece from leaving the file', () => {
    // Red chariot at (4,5) is the only screen between the generals.
    const pos = Position.fromFen('4k4/9/9/9/4R4/9/9/9/9/4K4 w');
    const t = targets(pos, sq(4, 5));
    // moving along file 4 keeps the screen: legal
    expect(t.has(sq(4, 6))).toBe(true);
    expect(t.has(sq(4, 1))).toBe(true);
    // moving sideways exposes the facing generals: illegal
    expect(t.has(sq(3, 5))).toBe(false);
    expect(t.has(sq(8, 5))).toBe(false);
  });

  it('allows leaving the file when a second screen remains', () => {
    const pos = Position.fromFen('4k4/9/9/4p4/4R4/9/9/9/9/4K4 w');
    const t = targets(pos, sq(4, 5));
    expect(t.has(sq(3, 5))).toBe(true); // black pawn (4,6) still screens
  });

  it('a general cannot step onto an open facing file', () => {
    const pos = Position.fromFen('3k5/9/9/9/9/9/9/9/9/4K4 w');
    const t = targets(pos, sq(4, 0));
    expect(t.has(sq(3, 0))).toBe(false); // would face black general on file 3
    expect(t.has(sq(5, 0))).toBe(true);
    expect(t.has(sq(4, 1))).toBe(true);
  });

  it('delivers mate-support: defended-by-facing chariot cannot be captured', () => {
    // Red chariot at (4,8) checks; capturing it would face the red general.
    const pos = Position.fromFen('4k4/4R4/9/9/9/9/9/9/9/4K4 b');
    expect(pos.isCheckSide(BLACK)).toBe(true);
    const t = targets(pos, sq(4, 9));
    expect(t.has(sq(4, 8))).toBe(false); // capture illegal: flying general
    expect(t.has(sq(3, 9))).toBe(true);
    expect(t.has(sq(5, 9))).toBe(true);
  });
});

describe('horse leg (蹩马腿)', () => {
  const dests = (fen: string) => targets(Position.fromFen(fen), sq(4, 4));
  it('unblocked horse at (4,4) has all 8 moves', () => {
    const t = dests('3k5/9/9/9/9/4N4/9/9/9/4K4 w');
    expect(t.size).toBe(8);
  });
  it('up leg blocked removes (3,6) and (5,6)', () => {
    const t = dests('3k5/9/9/9/4P4/4N4/9/9/9/4K4 w');
    expect(t.has(sq(3, 6))).toBe(false);
    expect(t.has(sq(5, 6))).toBe(false);
    expect(t.size).toBe(6);
  });
  it('down leg blocked removes (3,2) and (5,2)', () => {
    const t = dests('3k5/9/9/9/9/4N4/4P4/9/9/4K4 w');
    expect(t.has(sq(3, 2))).toBe(false);
    expect(t.has(sq(5, 2))).toBe(false);
    expect(t.size).toBe(6);
  });
  it('left leg blocked removes (2,5) and (2,3)', () => {
    const t = dests('3k5/9/9/9/9/3PN4/9/9/9/4K4 w');
    expect(t.has(sq(2, 5))).toBe(false);
    expect(t.has(sq(2, 3))).toBe(false);
    expect(t.size).toBe(6);
  });
  it('right leg blocked removes (6,5) and (6,3)', () => {
    const t = dests('3k5/9/9/9/9/4NP3/9/9/9/4K4 w');
    expect(t.has(sq(6, 5))).toBe(false);
    expect(t.has(sq(6, 3))).toBe(false);
    expect(t.size).toBe(6);
  });
});

describe('elephant (塞象眼 + river confinement)', () => {
  it('blocked eye removes exactly that diagonal', () => {
    // red elephant (4,2), red pawn (3,3) blocks the eye toward (2,4)
    const pos = Position.fromFen('3k5/9/9/9/9/9/3P5/4B4/9/4K4 w');
    const t = targets(pos, sq(4, 2));
    expect(t.has(sq(2, 4))).toBe(false); // 塞象眼
    expect(t.has(sq(6, 4))).toBe(true);
    expect(t.has(sq(2, 0))).toBe(true);
    expect(t.has(sq(6, 0))).toBe(true);
    expect(t.size).toBe(3);
  });
  it('may never cross the river', () => {
    // red elephant on the river bank (2,4): only home-side moves exist
    const pos = Position.fromFen('3k5/9/9/9/9/2B6/9/9/9/4K4 w');
    const t = targets(pos, sq(2, 4));
    expect(t.has(sq(0, 6))).toBe(false);
    expect(t.has(sq(4, 6))).toBe(false);
    expect(t).toEqual(new Set([sq(0, 2), sq(4, 2)]));
  });
  it('black elephant confined to ranks 5..9', () => {
    const pos = Position.fromFen('3k5/9/9/9/2b6/9/9/9/9/4K4 b');
    const t = targets(pos, sq(2, 5));
    expect(t.has(sq(0, 3))).toBe(false);
    expect(t.has(sq(4, 3))).toBe(false);
    expect(t).toEqual(new Set([sq(0, 7), sq(4, 7)]));
  });
});

describe('cannon', () => {
  it('slides with zero screens, captures over exactly one', () => {
    // cannon (4,2); own screen (4,4); black horse (4,7) beyond the screen
    const pos = Position.fromFen('5k3/9/4n4/9/9/4P4/9/4C4/9/3K5 w');
    const t = targets(pos, sq(4, 2));
    expect(t.has(sq(4, 3))).toBe(true); // plain slide up to the screen
    expect(t.has(sq(4, 4))).toBe(false); // cannot capture/land on own screen
    expect(t.has(sq(4, 5))).toBe(false); // cannot slide past a screen
    expect(t.has(sq(4, 6))).toBe(false);
    expect(t.has(sq(4, 7))).toBe(true); // capture over exactly one screen
    // open rank: pure slides
    expect(t.has(sq(0, 2))).toBe(true);
    expect(t.has(sq(8, 2))).toBe(true);
  });
  it('cannot capture over two screens', () => {
    const pos = Position.fromFen('5k3/9/4n4/9/4p4/4P4/9/4C4/9/3K5 w');
    const t = targets(pos, sq(4, 2));
    expect(t.has(sq(4, 5))).toBe(true); // second piece = capturable target
    expect(t.has(sq(4, 7))).toBe(false); // horse now behind TWO screens
  });
  it('cannot capture adjacent piece with no screen', () => {
    const pos = Position.fromFen('5k3/9/9/9/9/9/4p4/4C4/9/3K5 w');
    const t = targets(pos, sq(4, 2));
    expect(t.has(sq(4, 3))).toBe(false); // adjacent enemy, zero screens
  });
});

describe('soldier', () => {
  const FEN = '3k5/9/9/2p6/6P2/6p2/2P6/9/9/4K4';
  it('red soldier before the river: forward only', () => {
    const pos = Position.fromFen(`${FEN} w`);
    expect(targets(pos, sq(2, 3))).toEqual(new Set([sq(2, 4)]));
  });
  it('red soldier after the river: forward + sideways, never backward', () => {
    const pos = Position.fromFen(`${FEN} w`);
    const t = targets(pos, sq(6, 5));
    expect(t).toEqual(new Set([sq(6, 6), sq(5, 5), sq(7, 5)]));
    expect(t.has(sq(6, 4))).toBe(false); // backward forbidden
  });
  it('black soldier before the river: forward only', () => {
    const pos = Position.fromFen(`${FEN} b`);
    expect(targets(pos, sq(2, 6))).toEqual(new Set([sq(2, 5)]));
  });
  it('black soldier after the river: forward + sideways, never backward', () => {
    const pos = Position.fromFen(`${FEN} b`);
    const t = targets(pos, sq(6, 4));
    expect(t).toEqual(new Set([sq(6, 3), sq(5, 4), sq(7, 4)]));
    expect(t.has(sq(6, 5))).toBe(false);
  });
  it('red soldier on the last rank can still step sideways', () => {
    const pos = Position.fromFen('4P4/3k5/9/9/9/9/9/9/9/4K4 w');
    const t = targets(pos, sq(4, 9));
    expect(t).toEqual(new Set([sq(5, 9), sq(3, 9)]));
  });
});

describe('palace confinement', () => {
  it('general and advisor never leave the palace', () => {
    const pos = Position.fromFen('3k5/9/9/9/9/9/9/9/9/3AK4 w');
    expect(targets(pos, sq(3, 0))).toEqual(new Set([sq(4, 1)])); // advisor
    const g = targets(pos, sq(4, 0));
    expect(g.has(sq(2, 0))).toBe(false);
    expect(g).toEqual(new Set([sq(5, 0), sq(4, 1)]));
  });
  it('advisor moves only on palace diagonals', () => {
    const pos = Position.fromFen('3k5/9/9/9/9/9/9/9/4A4/4K4 w');
    expect(targets(pos, sq(4, 1))).toEqual(
      new Set([sq(3, 0), sq(5, 0), sq(3, 2), sq(5, 2)]),
    );
  });
});

describe('check evasion', () => {
  it('only evading moves are legal while in check', () => {
    // black chariot (4,5) checks red general (4,0); red horse (2,2) can block
    const pos = Position.fromFen('3k5/9/9/9/4r4/9/9/2N6/9/4K4 w');
    expect(pos.isCheckSide(RED)).toBe(true);
    const legal = generateLegal(pos).map(moveToObj);
    const set = new Set(legal.map((m) => `${m.from}-${m.to}`));
    expect(set).toEqual(
      new Set([
        // NOT (4,0)->(3,0): that would face the black general on file 3
        `${sq(4, 0)}-${sq(5, 0)}`, // general steps off the file
        `${sq(2, 2)}-${sq(4, 3)}`, // horse blocks
        `${sq(2, 2)}-${sq(4, 1)}`, // horse blocks closer
      ]),
    );
  });
});

describe('adjudication', () => {
  const noHistory: MoveCheckFlag[] = [];

  it('checkmate: side with no moves while in check loses', () => {
    const pos = Position.fromFen('3k5/4R4/9/9/9/9/9/9/9/3RK4 b');
    const r = adjudicate(pos, [pos.hash], noHistory, 0);
    expect(r).toEqual({ winner: RED, reason: 'checkmate' });
  });

  it('stalemate (困毙) is a LOSS for the stalemated side, never a draw', () => {
    // black general (3,9): (4,9) covered by chariot file, (3,8) by soldier;
    // not in check -> stalemate -> black loses.
    const pos = Position.fromFen('3k5/9/3P5/9/9/9/9/9/9/4RK3 b');
    expect(pos.isCheckSide(BLACK)).toBe(false);
    expect(generateLegal(pos).length).toBe(0);
    const r = adjudicate(pos, [pos.hash], noHistory, 0);
    expect(r).toEqual({ winner: RED, reason: 'stalemate' });
  });

  it('perpetual check: the perpetually checking side loses on 3rd repetition', () => {
    // Red chariot alternates (0,9)/(0,8) checking; black general shuffles
    // (4,9)/(4,8) — every red move checks, no black move does.
    const pos = Position.fromFen('4k4/9/9/9/9/9/9/9/9/R2K5 w');
    const hashes: number[] = [pos.hash];
    const flags: MoveCheckFlag[] = [];
    const play = (fx: number, fy: number, tx: number, ty: number): void => {
      const side = pos.sideToMove;
      pos.makeMove(objToMove(pos, { from: sq(fx, fy), to: sq(tx, ty), captured: -1 }));
      flags.push({ side, check: pos.isCheckSide(pos.sideToMove) });
      hashes.push(pos.hash);
    };
    play(0, 0, 0, 9); // R up: check          -> pos A (1st)
    play(4, 9, 4, 8); // general down
    play(0, 9, 0, 8); // R down: check
    play(4, 8, 4, 9); // general up
    play(0, 8, 0, 9); // check                -> pos A (2nd)
    play(4, 9, 4, 8);
    play(0, 9, 0, 8); // check
    play(4, 8, 4, 9);
    play(0, 8, 0, 9); // check                -> pos A (3rd)
    // sanity: every red move gave check, no black move did
    expect(flags.filter((f) => f.side === RED).every((f) => f.check)).toBe(true);
    expect(flags.filter((f) => f.side === BLACK).some((f) => f.check)).toBe(false);
    const r = adjudicate(pos, hashes, flags, flags.length);
    expect(r).toEqual({ winner: BLACK, reason: 'perpetual-check' });
  });

  it('plain repetition without checks is a draw', () => {
    const pos = Position.fromFen('4k3r/9/9/9/9/4P4/9/9/9/R3K4 w');
    const hashes: number[] = [pos.hash];
    const flags: MoveCheckFlag[] = [];
    const play = (fx: number, fy: number, tx: number, ty: number): void => {
      const side = pos.sideToMove;
      pos.makeMove(objToMove(pos, { from: sq(fx, fy), to: sq(tx, ty), captured: -1 }));
      flags.push({ side, check: pos.isCheckSide(pos.sideToMove) });
      hashes.push(pos.hash);
    };
    for (let i = 0; i < 2; i++) {
      play(0, 0, 0, 1);
      play(8, 9, 8, 8);
      play(0, 1, 0, 0);
      play(8, 8, 8, 9);
    }
    expect(flags.some((f) => f.check)).toBe(false);
    const r = adjudicate(pos, hashes, flags, flags.length);
    expect(r).toEqual({ winner: -1, reason: 'repetition' });
  });

  it('120 plies without capture is a draw; 119 is not', () => {
    const pos = Position.fromFen(
      'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w',
    );
    expect(adjudicate(pos, [pos.hash], noHistory, 119)).toBeNull();
    expect(adjudicate(pos, [pos.hash], noHistory, 120)).toEqual({
      winner: -1,
      reason: 'sixty-move',
    });
  });

  it('bare general vs bare general plays on legally and never throws', () => {
    const pos = Position.fromFen('3k5/9/9/9/9/9/9/9/9/4K4 w');
    expect(adjudicate(pos, [pos.hash], noHistory, 0)).toBeNull();
    const legal = generateLegal(pos);
    expect(legal.length).toBeGreaterThan(0);
    // degenerate inputs must not throw either
    expect(() => adjudicate(pos, [], [], 0)).not.toThrow();
    expect(() => adjudicate(pos, [pos.hash, pos.hash, pos.hash], [], 0)).not.toThrow();
  });
});
