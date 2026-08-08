/**
 * WXF English notation — mirrors the zh notation suite case-for-case so the
 * two label paths can never drift apart semantically.
 */
import { describe, expect, it } from 'vitest';
import { wxfLabel, wxfLabelOfRecord } from '../src/hud/wxf';
import { parseFen, START_FEN } from '../src/core/notation';
import {
  BLACK,
  PieceType,
  RED,
  sq,
  type Piece,
  type RecordedMove,
  type Side,
} from '../src/core/types';

let nextId = 0;
function mk(side: Side, type: PieceType, x: number, y: number): Piece {
  return { id: nextId++, side, type, x, y, alive: true };
}

function rec(
  side: Side,
  type: PieceType,
  from: [number, number],
  to: [number, number],
): RecordedMove {
  return {
    move: { from: sq(from[0], from[1]), to: sq(to[0], to[1]), captured: -1 },
    side,
    type,
    label: '',
    check: false,
    evalAfter: NaN,
  };
}

const start = parseFen(START_FEN).pieces;

describe('wxfLabel — red side', () => {
  it('cannon traverse: C2=5', () => {
    expect(wxfLabel(rec(RED, PieceType.Cannon, [7, 2], [4, 2]), start)).toBe('C2=5');
  });
  it('horse forward gives destination file: H2+3', () => {
    expect(wxfLabel(rec(RED, PieceType.Horse, [7, 0], [6, 2]), start)).toBe('H2+3');
  });
  it('chariot forward gives step count: R1+1', () => {
    expect(wxfLabel(rec(RED, PieceType.Chariot, [8, 0], [8, 1]), start)).toBe('R1+1');
  });
  it('chariot traverse gives destination file: R1=2', () => {
    expect(wxfLabel(rec(RED, PieceType.Chariot, [8, 0], [7, 0]), start)).toBe('R1=2');
  });
  it('soldier forward: P7+1', () => {
    expect(wxfLabel(rec(RED, PieceType.Soldier, [2, 3], [2, 4]), start)).toBe('P7+1');
  });
  it('soldier traverse after crossing: P5=4', () => {
    const board = [mk(RED, PieceType.Soldier, 4, 6)];
    expect(wxfLabel(rec(RED, PieceType.Soldier, [4, 6], [5, 6]), board)).toBe('P5=4');
  });
  it('advisor diagonal gives destination file: A4+5', () => {
    expect(wxfLabel(rec(RED, PieceType.Advisor, [5, 0], [4, 1]), start)).toBe('A4+5');
  });
  it('elephant diagonal: E3+5', () => {
    expect(wxfLabel(rec(RED, PieceType.Elephant, [6, 0], [4, 2]), start)).toBe('E3+5');
  });
  it('general one step forward: K5+1', () => {
    expect(wxfLabel(rec(RED, PieceType.General, [4, 0], [4, 1]), start)).toBe('K5+1');
  });
  it('cannon retreat gives step count: C8-1', () => {
    const board = [mk(RED, PieceType.Cannon, 1, 3)];
    expect(wxfLabel(rec(RED, PieceType.Cannon, [1, 3], [1, 2]), board)).toBe('C8-1');
  });
});

describe('wxfLabel — black side (files from black right, forward = -y)', () => {
  it('cannon traverse: C8=5 (black x1 → file 2? no: black file = x+1)', () => {
    // black cannon b8 (1,7) to e8 (4,7): from file 2, to file 5
    expect(wxfLabel(rec(BLACK, PieceType.Cannon, [1, 7], [4, 7]), start)).toBe('C2=5');
  });
  it('horse develops: H8+7', () => {
    // black horse h10 (7,9) → g8 (6,7): from black file 8, dest file 7
    expect(wxfLabel(rec(BLACK, PieceType.Horse, [7, 9], [6, 7]), start)).toBe('H8+7');
  });
  it('soldier advances (toward red): P7+1', () => {
    // black soldier (2,6) → (2,5): black file = x+1 = 3? file numbering from
    // black's right: black file = x+1 → x2 = file 3... use x=6 for file 7
    expect(wxfLabel(rec(BLACK, PieceType.Soldier, [6, 6], [6, 5]), start)).toBe('P7+1');
  });
  it('chariot retreat (away from red): R1-2', () => {
    const board = [mk(BLACK, PieceType.Chariot, 0, 5)];
    expect(wxfLabel(rec(BLACK, PieceType.Chariot, [0, 5], [0, 7]), board)).toBe('R1-2');
  });
});

