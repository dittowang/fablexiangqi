/**
 * Review mode — post-game analysis, stepping, ink best-line arrows.
 *
 * Entered via ui:enterReview (only once a result exists, and only after the
 * finale set piece has settled). On entry an analysis pass replays the game
 * in a dedicated engine worker (kind:'analyze', ~260 ms/position),
 * progressively stamping evalAfter / bestLine / MoveQuality into the shared
 * RecordedMove objects (the HUD scroll shows the stamps as they land).
 *
 * Stepping (ui:reviewStep {dir}) moves a cursor 0..N; the board snaps to
 * the position AFTER the cursor ply (units.setPieces — no animation), the
 * played move is marked on the board, the captured-pieces row re-syncs, and
 * the engine best line for the CURRENT position is drawn as 2–3 brush-arc
 * ink arrows (flat tapered ribbons with flick arrowheads, pooled meshes).
 *
 * This module self-wires: main.ts calls setupReview(controller, units,
 * board, hud) once via its single sanctioned dynamic import.
 */
import * as THREE from 'three';
import { animationDirector } from '../anim/AnimationDirector';
import { bus } from '../core/events';
import { clock } from '../core/clock';
import { fxHooks } from '../core/hooks';
import { boardToWorld } from '../core/config';
import { parseFen, START_FEN } from '../core/notation';
import { INK } from '../core/palette';
import {
  PieceType,
  sqX,
  sqY,
  type AnalyzeRequest,
  type Move,
  type Piece,
  type RecordedMove,
  type Side,
  type WorkerResponse,
} from '../core/types';
import { Position, objToMove } from '../engine';
import { makeFlatMaterial } from '../render/GongbiMaterial';
import { getLang } from '../core/i18n';
import { buildLabel } from '../hud/notation';
import { wxfLabel } from '../hud/wxf';
import { annotateMove } from './annotate';
import { CapturedRow, type DeadEntry } from './CapturedRow';
import type { GameController } from './GameController';
import type { UnitManager } from './UnitManager';
import type { BoardObject } from '../scene/board';
import type { Hud } from '../hud/Hud';

/** review entry waits until the finale set piece has fully settled */
const FINALE_SETTLE_S = 6.7;
/** per-position analysis budget, ms */
const ANALYZE_MS = 260;
/** best-line arrows drawn per position */
const ARROW_STEPS = 3;

// ---------------------------------------------------------------------------
// ink brush arrows
// ---------------------------------------------------------------------------

interface ArrowSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

/** Pooled flat brush-arc arrows, slightly above the board plane. */
class InkArrows {
  readonly group = new THREE.Group();
  private slots: ArrowSlot[] = [];

  constructor() {
    this.group.name = 'review-ink-arrows';
    const alphas = [0.96, 0.8, 0.6];
    for (let i = 0; i < ARROW_STEPS; i++) {
      const mat = makeFlatMaterial(INK);
      mat.transparent = true;
      mat.opacity = alphas[i] ?? 0.4;
      mat.depthWrite = false;
      mat.side = THREE.DoubleSide;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.visible = false;
      mesh.userData.silhouette = 'hide';
      mesh.renderOrder = 4 + i;
      this.group.add(mesh);
      this.slots.push({ mesh, mat });
    }
  }

  show(moves: readonly Move[]): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const mv = moves[i];
      if (!mv) {
        slot.mesh.visible = false;
        continue;
      }
      const a = boardToWorld(sqX(mv.from), sqY(mv.from));
      const b = boardToWorld(sqX(mv.to), sqY(mv.to));
      const y = 0.048 + i * 0.007;
      const geo = buildBrushArrow(
        new THREE.Vector3(a.x, y, a.z),
        new THREE.Vector3(b.x, y, b.z),
        i,
      );
      slot.mesh.geometry.dispose();
      slot.mesh.geometry = geo;
      slot.mesh.visible = true;
    }
  }

  hide(): void {
    for (const s of this.slots) s.mesh.visible = false;
  }
}

/**
 * Build one brush-stroke arrow: a quadratic arc ribbon whose width swells
 * like a loaded brush and tapers toward the tip, plus two flick strokes as
 * the arrowhead. Flat on XZ at the given y.
 */
