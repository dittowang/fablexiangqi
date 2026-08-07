/**
 * UnitManager — binds logical pieces (stable ids 0..31) to built 3D units,
 * drives their movement, animation states, and (via anim/choreography) the
 * wave-2 three-beat capture battles.
 *
 * Non-capture moves keep the walk/gait/roll language and additionally emit
 * the audio contract events: unit:footfall at footfall cadence (foot/hoof/
 * heavy/wheel), unit:moveLoop on/off for horse (hoof) and chariot (rumble).
 * Captures are delegated wholesale to the Choreographer: approach+windup →
 * contact (hold/flash/OTS cut) → knockback/collapse/pigment burst, then the
 * attacker advances onto the square. animateMove still resolves only after
 * the FULL sequence (GameController's move:animEnd contract).
 *
 * Also registered here: fxHooks.scrubCapture (deterministic beat scrubbing
 * for the capture harness) and the CameraDirector (bus-event camera cuts).
 */
import * as THREE from 'three';
import { animationDirector } from '../anim/AnimationDirector';
import { rigFromObject } from '../anim/clips';
import { Choreographer, CHOREO_TUNE, type ChoreoUnit } from '../anim/choreography';
import { FootPlantController, type FootChain } from '../anim/ik';
import {
  DEFAULT_WALK,
  humanoidClipSet,
  makeBreathLayer,
  type AttackStyle,
  type HumanoidMeasure,
  type WalkParams,
} from '../anim/humanoidClips';
import {
  ELEPHANT_WALK,
  HORSE_CANTER,
  HORSE_WALK,
  WheelBinding,
  elephantAttackClip,
  elephantDeathClip,
  elephantWalkClip,
  horseAttackClip,
  horseCanterClip,
  horseDeathClip,
  horseWalkClip,
  quadIdleClip,
  trebuchetFireUnitClip,
  trebuchetIdleUnitClip,
  type QuadMeasure,
} from '../anim/quadrupedClips';
import { PigmentBurstSystem } from '../anim/particles';
import { buildUnit, type BuiltUnit } from '../characters/units';
import { attachOutlines } from '../render/outlines';
import { BOARD, MOVE_SPEED, boardToWorld } from '../core/config';
import { clock } from '../core/clock';
import { bus } from '../core/events';
import { fxHooks } from '../core/hooks';
import { visualRng } from '../core/rng';
import { CHARIOT } from '../characters/parts/machines';
import {
  PieceType,
  RED,
  sqX,
  sqY,
  unitKind,
  type Piece,
  type Side,
  type UnitKind,
} from '../core/types';
import { CameraDirector } from './CameraDirector';

const HUMANOID_TYPES = new Set([PieceType.Soldier, PieceType.Advisor, PieceType.General]);
const QUAD_TYPES = new Set([PieceType.Horse, PieceType.Elephant]);

/** humanoid gait params — MOVE_SPEED entries are strideHz × strideLen of
 *  these, so translation and cadence agree exactly (zero overreach/skate) */
export const WALK_PARAMS: Partial<Record<PieceType, WalkParams>> = {
  [PieceType.Soldier]: { strideHz: 2.3, strideLen: 0.3, bounce: 1 },
  [PieceType.Advisor]: { strideHz: 1.9, strideLen: 0.26, bounce: 0.7 },
  [PieceType.General]: { strideHz: 1.7, strideLen: 0.27, bounce: 0.8 },
};

/** natural walk speed of a humanoid type (world units / s) */
export function gaitSpeed(type: PieceType): number {
  const p = WALK_PARAMS[type] ?? DEFAULT_WALK;
  return p.strideHz * p.strideLen;
}

/** per-unit attack vocabulary: soldier thrust / advisor parry / general cut */
const ATTACK_STYLE: Partial<Record<PieceType, AttackStyle>> = {
  [PieceType.Soldier]: 'thrust',
  [PieceType.Advisor]: 'parry',
  [PieceType.General]: 'cut',
};

/** army rest facing: units are authored facing +Z */
function restYaw(side: Side): number {
  return side === RED ? Math.PI : 0;
}

