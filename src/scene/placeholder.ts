/**
 * Placeholder scene v0 — a plain board plane and lathe-profile stand-in
 * pieces so the pipeline, camera, and capture harness run before the real
 * subsystems land. The board/scene owner replaces the board; the character
 * owner replaces the pieces. Height/width per piece type already follow
 * the scale table so silhouette contracts are testable immediately.
 *
 * Every mesh is tagged for silhouette mode via userData.silhouette:
 *   'unit' → flat black   'ground' → paper white   'hide' → invisible
 */
import * as THREE from 'three';
import { BOARD, UNIT_SCALE, boardToWorld, MOVE_SPEED, type UnitSizeKey } from '../core/config';
import { fxHooks } from '../core/hooks';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import { parseFen } from '../core/notation';
import { Piece, PieceType, RED, sqX, sqY, type MatchPhase } from '../core/types';
import { Backdrop } from './backdrop';
import { BoardObject } from './board';
import { LightRig } from './environment';

const TYPE_NAME: Record<PieceType, UnitSizeKey> = {
  [PieceType.General]: 'general',
  [PieceType.Advisor]: 'advisor',
  [PieceType.Elephant]: 'elephant',
  [PieceType.Horse]: 'horse',
  [PieceType.Chariot]: 'chariot',
  [PieceType.Cannon]: 'cannon',
  [PieceType.Soldier]: 'soldier',
};

export class PlaceholderScene {
  readonly root = new THREE.Group();
  readonly pieces = new Map<number, { piece: Piece; obj: THREE.Object3D }>();
  /** the real board object (altar table, incised grid, river, marks) */
  readonly board: BoardObject;
  /** painted world beyond the table */
  readonly backdrop: Backdrop;
  /** match-phase light rig */
  readonly lights: LightRig;
  private moving: {
    obj: THREE.Object3D;
    from: THREE.Vector3;
    to: THREE.Vector3;
    t: number;
    dur: number;
    resolve: () => void;
  }[] = [];

  constructor() {
    this.board = new BoardObject();
    this.backdrop = new Backdrop();
    this.lights = new LightRig({ backdrop: this.backdrop, board: this.board });
    this.root.add(this.board.root, this.backdrop.root);
    fxHooks.updaters.add((dt) => {
      this.board.update(dt);
      this.backdrop.update(dt);
      this.lights.update(dt);
    });
    // expose scene debug hooks for the capture harness once __fx exists
    queueMicrotask(() => {
      const w = window as Window & { __fx?: { debug: Record<string, unknown> } };
      if (!w.__fx) return;
      w.__fx.debug.scene = {
        setPhase: (phase: MatchPhase, instant?: boolean) => this.lights.setPhase(phase, instant),
        markSquares: (squares: number[], style?: 'move' | 'capture') =>
          this.board.markSquares(squares, style ?? 'move'),
        clearMarks: () => this.board.clearMarks(),
        pulse: (square: number, on: boolean) => this.board.pulseSquare(square, on),
      };
    });
  }

  setPosition(fen: string): void {
    for (const { obj } of this.pieces.values()) this.root.remove(obj);
    this.pieces.clear();
    this.moving = [];
    const { pieces } = parseFen(fen);
    for (const p of pieces) {
      const obj = this.buildPiece(p);
      const w = boardToWorld(p.x, p.y);
      obj.position.set(w.x, 0, w.z);
      this.root.add(obj);
      this.pieces.set(p.id, { piece: p, obj });
    }
  }

  private buildPiece(p: Piece): THREE.Object3D {
    const name = TYPE_NAME[p.type];
    const h = UNIT_SCALE[name];
    const grp = new THREE.Group();
    const baseMat = makeGongbiMaterial(p.side === RED ? 'lacquerRed' : 'lacquerBlack');
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(BOARD.baseRadius, BOARD.baseRadius * 1.12, BOARD.baseHeight, 8),
      baseMat,
    );
    base.position.y = BOARD.baseHeight / 2;
    base.userData.silhouette = 'unit';
    grp.add(base);
    // stand-in body: lathe profile scaled by type (differentiable silhouettes even now)
    const pts: THREE.Vector2[] = [];
    const r0 = 0.16 + h * 0.06;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const r = r0 * (1 - t * 0.75) * (1 + 0.25 * Math.sin(t * Math.PI * 2));
      pts.push(new THREE.Vector2(Math.max(0.02, r), BOARD.baseHeight + t * h));
    }
    const body = new THREE.Mesh(
      new THREE.LatheGeometry(pts, 10),
      makeGongbiMaterial(p.side === RED ? 'clothRed' : 'clothBlue'),
    );
    body.userData.silhouette = 'unit';
    grp.add(body);
    grp.userData.pieceId = p.id;
    return grp;
  }

  /** animate (or snap) a piece to a square; capturing removes victim on arrival */
  move(pieceId: number, x: number, y: number, animate: boolean): Promise<void> {
    const entry = this.pieces.get(pieceId);
    if (!entry) return Promise.resolve();
    // capture: find victim at destination
    let victimId = -1;
    for (const [id, e] of this.pieces) {
      if (id !== pieceId && e.piece.alive && e.piece.x === x && e.piece.y === y) victimId = id;
    }
    const w = boardToWorld(x, y);
    const to = new THREE.Vector3(w.x, 0, w.z);
    entry.piece.x = x;
    entry.piece.y = y;
    const finish = () => {
      if (victimId >= 0) {
        const v = this.pieces.get(victimId)!;
        v.piece.alive = false;
        this.root.remove(v.obj);
        this.pieces.delete(victimId);
      }
    };
    if (!animate) {
      entry.obj.position.copy(to);
      finish();
      return Promise.resolve();
    }
    const from = entry.obj.position.clone();
    const speed = MOVE_SPEED[TYPE_NAME[entry.piece.type]];
    const dur = Math.max(0.25, from.distanceTo(to) / speed);
    return new Promise((resolve) => {
      this.moving.push({
        obj: entry.obj,
        from,
        to,
        t: 0,
        dur,
        resolve: () => {
          finish();
          resolve();
        },
      });
    });
  }

  update(dt: number): void {
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const m = this.moving[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      const e = k * k * (3 - 2 * k);
      m.obj.position.lerpVectors(m.from, m.to, e);
      m.obj.position.y = Math.sin(e * Math.PI) * 0.05; // placeholder hop
      if (k >= 1) {
        m.obj.position.copy(m.to);
        this.moving.splice(i, 1);
        m.resolve();
      }
    }
  }

  pieceAt(x: number, y: number): Piece | null {
    for (const { piece } of this.pieces.values()) {
      if (piece.alive && piece.x === x && piece.y === y) return piece;
    }
    return null;
  }

  pieceAtSquare(s: number): Piece | null {
    return this.pieceAt(sqX(s), sqY(s));
  }
}