function buildBrushArrow(a: THREE.Vector3, b: THREE.Vector3, step: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const len = Math.max(1e-4, dir.length());
  dir.normalize();
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  // alternate the bow per step so a 3-arrow line reads hand-drawn
  const bow = Math.min(0.42, len * 0.14) * (step % 2 === 0 ? 1 : -1);
  const ctrl = a
    .clone()
    .add(b)
    .multiplyScalar(0.5)
    .add(perp.clone().multiplyScalar(bow));

  // stop the body a little short of the target so the flicks own the tip
  const bodyEnd = Math.max(0.55, 1 - 0.16 / len);
  const S = 22;
  const positions: number[] = [];
  const indices: number[] = [];

  const point = (t: number, out: THREE.Vector3): THREE.Vector3 => {
    const mt = 1 - t;
    out.set(
      mt * mt * a.x + 2 * mt * t * ctrl.x + t * t * b.x,
      a.y,
      mt * mt * a.z + 2 * mt * t * ctrl.z + t * t * b.z,
    );
    return out;
  };
  const tangent = (t: number, out: THREE.Vector3): THREE.Vector3 => {
    const mt = 1 - t;
    out.set(
      2 * mt * (ctrl.x - a.x) + 2 * t * (b.x - ctrl.x),
      0,
      2 * mt * (ctrl.z - a.z) + 2 * t * (b.z - ctrl.z),
    );
    return out.normalize();
  };

  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const smooth = (x: number): number => {
    const c = Math.min(1, Math.max(0, x));
    return c * c * (3 - 2 * c);
  };
  // brush width profile: fine entry, loaded swell, long taper to the tip
  const widthAt = (u: number): number => {
    const swell = 0.06 + 0.135 * smooth(u / 0.3);
    const taper = 1 - 0.8 * smooth((u - 0.45) / 0.55);
    return swell * taper + 0.016;
  };

  const addRibbon = (
    pts: THREE.Vector3[],
    tans: THREE.Vector3[],
    widths: number[],
  ): void => {
    const base = positions.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const side = new THREE.Vector3(-tans[i].z, 0, tans[i].x).multiplyScalar(widths[i] / 2);
      positions.push(pts[i].x - side.x, pts[i].y, pts[i].z - side.z);
      positions.push(pts[i].x + side.x, pts[i].y, pts[i].z + side.z);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const r0 = base + i * 2;
      indices.push(r0, r0 + 1, r0 + 2, r0 + 1, r0 + 3, r0 + 2);
    }
  };

  // body ribbon
  const pts: THREE.Vector3[] = [];
  const tans: THREE.Vector3[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= S; i++) {
    const u = i / S;
    const t = u * bodyEnd;
    pts.push(point(t, new THREE.Vector3()));
    tans.push(tangent(t, new THREE.Vector3()));
    widths.push(widthAt(u));
  }
  addRibbon(pts, tans, widths);

  // arrowhead: two brush flicks sweeping back from the tip
  point(1, p);
  tangent(1, tan);
  const tip = p.clone();
  const back = tan.clone().multiplyScalar(-1);
  for (const s of [-1, 1]) {
    const swing = new THREE.Vector3(-back.z * s, 0, back.x * s);
    const fPts: THREE.Vector3[] = [];
    const fTans: THREE.Vector3[] = [];
    const fWidths: number[] = [];
    const FL = 0.34;
    const N = 7;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      // curved flick: back + outward swing that eases in
      const along = back.clone().multiplyScalar(u * FL);
      const out = swing.clone().multiplyScalar(smooth(u) * FL * 0.62);
      fPts.push(tip.clone().add(along).add(out));
      const d = back
        .clone()
        .multiplyScalar(1)
        .add(swing.clone().multiplyScalar(1.6 * u))
        .normalize();
      fTans.push(d);
      fWidths.push(0.115 * (1 - u * 0.92) + 0.012);
    }
    addRibbon(fPts, fTans, fWidths);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

// ---------------------------------------------------------------------------
// per-ply snapshots
// ---------------------------------------------------------------------------

interface PlySnap {
  /** all 32 pieces (alive flags set) AFTER this many plies */
  pieces: Piece[];
  fen: string;
  /** victims in capture order up to this ply */
  dead: DeadEntry[];
  /** victim of the ply that produced this snapshot (null for ply 0) */
  victim: Piece | null;
}

interface PosAnalysis {
  scoreRed: number;
  pv: Move[];
}