function angleLerp(a: number, b: number, k: number): number {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

interface ManagedUnit extends ChoreoUnit {
  built: BuiltUnit;
  wheels: WheelBinding[];
  /** design this unit was BUILT as — harness fens can remap ids to new types */
  kind: UnitKind;
}

type FootKind = 'foot' | 'hoof' | 'heavy' | 'wheel';

interface Mover {
  u: ManagedUnit;
  from: THREE.Vector3;
  to: THREE.Vector3;
  dist: number;
  t: number;
  dur: number;
  prevTravel: number;
  resolve: () => void;
  /** footfall cadence (time-based kinds) */
  footKind: FootKind | null;
  stepS: number;
  stepAcc: number;
  /** wheel ticks fire on travel distance instead */
  wheelNextDist: number;
  loopKind: 'hoof' | 'rumble' | null;
}

export class UnitManager {
  readonly root = new THREE.Group();
  readonly particles = new PigmentBurstSystem();
  readonly choreo: Choreographer;
  private cameraDirector: CameraDirector;
  private units = new Map<number, ManagedUnit>();
  private movers: Mover[] = [];
  /** hover/selection lift targets: id → lift amount */
  private lifted = new Map<number, number>();
  private liftCur = new Map<number, number>();
  /** scrubCapture freezes the unit world so the harness can settle camera */
  private frozen = false;
  private scrubBaseline: Piece[] | null = null;

  constructor() {
    this.root.name = 'units';
    this.root.add(this.particles.group);
    this.choreo = new Choreographer(this.root, this.particles);
    this.cameraDirector = new CameraDirector();
    fxHooks.scrubCapture = (from, to, beat, t01) => this.scrubCapture(from, to, beat, t01);
    let animEnds = 0;
    bus.on('move:animEnd', () => animEnds++);
    // debug probes for the capture harness
    if (typeof window !== 'undefined') {
      queueMicrotask(() => {
        const w = window as Window & { __fx?: { debug: Record<string, unknown> } };
        if (!w.__fx) return;
        w.__fx.debug.choreo = {
          state: () => this.choreo.debugState(),
          frozen: () => this.frozen,
          unfreeze: () => {
            this.frozen = false;
          },
          dump: () => this.debugDump(),
          bones: (id: number, names: string[]) => this.debugBones(id, names),
          anim: (id: number) => animationDirector.debugActions(String(id)),
          chips: () => this.particles.probeChips(),
          animEnds: () => animEnds,
        };
      });
    }
    void this.cameraDirector;
  }

  /** Mount (or re-place) units for the given piece set; snap, no animation. */
  setPieces(pieces: readonly Piece[]): void {
    this.choreo.cancelAll();
    this.frozen = false;
    this.scrubBaseline = null;
    for (const m of this.movers) {
      if (m.loopKind) bus.emit('unit:moveLoop', { pieceId: m.u.piece.id, kind: m.loopKind, on: false });
    }
    this.movers = [];
    const seen = new Set<number>();
    for (const p of pieces) {
      seen.add(p.id);
      let u = this.units.get(p.id);
      // harness position injection can bind the same id to a different
      // design (ids are per-fen); a stale build must be torn down
      if (u && u.kind !== unitKind(p.side, p.type)) {
        this.disposeManaged(p.id, u);
        u = undefined;
      }
      if (!u) {
        u = this.buildManaged(p);
        this.units.set(p.id, u);
      }
      u.piece = { ...p };
      const w = boardToWorld(p.x, p.y);
      u.built.root.position.set(w.x, 0, w.z);
      u.yaw = u.yawTarget = restYaw(p.side);
      u.built.root.rotation.set(0, u.yaw, 0);
      u.built.root.visible = p.alive;
      u.built.root.scale.setScalar(1);
      // machine-collapse residue (chariot wheel tip) snaps back
      if (u.built.mount?.wheelL) u.built.mount.wheelL.rotation.z = 0;
      if (u.animKind !== 'none' && animationDirector.has(String(p.id))) {
        animationDirector.reset(String(p.id));
      }
    }
    // hide any unit not in this position and stamp it dead — stale
    // alive-flags on hidden units must never leak into scrub baselines
    for (const [id, u] of this.units)
      if (!seen.has(id)) {
        u.built.root.visible = false;
        u.piece.alive = false;
      }
  }

  /** harness probe: root/bone world positions of every visible unit */
  private debugDump(): Record<string, unknown>[] {
    const out: Record<string, unknown>[] = [];
    const v = new THREE.Vector3();
    for (const [id, u] of this.units) {
      if (!u.built.root.visible) continue;
      const row: Record<string, unknown> = {
        id,
        kind: u.kind,
        alive: u.piece.alive,
        root: u.built.root.position.toArray().map((n) => +n.toFixed(3)),
      };
      u.built.root.updateMatrixWorld(true);
      const key = u.built.mount?.qRoot ?? u.built.mount?.tBase ?? u.built.mount?.mRoot ?? u.built.bones?.root;
      if (key) {
        key.getWorldPosition(v);
        row.keyBone = v.toArray().map((n) => +n.toFixed(3));
      }
      out.push(row);
    }
    return out;
  }

  /** harness probe: world positions of named bones on one unit */
  private debugBones(id: number, names: string[]): Record<string, number[]> {
    const u = this.units.get(id);
    const out: Record<string, number[]> = {};
    if (!u) return out;
    u.built.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    u.built.root.traverse((o) => {
      if ((o as THREE.Bone).isBone && names.includes(o.name)) {
        o.getWorldPosition(v);
        out[o.name] = v.toArray().map((n) => +n.toFixed(3));
      }
    });
    return out;
  }

  private disposeManaged(id: number, u: ManagedUnit): void {
    animationDirector.unregisterUnit(String(id));
    this.root.remove(u.built.root);
    u.built.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    this.units.delete(id);
    this.liftCur.delete(id);
    this.lifted.delete(id);
  }

  private buildManaged(p: Piece): ManagedUnit {
    const built = buildUnit(unitKind(p.side, p.type));
    this.root.add(built.root);
    attachOutlines(built.root);

    const idStr = String(p.id);
    let animKind: ManagedUnit['animKind'] = 'none';
    const wheels: WheelBinding[] = [];

    if (HUMANOID_TYPES.has(p.type)) {
      animKind = 'humanoid';
      const B = built.bones;
      const rootY = (B.root.userData.rest as THREE.Vector3).y;
      const headY = (B.head.userData.rest as THREE.Vector3).y;
      const pelvisY = (B.pelvis.userData.rest as THREE.Vector3).y;
      const m: HumanoidMeasure = {
        height: (headY - rootY) * 1.17,
        legLen: pelvisY - rootY,
      };
      const clipRig = rigFromObject(built.root);
      const clips = humanoidClipSet(
        m,
        clipRig,
        WALK_PARAMS[p.type] ?? DEFAULT_WALK,
        ATTACK_STYLE[p.type] ?? 'thrust',
      );
      const feet: FootChain[] = [
        { a: B.thighL, b: B.shinL, foot: B.footL, poleLocal: new THREE.Vector3(0, 0, 1) },
        { a: B.thighR, b: B.shinR, foot: B.footR, poleLocal: new THREE.Vector3(0, 0, 1) },
      ];
      animationDirector.registerUnit(idStr, {
        root: built.root,
        clips,
        kind: 'humanoid',
        additive: [makeBreathLayer(m, clipRig)],
        footPlant: new FootPlantController(built.root, feet),
      });
    } else if (QUAD_TYPES.has(p.type) && built.mount) {
      const M = built.mount;
      const qRootY = (M.qRoot.userData.rest as THREE.Vector3).y;
      // GAIT measure: true withers height / functional (hip→ground) leg
      // length, measured above the plinth top (bone rests are in unit space
      // with the rig origin at BOARD.baseHeight). The old qRoot-relative
      // measure gave a NEGATIVE legLen, which fed asin() NaNs into every
      // walk/canter leg track — legs rendered as garbage and the skinned
      // body detached from its base during locomotion (crit blocker).
      const gaitM: QuadMeasure = {
        shoulderH: (M.qChest.userData.rest as THREE.Vector3).y - BOARD.baseHeight,
        legLen: (M.legFL1.userData.rest as THREE.Vector3).y - BOARD.baseHeight,
      };
      // combat clips (attack/death) keep the measure their drop amplitudes
      // were tuned and approved against — do not re-scale passed collapses
      const combatM: QuadMeasure = {
        shoulderH: (M.qChest.userData.rest as THREE.Vector3).y - qRootY,
        legLen: (M.legFL1.userData.rest as THREE.Vector3).y - qRootY,
      };
      const clipRig = rigFromObject(built.root);
      if (p.type === PieceType.Horse) {
        animKind = 'horse';
        animationDirector.registerUnit(idStr, {
          root: built.root,
          clips: {
            idle: quadIdleClip('horse', gaitM, clipRig),
            walk: horseWalkClip(gaitM, clipRig, HORSE_WALK),
            canter: horseCanterClip(gaitM, clipRig, HORSE_CANTER),
            attack: horseAttackClip(combatM, clipRig, 'r_'),
            death: horseDeathClip(combatM, clipRig, 'r_'),
          },
          kind: 'horse',
        });
      } else {
        animKind = 'elephant';
        animationDirector.registerUnit(idStr, {
          root: built.root,
          clips: {
            idle: quadIdleClip('elephant', gaitM, clipRig),
            walk: elephantWalkClip(gaitM, clipRig, ELEPHANT_WALK),
            attack: elephantAttackClip(combatM, clipRig, 'm_'),
            death: elephantDeathClip(combatM, clipRig, 'm_'),
          },
          kind: 'elephant',
        });
      }
    } else if (p.type === PieceType.Chariot && built.mount) {
      wheels.push(
        new WheelBinding(built.mount.wheelL, CHARIOT.wheelR, 1),
        new WheelBinding(built.mount.wheelR, CHARIOT.wheelR, 1),
      );
    } else if (p.type === PieceType.Cannon && built.mount) {
      // the trebuchet: wave-1 fire cycle retargeted onto tArm/tSling + the
      // c_-prefixed crew hauling the pull ropes; idle = cocked rest creak
      animKind = 'trebuchet';
      const clipRig = rigFromObject(built.root);
      animationDirector.registerUnit(idStr, {
        root: built.root,
        clips: {
          idle: trebuchetIdleUnitClip(clipRig),
          attack: trebuchetFireUnitClip(clipRig, 'c_'),
        },
        kind: 'trebuchet',
      });
    }

    return {
      piece: { ...p },
      built,
      yaw: restYaw(p.side),
      yawTarget: restYaw(p.side),
      wheels,
      animKind,
      kind: unitKind(p.side, p.type),
    };
  }

  unit(id: number): ManagedUnit | undefined {
    return this.units.get(id);
  }

  worldOf(x: number, y: number): THREE.Vector3 {
    const w = boardToWorld(x, y);
    return new THREE.Vector3(w.x, 0, w.z);
  }

  private aliveAt(x: number, y: number): ManagedUnit | null {
    for (const u of this.units.values()) if (u.piece.alive && u.piece.x === x && u.piece.y === y) return u;
    return null;
  }

  /**
   * Animate a move. Captures run the full three-beat choreography; the
   * promise resolves only after the whole sequence (move:animEnd contract).
   * The caller updates logical piece coords itself.
   */
  animateMove(pieceId: number, toX: number, toY: number, victimId: number | null): Promise<void> {
    const u = this.units.get(pieceId);
    if (!u) return Promise.resolve();
    const victim = victimId !== null ? (this.units.get(victimId) ?? null) : null;

    if (victim) {
      // capture — the marquee: full three-beat battle (u.piece coords are
      // updated by the sequence when the attacker lands on the square)
      return this.choreo.startCapture(u, victim, toX, toY);
    }

    const from = u.built.root.position.clone();
    const to = this.worldOf(toX, toY);
    const dist = from.distanceTo(to);
    u.piece.x = toX;
    u.piece.y = toY;
    if (dist < 1e-4) return Promise.resolve();

    const typeKey = (['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'] as const)[
      u.piece.type
    ];
    const speed = MOVE_SPEED[typeKey];
    const dur = Math.max(0.34, dist / speed);

    // face travel direction
    const dir = to.clone().sub(from);
    u.yawTarget = Math.atan2(dir.x, dir.z);

    // gait state
    const id = String(pieceId);
    const canter = u.animKind === 'horse' && dist > 2.1;
    if (u.animKind === 'humanoid') animationDirector.setState(id, 'walk', { fade: 0.14 });
    else if (u.animKind === 'horse')
      animationDirector.setState(id, canter ? 'canter' : 'walk', { fade: 0.16 });
    else if (u.animKind === 'elephant') animationDirector.setState(id, 'walk', { fade: 0.2 });

    // audio contract: footfall cadence + movement loops
    let footKind: FootKind | null = null;
    let stepS = 0.5;
    if (u.animKind === 'humanoid') {
      footKind = 'foot';
      stepS = 1 / (WALK_PARAMS[u.piece.type]?.strideHz ?? DEFAULT_WALK.strideHz);
    } else if (u.animKind === 'horse') {
      footKind = 'hoof';
      stepS = canter ? CHOREO_TUNE.hoofCanterS : CHOREO_TUNE.hoofWalkS;
    } else if (u.animKind === 'elephant') {
      footKind = 'heavy';
      stepS = CHOREO_TUNE.heavyS;
    } else {
      footKind = 'wheel'; // chariot rolls, trebuchet sled scrapes
    }
    const loopKind: Mover['loopKind'] =
      u.animKind === 'horse' ? 'hoof' : u.piece.type === PieceType.Chariot ? 'rumble' : null;
    if (loopKind) bus.emit('unit:moveLoop', { pieceId, kind: loopKind, on: true });

    return new Promise((resolve) => {
      this.movers.push({
        u,
        from,
        to,
        dist,
        t: 0,
        dur,
        prevTravel: 0,
        resolve,
        footKind,
        stepS,
        stepAcc: stepS * 0.5,
        wheelNextDist: CHOREO_TUNE.wheelTickDist * 0.5,
        loopKind,
      });
    });
  }

  /** hover (0.03) / selected (0.055) piece lift; pass null lift to clear */
  setLift(id: number, lift: number | null): void {
    if (lift === null) this.lifted.delete(id);
    else this.lifted.set(id, lift);
  }
  clearLifts(): void {
    this.lifted.clear();
  }

  update(dt: number): void {
    if (this.frozen) return;
    // choreography first — the beat-2 hold scales the dt for everything else
    const effDt = this.choreo.tick(dt);

    // hover/selection lifts (skipped for moving units and active captures)
    const busyIds = new Set(this.movers.map((m) => m.u.piece.id));
    const choreoBusy = this.choreo.active;
    for (const [id, u] of this.units) {
      const target =
        u.piece.alive && !busyIds.has(id) && !choreoBusy ? (this.lifted.get(id) ?? 0) : 0;
      const cur = this.liftCur.get(id) ?? 0;
      const next = cur + (target - cur) * Math.min(1, effDt * 10);
      if (Math.abs(next) < 1e-4 && target === 0) {
        this.liftCur.delete(id);
        if (u.piece.alive && !busyIds.has(id) && !choreoBusy) u.built.root.position.y = 0;
      } else {
        this.liftCur.set(id, next);
        if (u.piece.alive && !busyIds.has(id) && !choreoBusy) u.built.root.position.y = next;
      }
    }

    // movers (non-capture)
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const m = this.movers[i];
      m.t += effDt;
      const k = Math.min(1, m.t / m.dur);
      // accel/decel ramps, near-constant march between
      const ramp = 0.18;
      const ease =
        k < ramp
          ? (k * k) / (2 * ramp * (1 - ramp)) // quadratic ease-in
          : k > 1 - ramp
            ? 1 - (1 - k) * (1 - k) / (2 * ramp * (1 - ramp))
            : (k - ramp / 2) / (1 - ramp);
      const eased = Math.min(1, Math.max(0, ease));
      const pos = m.from.clone().lerp(m.to, eased);
      m.u.built.root.position.copy(pos);
      const travel = eased * m.dist;
      for (const w of m.u.wheels) w.updateFromTravel(travel - m.prevTravel);
      m.prevTravel = travel;

      // audio contract: footfalls
      if (m.footKind === 'wheel') {
        while (travel >= m.wheelNextDist) {
          m.wheelNextDist += CHOREO_TUNE.wheelTickDist;
          bus.emit('unit:footfall', { pieceId: m.u.piece.id, kind: 'wheel' });
        }
      } else if (m.footKind) {
        m.stepAcc += effDt;
        if (m.stepAcc >= m.stepS) {
          m.stepAcc = 0;
          bus.emit('unit:footfall', { pieceId: m.u.piece.id, kind: m.footKind });
        }
      }

      if (k >= 1) {
        this.movers.splice(i, 1);
        m.u.built.root.position.copy(m.to);
        m.u.yawTarget = restYaw(m.u.piece.side);
        const id = String(m.u.piece.id);
        if (m.u.animKind !== 'none' && m.u.animKind !== 'trebuchet')
          animationDirector.setState(id, 'idle', { fade: 0.22 });
        if (m.loopKind) bus.emit('unit:moveLoop', { pieceId: m.u.piece.id, kind: m.loopKind, on: false });
        m.resolve();
      }
    }

    // yaw springs
    for (const u of this.units.values()) {
      if (u.yaw !== u.yawTarget) {
        u.yaw = angleLerp(u.yaw, u.yawTarget, Math.min(1, effDt * 7.5));
        if (Math.abs(u.yaw - u.yawTarget) < 0.004) u.yaw = u.yawTarget;
        u.built.root.rotation.y = u.yaw;
      }
    }

    animationDirector.update(effDt);
    this.particles.update(effDt);
  }

  /** immediate victory/defeat states at match end */
  endPose(winner: Side | -1): void {
    for (const u of this.units.values()) {
      if (!u.piece.alive || u.animKind !== 'humanoid') continue;
      const id = String(u.piece.id);
      if (winner === -1) continue;
      if (u.piece.side === winner) animationDirector.setState(id, 'victory', { fade: 0.3 });
    }
  }

  // -------------------------------------------------------------------------
  // scrubCapture — deterministic beat scrubbing for the capture harness
  // -------------------------------------------------------------------------

  /**
   * Stage the capture from→to and simulate forward to the normalized time
   * t01 inside the given beat, then FREEZE the unit world (subsequent
   * stepFrames let the camera spring settle onto the held contact frame).
   * Repeat calls restore the pre-capture layout first — deterministic.
   */
  async scrubCapture(from: number, to: number, beat: 1 | 2 | 3, t01: number): Promise<void> {
    if (!clock.deterministic) throw new Error('scrubCapture requires deterministic mode');
    this.frozen = false;
    if (this.scrubBaseline) {
      const base = this.scrubBaseline;
      this.setPieces(base); // clears scrubBaseline
      this.scrubBaseline = base;
    } else {
      const base = [...this.units.values()]
        .filter((u) => u.piece.alive)
        .map((u) => ({ ...u.piece }));
      this.scrubBaseline = base;
    }
    visualRng.reseed(0x5eed ^ (from * 91 + to));
    const att = this.aliveAt(sqX(from), sqY(from));
    const vic = this.aliveAt(sqX(to), sqY(to));
    if (!att) throw new Error(`scrubCapture: no unit on square ${from}`);
    if (!vic) throw new Error(`scrubCapture: no victim on square ${to}`);
    void this.choreo.startCapture(att, vic, sqX(to), sqY(to));
    const seq = this.choreo.current;
    if (!seq) throw new Error('scrubCapture: sequence failed to start');
    const target = seq.scrubTarget(beat, Math.min(1, Math.max(0, t01)));
    let guard = 0;
    while (!seq.done && seq.rawElapsed < target - 1e-6 && guard++ < 8000) {
      this.update(Math.min(1 / 90, Math.max(1e-4, target - seq.rawElapsed)));
    }
    this.frozen = true;
  }
}