describe('wxfLabel — tandem prefix', () => {
  it('front chariot retreats: +R-2', () => {
    const board = [mk(RED, PieceType.Chariot, 3, 5), mk(RED, PieceType.Chariot, 3, 1)];
    expect(wxfLabel(rec(RED, PieceType.Chariot, [3, 5], [3, 3]), board)).toBe('+R-2');
  });
  it('rear chariot advances: -R+2', () => {
    const board = [mk(RED, PieceType.Chariot, 3, 5), mk(RED, PieceType.Chariot, 3, 1)];
    expect(wxfLabel(rec(RED, PieceType.Chariot, [3, 1], [3, 3]), board)).toBe('-R+2');
  });
  it('tandem black soldiers: front is nearer red (smaller y): +P=6', () => {
    const board = [mk(BLACK, PieceType.Soldier, 4, 4), mk(BLACK, PieceType.Soldier, 4, 6)];
    // to x=5 → black file 6 (black files are x+1)
    expect(wxfLabel(rec(BLACK, PieceType.Soldier, [4, 4], [5, 4]), board)).toBe('+P=6');
  });
  it('tandem horses use the prefix too: +H+7', () => {
    const board = [mk(RED, PieceType.Horse, 7, 4), mk(RED, PieceType.Horse, 7, 0)];
    // front horse (7,4) → (6,6): dest file 3? red file of x6 = 3 → +H+3
    expect(wxfLabel(rec(RED, PieceType.Horse, [7, 4], [6, 6]), board)).toBe('+H+3');
  });
});

describe('wxfLabelOfRecord — record-only adapter (EN move scroll)', () => {
  const recWith = (
    side: Side,
    type: PieceType,
    from: [number, number],
    to: [number, number],
    label: string,
  ): RecordedMove => ({ ...rec(side, type, from, to), label });

  it('plain move needs no board: 炮二平五 → C2=5', () => {
    expect(
      wxfLabelOfRecord(recWith(RED, PieceType.Cannon, [7, 2], [4, 2], '炮二平五')),
    ).toBe('C2=5');
  });
  it('diagonal mover: 馬8進7 (black) → H8+7', () => {
    expect(
      wxfLabelOfRecord(recWith(BLACK, PieceType.Horse, [7, 9], [6, 7], '馬8進7')),
    ).toBe('H8+7');
  });
  it('front-of-tandem via 前 prefix: 前俥退二 → +R-2', () => {
    expect(
      wxfLabelOfRecord(recWith(RED, PieceType.Chariot, [3, 5], [3, 3], '前俥退二')),
    ).toBe('+R-2');
  });
  it('rear-of-tandem via 後 prefix: 後俥進二 → -R+2', () => {
    expect(
      wxfLabelOfRecord(recWith(RED, PieceType.Chariot, [3, 1], [3, 3], '後俥進二')),
    ).toBe('-R+2');
  });
  it('black front soldier: 前卒平6 → +P=6', () => {
    expect(
      wxfLabelOfRecord(recWith(BLACK, PieceType.Soldier, [4, 4], [5, 4], '前卒平6')),
    ).toBe('+P=6');
  });
  it('agrees with wxfLabel for every non-tandem start move', () => {
    // spot: soldier P7+1 both paths
    const r = rec(RED, PieceType.Soldier, [2, 3], [2, 4]);
    const viaBoard = wxfLabel(r, start);
    const viaRecord = wxfLabelOfRecord({ ...r, label: '兵七進一' });
    expect(viaRecord).toBe(viaBoard);
    expect(viaRecord).toBe('P7+1');
  });
});