// ---------------------------------------------------------------------------
// controller
// ---------------------------------------------------------------------------

class ReviewController {
  private active = false;
  private cursor = 0;
  private snaps: PlySnap[] = [];
  private initialFen = START_FEN;
  private finaleReadyAt = -1;
  private pendingEnter = false;
  /** the finale-fallen general (alive but death-posed) — flushed on entry */
  private loserGenId = -1;

  private analysis: (PosAnalysis | null)[] = [];
  private analysisFor: readonly RecordedMove[] | null = null;
  private analysisGen = 0;
  private worker: Worker | null = null;
  private reqId = 1;

  private arrows = new InkArrows();
  private updater = (dt: number): void => this.tick(dt);

  constructor(
    private controller: GameController,
    private units: UnitManager,
    private board: BoardObject,
    private hud: Hud,
    private capturedRow: CapturedRow,
  ) {
    this.board.root.add(this.arrows.group);
    bus.on('ui:enterReview', () => this.requestEnter());
    bus.on('ui:reviewStep', ({ dir }) => this.step(dir));
    bus.on('ui:exitReview', () => this.exit());
    bus.on('game:new', () => this.onNewGame());
    bus.on('game:end', () => {
      this.finaleReadyAt = clock.t + FINALE_SETTLE_S;
    });
    bus.on('move:undone', () => this.onUndone());
    // language switch mid-review: re-issue the best-line labels in the
    // new notation (the HUD redraws the strip from what we hand it)
    bus.on('ui:lang', () => {
      if (this.active) this.applyCursor();
    });
    fxHooks.updaters.add(this.updater);
    this.registerDebug();
  }

  // -- lifecycle -----------------------------------------------------------

  private onNewGame(): void {
    this.active = false;
    this.pendingEnter = false;
    this.finaleReadyAt = -1;
    this.analysisGen++; // cancels any in-flight analysis loop
    this.analysisFor = null;
    this.analysis = [];
    this.snaps = [];
    this.arrows.hide();
    this.hud.setAnalysisProgress(0, 0);
    this.hud.setBestLineLabels([]);
    // capture the game's true starting fen once the controller finished its
    // synchronous reset (setPosition emits game:new BEFORE swapping the
    // position in, so read it on a microtask). A resumed game replays its
    // saved moves synchronously too — records non-empty means the game
    // started from the classical opening.
    queueMicrotask(() => {
      this.initialFen =
        this.controller.records_().length === 0 ? this.controller.state().fen : START_FEN;
    });
  }

  private onUndone(): void {
    // takeback resurrected pieces: re-sync the captured row from records
    const records = this.controller.records_();
    const snaps = buildSnaps(this.initialFen, records);
    this.capturedRow.syncDead(snaps[snaps.length - 1].dead);
  }

  private requestEnter(): void {
    if (this.active || this.pendingEnter) return;
    if (!this.controller.resultOf()) return;
    if (clock.t < this.finaleReadyAt) {
      this.pendingEnter = true; // tick() enters once the finale settles
      return;
    }
    this.enter();
  }

  private tick(_dt: number): void {
    if (this.pendingEnter && clock.t >= this.finaleReadyAt) {
      this.pendingEnter = false;
      if (this.controller.resultOf()) this.enter();
    }
  }

  private enter(): void {
    const records = this.controller.records_();
    this.snaps = buildSnaps(this.initialFen, records);
    this.cursor = records.length;
    this.active = true;
    const result = this.controller.resultOf();
    const final = this.snaps[this.snaps.length - 1];
    this.loserGenId =
      result && result.winner !== -1
        ? (final.pieces.find(
            (p) => p.alive && p.type === PieceType.General && p.side !== result.winner,
          )?.id ?? -1)
        : -1;
    // snapped moves never emitted move:made — hand the HUD the full record
    this.hud.setMoves(records);
    bus.emit('review:enter', {});
    // the mate pulse belongs to live play; review owns the board marks
    bus.emit('check:cleared', { side: this.controller.state().sideToMove });
    this.startAnalysis(records);
    this.applyCursor();
  }

