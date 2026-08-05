/**
 * Perft — exhaustive legal-move-count verification of the move generator.
 *
 * Published legal-move perft for the xiangqi start position:
 *   depth 1: 44, depth 2: 1920, depth 3: 79666, depth 4: 3290240
 * (counts of leaf nodes of the fully-legal game tree; flying-general and
 * general-safety filtering included).
 */
import { describe, expect, it } from 'vitest';
import { Position } from '../src/engine/board';
import { generateLegal, generatePseudo, isLegal } from '../src/engine/movegen';
import { START_FEN } from '../src/core/notation';

/** perft via make/unmake on a single Position. */
function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const pseudo: number[] = [];
  generatePseudo(pos, pseudo);
  let nodes = 0;
  const mover = pos.sideToMove;
  const enemy = (1 - mover) as 0 | 1;
  for (const m of pseudo) {
    pos.makeMove(m);
    const legal =
      !pos.generalsFacing() && !pos.isSquareAttacked(pos.generalSq[mover], enemy);
    if (legal) nodes += depth === 1 ? 1 : perft(pos, depth - 1);
    pos.unmakeMove(m);
  }
  return nodes;
}

/** perft via copy-make (clone at every node) — cross-checks make/unmake. */
function perftCopy(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  let nodes = 0;
  for (const m of generateLegal(pos)) {
    const child = pos.clone();
    child.makeMove(m);
    nodes += depth === 1 ? 1 : perftCopy(child, depth - 1);
  }
  return nodes;
}

describe('perft from the start position', () => {
  it('depth 1 = 44', () => {
    expect(perft(Position.fromFen(START_FEN), 1)).toBe(44);
  });
  it('depth 2 = 1920', () => {
    expect(perft(Position.fromFen(START_FEN), 2)).toBe(1920);
  });
  it('depth 3 = 79666', () => {
    expect(perft(Position.fromFen(START_FEN), 3)).toBe(79666);
  });
  it('depth 4 = 3290240', () => {
    expect(perft(Position.fromFen(START_FEN), 4)).toBe(3290240);
  }, 120_000);
});

describe('midgame perft', () => {
  // Midgame position A. Red: K(4,0), A(4,1), B(4,2), R(0,0), C(4,2)? — see
  // FEN below; depth-1 count verified by hand-enumeration in the comment.
  //
  // FEN: 4k4/9/4b4/9/9/9/9/4B4/9/3RK4 w
  //   Red: general (4,0); chariot (3,0); elephant (4,2).
  //   Black: general (4,9); elephant (4,7).
  // Hand enumeration (red to move):
  //   General (4,0): to (3,0)? occupied by own chariot -> no. To (5,0) yes.
  //     To (4,1): would face black general? file 4 holds red elephant (4,2)
  //     and black elephant (4,7) -> not facing; legal. => 2 moves.
  //   Chariot (3,0): left (2,0),(1,0),(0,0) = 3; up file 3: (3,1)..(3,9) = 9;
  //     right blocked by own general. => 12 moves.
  //   Elephant (4,2): to (2,0),(6,0),(2,4),(6,4) — eyes (3,1),(5,1),(3,3),
  //     (5,3) all empty, all inside river => 4 moves.
  //   Total = 2 + 12 + 4 = 18.
  const FEN_A = '4k4/9/4b4/9/9/9/9/4B4/9/3RK4 w';
  it('position A depth 1 = 18 (hand-enumerated)', () => {
    expect(perft(Position.fromFen(FEN_A), 1)).toBe(18);
  });
  it('position A depth 2/3 self-consistent (make/unmake == copy-make)', () => {
    const p = Position.fromFen(FEN_A);
    expect(perft(p, 2)).toBe(perftCopy(Position.fromFen(FEN_A), 2));
    expect(perft(p, 3)).toBe(perftCopy(Position.fromFen(FEN_A), 3));
  });

  // Midgame position B — cannon screens, horse legs, soldiers across river.
  //
  // FEN: 3ak4/4a4/9/4p4/2p6/9/4C4/4N4/9/3K5 w
  //   Red: general (3,0); cannon (4,3); horse (4,2).
  //   Black: general (4,9); advisors (3,9),(4,8); soldiers (4,6),(2,5).
  // Hand enumeration (red to move):
  //   General (3,0): (2,0)? outside palace x<3 -> no. (4,0): file 4 has
  //     cannon(4,3), horse(4,2), soldier(4,6), advisor(4,8) -> not facing;
  //     legal. (3,1): legal. => 2 moves.
  //   Horse (4,2): legs: up (4,3) occupied by own cannon -> blocks (3,4),(5,4).
  //     down (4,1) empty -> (3,0)? occupied own general -> no; (5,0) yes.
  //     left (3,2) empty -> (2,1),(2,3) yes (both empty).
  //     right (5,2) empty -> (6,1),(6,3) yes.
  //     => (5,0),(2,1),(2,3),(6,1),(6,3) = 5 moves.
  //   Cannon (4,3): up: (4,4),(4,5) empty = 2 slides; (4,6) soldier is screen;
  //     beyond: (4,7) empty, (4,8) advisor -> capture over screen? that is a
  //     SECOND piece after screen -> capture (4,8) yes = 1 capture.
  //     down: (4,2) own horse blocks immediately, screen; beyond (4,1),(4,0)
  //     empty -> nothing to capture. left: (3,3),(2,3),(1,3),(0,3) empty = 4.
  //     right: (5,3)..(8,3) empty = 4. => 2 + 1 + 4 + 4 = 11 moves.
  //   Total pseudo = 2 + 5 + 11 = 18. Legality: red general is not in check
  //     from anything (black soldier (4,6) attacks (4,5); (2,5) attacks
  //     (2,4); no black horse/chariot/cannon) — but moving the CANNON off
  //     file 4 doesn't matter, no pins exist; general to (4,0) legal as
  //     shown. All 18 legal.
  const FEN_B = '3ak4/4a4/9/4p4/2p6/9/4C4/4N4/9/3K5 w';
  it('position B depth 1 = 18 (hand-enumerated)', () => {
    expect(perft(Position.fromFen(FEN_B), 1)).toBe(18);
  });
  it('position B depth 2/3 self-consistent (make/unmake == copy-make)', () => {
    const p = Position.fromFen(FEN_B);
    expect(perft(p, 2)).toBe(perftCopy(Position.fromFen(FEN_B), 2));
    expect(perft(p, 3)).toBe(perftCopy(Position.fromFen(FEN_B), 3));
  });
});

describe('hash integrity', () => {
  it('incremental hash equals rebuilt hash after a move burst', () => {
    const pos = Position.fromFen(START_FEN);
    // walk a few plies of the tree, checking the incremental hash at each node
    const walk = (depth: number): void => {
      const moves = generateLegal(pos);
      for (let i = 0; i < moves.length; i += 7) {
        const m = moves[i];
        pos.makeMove(m);
        const incremental = pos.hash;
        pos.rebuildHash();
        expect(pos.hash).toBe(incremental);
        if (depth > 1) walk(depth - 1);
        pos.unmakeMove(m);
      }
    };
    walk(2);
  });

  it('pseudo-legal filter agrees with isLegal helper', () => {
    const pos = Position.fromFen(START_FEN);
    const pseudo: number[] = [];
    generatePseudo(pos, pseudo);
    const viaHelper = pseudo.filter((m) => isLegal(pos, m));
    expect(viaHelper.length).toBe(44);
  });
});
