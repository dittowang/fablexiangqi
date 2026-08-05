import { describe, expect, it } from 'vitest';
import { buildLabel } from '../src/hud/notation';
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

describe('buildLabel — red (Chinese numerals, files counted from red right)', () => {
  it('cannon sideways: 炮二平五', () => {
    expect(buildLabel(rec(RED, PieceType.Cannon, [7, 2], [4, 2]), start)).toBe('炮二平五');
  });
  it('horse forward gives destination file: 傌二進三', () => {
    expect(buildLabel(rec(RED, PieceType.Horse, [7, 0], [6, 2]), start)).toBe('傌二進三');
  });
  it('chariot forward gives step count: 俥一進一', () => {
    expect(buildLabel(rec(RED, PieceType.Chariot, [8, 0], [8, 1]), start)).toBe('俥一進一');
  });
  it('chariot sideways gives destination file: 俥一平二', () => {
    expect(buildLabel(rec(RED, PieceType.Chariot, [8, 0], [7, 0]), start)).toBe('俥一平二');
  });
  it('soldier forward: 兵七進一', () => {
    expect(buildLabel(rec(RED, PieceType.Soldier, [2, 3], [2, 4]), start)).toBe('兵七進一');
  });
  it('soldier sideways after crossing: 兵五平四', () => {
    const board = [mk(RED, PieceType.Soldier, 4, 6)];
    expect(buildLabel(rec(RED, PieceType.Soldier, [4, 6], [5, 6]), board)).toBe('兵五平四');
  });
  it('advisor diagonal gives destination file: 仕四進五', () => {
    expect(buildLabel(rec(RED, PieceType.Advisor, [5, 0], [4, 1]), start)).toBe('仕四進五');
  });
  it('elephant diagonal: 相三進五', () => {
    expect(buildLabel(rec(RED, PieceType.Elephant, [6, 0], [4, 2]), start)).toBe('相三進五');
  });
  it('general one step forward: 帥五進一', () => {
    expect(buildLabel(rec(RED, PieceType.General, [4, 0], [4, 1]), start)).toBe('帥五進一');
  });
  it('cannon retreat gives step count: 炮八退一', () => {
    const board = [mk(RED, PieceType.Cannon, 1, 3)];
    expect(buildLabel(rec(RED, PieceType.Cannon, [1, 3], [1, 2]), board)).toBe('炮八退一');
  });
});

describe('buildLabel — black (arabic numerals, files counted from black right)', () => {
  it('horse forward: 馬8進7', () => {
    expect(buildLabel(rec(BLACK, PieceType.Horse, [7, 9], [6, 7]), start)).toBe('馬8進7');
  });
  it('chariot sideways: 車9平8', () => {
    expect(buildLabel(rec(BLACK, PieceType.Chariot, [8, 9], [7, 9]), start)).toBe('車9平8');
  });
  it('chariot forward step count: 車8進5', () => {
    const board = [mk(BLACK, PieceType.Chariot, 7, 9)];
    expect(buildLabel(rec(BLACK, PieceType.Chariot, [7, 9], [7, 4]), board)).toBe('車8進5');
  });
  it('soldier forward: 卒7進1', () => {
    expect(buildLabel(rec(BLACK, PieceType.Soldier, [6, 6], [6, 5]), start)).toBe('卒7進1');
  });
  it('soldier sideways: 卒5平6', () => {
    const board = [mk(BLACK, PieceType.Soldier, 4, 3)];
    expect(buildLabel(rec(BLACK, PieceType.Soldier, [4, 3], [5, 3]), board)).toBe('卒5平6');
  });
  it('advisor: 士4進5', () => {
    expect(buildLabel(rec(BLACK, PieceType.Advisor, [3, 9], [4, 8]), start)).toBe('士4進5');
  });
  it('elephant: 象3進5', () => {
    expect(buildLabel(rec(BLACK, PieceType.Elephant, [2, 9], [4, 7]), start)).toBe('象3進5');
  });
  it('general retreat: 將5退1', () => {
    const board = [mk(BLACK, PieceType.General, 4, 8)];
    expect(buildLabel(rec(BLACK, PieceType.General, [4, 8], [4, 9]), board)).toBe('將5退1');
  });
  it('cannon retreat: 砲9退1', () => {
    const board = [mk(BLACK, PieceType.Cannon, 8, 7)];
    expect(buildLabel(rec(BLACK, PieceType.Cannon, [8, 7], [8, 8]), board)).toBe('砲9退1');
  });
  it('horse retreat gives destination file: 馬7退5', () => {
    const board = [mk(BLACK, PieceType.Horse, 6, 7)];
    expect(buildLabel(rec(BLACK, PieceType.Horse, [6, 7], [4, 8]), board)).toBe('馬7退5');
  });
});

describe('buildLabel — tandem 前/後 disambiguation', () => {
  it('red front chariot (nearer black) retreats: 前俥退二', () => {
    const board = [mk(RED, PieceType.Chariot, 7, 5), mk(RED, PieceType.Chariot, 7, 2)];
    expect(buildLabel(rec(RED, PieceType.Chariot, [7, 5], [7, 3]), board)).toBe('前俥退二');
  });
  it('red rear chariot advances: 後俥進二', () => {
    const board = [mk(RED, PieceType.Chariot, 7, 5), mk(RED, PieceType.Chariot, 7, 2)];
    expect(buildLabel(rec(RED, PieceType.Chariot, [7, 2], [7, 4]), board)).toBe('後俥進二');
  });
  it('black front cannon (lower y) moves sideways: 前砲平5', () => {
    const board = [mk(BLACK, PieceType.Cannon, 7, 7), mk(BLACK, PieceType.Cannon, 7, 4)];
    expect(buildLabel(rec(BLACK, PieceType.Cannon, [7, 4], [4, 4]), board)).toBe('前砲平5');
  });
  it('black rear cannon retreats: 後砲退2', () => {
    const board = [mk(BLACK, PieceType.Cannon, 7, 7), mk(BLACK, PieceType.Cannon, 7, 4)];
    expect(buildLabel(rec(BLACK, PieceType.Cannon, [7, 7], [7, 9]), board)).toBe('後砲退2');
  });
  it('tandem red soldiers: 前兵平四', () => {
    const board = [mk(RED, PieceType.Soldier, 4, 6), mk(RED, PieceType.Soldier, 4, 5)];
    expect(buildLabel(rec(RED, PieceType.Soldier, [4, 6], [5, 6]), board)).toBe('前兵平四');
  });
  it('a dead twin on the file does not trigger 前/後', () => {
    const dead = mk(RED, PieceType.Chariot, 7, 2);
    dead.alive = false;
    const board = [mk(RED, PieceType.Chariot, 7, 5), dead];
    expect(buildLabel(rec(RED, PieceType.Chariot, [7, 5], [7, 3]), board)).toBe('俥二退二');
  });
});