  private exit(): void {
    if (!this.active) return;
    this.active = false;
    this.pendingEnter = false;
    const records = this.controller.records_();
    const last = this.snaps[this.snaps.length - 1];
    if (last) {
      this.units.setPieces(last.pieces);
      this.capturedRow.syncDead(last.dead);
      const result = this.controller.resultOf();
      if (result) this.units.endPose(result.winner);
      // the end screen shows the finale aftermath: fallen loser general
      if (this.loserGenId >= 0 && animationDirector.has(String(this.loserGenId))) {
        animationDirector.scrub(String(this.loserGenId), 'death', 0.9999);
      }
      // re-mark the final move like live play left it
      const rec = records[records.length - 1];
      this.board.clearMarks();
      if (rec) this.board.markSquares([rec.move.from, rec.move.to], last.victim ? 'capture' : 'move');
    }
    this.arrows.hide();
    this.hud.setBestLineLabels([]);
    bus.emit('review:exit', {});
  }

  private step(dir: -1 | 1): void {
    if (!this.active) return;
    const next = Math.max(0, Math.min(this.snaps.length - 1, this.cursor + dir));
    if (next === this.cursor) return;
    this.cursor = next;
    this.applyCursor();
  }

  /** Render everything for the current cursor: board, row, marks, arrows. */
  private applyCursor(): void {
    const records = this.controller.records_();
    const snap = this.snaps[this.cursor];
    if (!snap) return;
    this.units.setPieces(snap.pieces);
    // the finale left the losing general's death action clamped at full
    // weight; setPieces alone cannot flush it (same trick as CapturedRow):
    // re-enter death (clears the paused clamp) and crossfade to idle.
    if (this.loserGenId >= 0 && animationDirector.has(String(this.loserGenId))) {
      const id = String(this.loserGenId);
      animationDirector.setState(id, 'death', { restart: true, fade: 0 });
      animationDirector.setState(id, 'idle', { fade: 0.03 });
    }
    this.capturedRow.syncDead(snap.dead);
    this.board.clearMarks();
    const rec = this.cursor > 0 ? records[this.cursor - 1] : null;
    if (rec) {
      this.board.markSquares([rec.move.from, rec.move.to], snap.victim ? 'capture' : 'move');
    }
    // best line for the CURRENT position (after `cursor` plies)
    const pa = this.analysis[this.cursor];
    if (pa && pa.pv.length) {
      this.arrows.show(pa.pv.slice(0, ARROW_STEPS));
      this.hud.setBestLineLabels(labelLine(snap.pieces, pa.pv.slice(0, ARROW_STEPS + 1)));
    } else {
      this.arrows.hide();
      this.hud.setBestLineLabels([]);
    }
    bus.emit('review:step', { ply: this.cursor, record: rec });
  }

  // -- analysis ------------------------------------------------------------

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../engine/worker.ts', import.meta.url), {
        type: 'module',
      });
    }
    return this.worker;
  }

  private analyzeFen(fen: string): Promise<WorkerResponse & { kind: 'done' }> {
    const worker = this.ensureWorker();
    const reqId = this.reqId++;
    const req: AnalyzeRequest = { kind: 'analyze', reqId, fen, history: [], timeMs: ANALYZE_MS };
    return new Promise((resolve) => {
      const onMsg = (ev: MessageEvent<WorkerResponse>): void => {
        const msg = ev.data;
        if (msg.reqId !== reqId || msg.kind !== 'done') return;
        worker.removeEventListener('message', onMsg);
        resolve(msg);
      };
      worker.addEventListener('message', onMsg);
      worker.postMessage(req);
    });
  }

  private startAnalysis(records: readonly RecordedMove[]): void {
    if (this.analysisFor === records) return; // already analyzed / in flight
    this.analysisFor = records;
    this.analysis = new Array<PosAnalysis | null>(records.length + 1).fill(null);
    const gen = ++this.analysisGen;
    void this.runAnalysis(gen, records);
  }

  private async runAnalysis(gen: number, records: readonly RecordedMove[]): Promise<void> {
    const n = records.length;
    this.hud.setAnalysisProgress(0, n);
    for (let j = 0; j <= n; j++) {
      const fen = this.snaps[j]?.fen;
      if (fen === undefined) break;
      const done = await this.analyzeFen(fen);
      if (gen !== this.analysisGen) return; // superseded by a new game
      const stmBlack = fen.trim().endsWith('b');
      const scoreRed = stmBlack ? -done.scoreCp : done.scoreCp;
      this.analysis[j] = { scoreRed, pv: done.pv };
      if (j >= 1) {
        const rec = records[j - 1];
        const before = this.analysis[j - 1];
        rec.evalAfter = scoreRed;
        if (before) {
          rec.bestLine = before.pv;
          rec.quality = annotateMove(rec.side, before.scoreRed, scoreRed);
        }
      }
      this.hud.setAnalysisProgress(Math.min(n, j), n);
      // progressive re-render: refresh the strip/arrows for the current ply
      if (this.active && (j === this.cursor || j === this.cursor + 1)) this.applyCursor();
    }
  }

  // -- capture-harness hooks -----------------------------------------------

  private registerDebug(): void {
    if (typeof window === 'undefined' || !window.__fx) return;
    (window.__fx.debug as Record<string, unknown>)['review'] = {
      enter: () => bus.emit('ui:enterReview', {}),
      step: (dir: -1 | 1) => bus.emit('ui:reviewStep', { dir }),
      exit: () => bus.emit('ui:exitReview', {}),
      status: () => ({
        active: this.active,
        pendingEnter: this.pendingEnter,
        cursor: this.cursor,
        plies: Math.max(0, this.snaps.length - 1),
        analyzed: this.analysis.filter((a) => a !== null).length,
        total: this.analysis.length,
        qualities: this.controller.records_().map((r) => r.quality ?? null),
      }),
    };
  }
}

// ---------------------------------------------------------------------------
// pure helpers
// ---------------------------------------------------------------------------

/** Replay records from the starting fen into per-ply piece/fen snapshots. */
function buildSnaps(initialFen: string, records: readonly RecordedMove[]): PlySnap[] {
  const pos = Position.fromFen(initialFen);
  const pieces = parseFen(initialFen).pieces;
  const dead: DeadEntry[] = [];
  const snaps: PlySnap[] = [
    { pieces: pieces.map((p) => ({ ...p })), fen: pos.toFen(), dead: [], victim: null },
  ];
  for (const rec of records) {
    const fx = sqX(rec.move.from);
    const fy = sqY(rec.move.from);
    const tx = sqX(rec.move.to);
    const ty = sqY(rec.move.to);
    const mover = pieces.find((p) => p.alive && p.x === fx && p.y === fy);
    if (!mover) break; // records diverged from the replay — stop cleanly
    const victim = pieces.find((p) => p.alive && p.x === tx && p.y === ty) ?? null;
    pos.makeMove(objToMove(pos, rec.move));
    mover.x = tx;
    mover.y = ty;
    if (victim) {
      victim.alive = false;
      dead.push({ id: victim.id, side: victim.side });
    }
    snaps.push({
      pieces: pieces.map((p) => ({ ...p })),
      fen: pos.toFen(),
      dead: [...dead],
      victim: victim ? { ...victim } : null,
    });
  }
  return snaps;
}

/** Best-line labels played out from the given pieces — traditional
 *  notation in zh, WXF in en (the review strip renders whatever we hand
 *  it, so the label path must speak the interface language). */
function labelLine(
  piecesIn: readonly Piece[],
  line: readonly Move[],
): { label: string; side: Side }[] {
  const pieces = piecesIn.map((p) => ({ ...p }));
  const out: { label: string; side: Side }[] = [];
  const toLabel = getLang() === 'en' ? wxfLabel : buildLabel;
  for (const mv of line) {
    const fx = sqX(mv.from);
    const fy = sqY(mv.from);
    const mover = pieces.find((p) => p.alive && p.x === fx && p.y === fy);
    if (!mover) break;
    const label = toLabel(
      { move: mv, side: mover.side, type: mover.type, label: '', check: false, evalAfter: NaN },
      pieces.filter((p) => p.alive),
    );
    out.push({ label, side: mover.side });
    const victim = pieces.find((p) => p.alive && p.x === sqX(mv.to) && p.y === sqY(mv.to));
    if (victim) victim.alive = false;
    mover.x = sqX(mv.to);
    mover.y = sqY(mv.to);
  }
  return out;
}

// ---------------------------------------------------------------------------
// entry point (called from main.ts via its sanctioned dynamic import)
// ---------------------------------------------------------------------------

let instance: ReviewController | null = null;

export function setupReview(
  controller: GameController,
  units: UnitManager,
  board: BoardObject,
  hud: Hud,
): void {
  if (instance) return;
  const capturedRow = new CapturedRow(units);
  instance = new ReviewController(controller, units, board, hud, capturedRow);
}
