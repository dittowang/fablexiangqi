/**
 * UnitManager — binds logical pieces (stable ids 0..31) to built 3D units,
 * drives their movement, animation states, deaths and pigment bursts.
 *
 * Wave-1 integration scope: standing humanoids (soldier/advisor/general)
 * get the full anim state set (idle/walk/attack/hit/death/victory + breath
 * + foot planting); horse/elephant play quadruped gaits with their riders
 * holding the authored stance; chariots roll wheels exactly with travel;
 * trebuchets slide (heavy drag). Wave-2 choreography replaces captures
 * with the three-beat sequence and per-unit attack vocabulary.
 */
import * as THREE from 'three';
import { animationDirector } from '../anim/AnimationDirector';
import { rigFromObject } from '../anim/clips';
import { FootPlantController, type FootChain } from '../anim/ik';
import {
  DEFAULT_WALK,
  humanoidClipSet,
  makeBreathLayer,
  type HumanoidMeasure,
  type WalkParams,
} from '../anim/humanoidClips';
import {
  ELEPHANT_WALK,
  HORSE_CANTER,
  HORSE_WALK,
  WheelBinding,
  elephantWalkClip,
  horseCanterClip,
  horseWalkClip,
  quadIdleClip,
  type QuadMeasure,
} from '../anim/quadrupedClips';
import { PigmentBurstSystem } from '../anim/particles';
import { buildUnit, type BuiltUnit } from '../characters/units';
import { attachOutlines } from '../render/outlines';
import { BOARD, MOVE_SPEED, boardToWorld } from '../core/config';
import { bus } from '../core/events';
import {
  AZURITE,
  CINNABAR,
  CINNABAR_LIGHT,
  GOLD,
  GOLD_BRIGHT,
  INK_MID,
  INK_PALE,
  MALACHITE,
  OCHRE_LIGHT,
  SHELL_WHITE,
} from '../core/palette';
import { CHARIOT } from '../characters/parts/machines';
import {
  PieceType,
  RED,
  unitKind,
  type Piece,
  type Side,
} from '../core/types';

const HUMANOID_TYPES = new Set([PieceType.Soldier, PieceType.Advisor, PieceType.General]);
const QUAD_TYPES = new Set([PieceType.Horse, PieceType.Elephant]);

const BURST_COLORS: Record<Side, number[]> = {
  0: [CINNABAR, CINNABAR_LIGHT, GOLD, OCHRE_LIGHT, SHELL_WHITE],
  1: [INK_MID, INK_PALE, AZURITE, MALACHITE, GOLD_BRIGHT],
};

const WALK_PARAMS: Partial<Record<PieceType, WalkParams>> = {
  [PieceType.Soldier]: DEFAULT_WALK,
  [PieceType.Advisor]: { strideHz: 1.72, strideLen: 0.22, bounce: 0.7 },
  [PieceType.General]: { strideHz: 1.55, strideLen: 0.23, bounce: 0.8 },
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

interface ManagedUnit {
  piece: Piece;
  built: BuiltUnit;
  yaw: number;
  yawTarget: number;
  wheels: WheelBinding[];
  animKind: 'humanoid' | 'horse' | 'elephant' | 'none';
  /** falling/hiding bookkeeping */
  dying: number; // <0 idle; >=0 seconds since death started
  sinkDeath: boolean;
}

interface Mover {
  u: ManagedUnit;
  from: THREE.Vector3;
  to: THREE.Vector3;
  dist: number;
  t: number;
  dur: number;
  prevTravel: number;
  resolve: () => void;
  victim: ManagedUnit | null;
  hitFired: boolean;
}

export class UnitManager {
  readonly root = new THREE.Group();
  readonly particles = new PigmentBurstSystem();
  private units = new Map<number, ManagedUnit>();
  private movers: Mover[] = [];
  /** hover/selection lift targets: id → lift amount */
  private lifted = new Map<number, number>();
  private liftCur = new Map<number, number>();

  constructor() {
    this.root.name = 'units';
    this.root.add(this.particles.group);
  }

  /** Mount (or re-place) units for the given piece set; snap, no animation. */
  setPieces(pieces: readonly Piece[]): void {
    const seen = new Set<number>();
    for (const p of pieces) {
      seen.add(p.id);
      let u = this.units.get(p.id);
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
      u.dying = -1;
      if (u.animKind !== 'none' && animationDirector.has(String(p.id))) {
        animationDirector.setState(String(p.id), 'idle', { restart: true, fade: 0 });
      }
    }
    // hide any unit not in this position (shouldn't happen with stable ids)
    for (const [id, u] of this.units) if (!seen.has(id)) u.built.root.visible = false;
    this.movers = [];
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
      const clips = humanoidClipSet(m, clipRig, WALK_PARAMS[p.type] ?? DEFAULT_WALK);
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
      const m: QuadMeasure = {
        shoulderH: (M.qChest.userData.rest as THREE.Vector3).y - qRootY,
        legLen: (M.legFL1.userData.rest as THREE.Vector3).y - qRootY,
      };
      const clipRig = rigFromObject(built.root);
      if (p.type === PieceType.Horse) {
        animKind = 'horse';
        animationDirector.registerUnit(idStr, {
          root: built.root,
          clips: {
            idle: quadIdleClip('horse', m, clipRig),
            walk: horseWalkClip(m, clipRig, HORSE_WALK),
            canter: horseCanterClip(m, clipRig, HORSE_CANTER),
          },
          kind: 'horse',
        });
      } else {
        animKind = 'elephant';
        animationDirector.registerUnit(idStr, {
          root: built.root,
          clips: {
            idle: quadIdleClip('elephant', m, clipRig),
            walk: elephantWalkClip(m, clipRig, ELEPHANT_WALK),
          },
          kind: 'elephant',
        });
      }
    } else if (p.type === PieceType.Chariot && built.mount) {
      wheels.push(
        new WheelBinding(built.mount.wheelL, CHARIOT.wheelR, 1),
        new WheelBinding(built.mount.wheelR, CHARIOT.wheelR, 1),
      );
    }

    return {
      piece: { ...p },
      built,
      yaw: restYaw(p.side),
      yawTarget: restYaw(p.side),
      wheels,
      animKind,
      dying: -1,
      sinkDeath: !HUMANOID_TYPES.has(p.type),
    };
  }

  unit(id: number): ManagedUnit | undefined {
    return this.units.get(id);
  }

  worldOf(x: number, y: number): THREE.Vector3 {
    const w = boardToWorld(x, y);
    return new THREE.Vector3(w.x, 0, w.z);
  }

  /**
   * Animate a move. Resolves when the mover has arrived and (on captures)
   * the victim's collapse has been triggered. The caller updates logical
   * piece coords itself.
   */
  animateMove(pieceId: number, toX: number, toY: number, victimId: number | null): Promise<void> {
    const u = this.units.get(pieceId);
    if (!u) return Promise.resolve();
    const victim = victimId !== null ? (this.units.get(victimId) ?? null) : null;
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
    if (u.animKind === 'humanoid') animationDirector.setState(id, 'walk', { fade: 0.14 });
    else if (u.animKind === 'horse')
      animationDirector.setState(id, dist > 2.1 ? 'canter' : 'walk', { fade: 0.16 });
    else if (u.animKind === 'elephant') animationDirector.setState(id, 'walk', { fade: 0.2 });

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
        victim,
        hitFired: false,
      });
    });
  }

  /** Trigger death of a unit (already logically captured). */
  private killUnit(u: ManagedUnit, attacker: ManagedUnit | null): void {
    const id = String(u.piece.id);
    u.piece.alive = false;
    u.dying = 0;
    const at = u.built.root.position.clone();
    at.y = 0.45;
    bus.emit('capture:beat', {
      beat: 2,
      attacker: attacker ? attacker.piece : u.piece,
      victim: u.piece,
    });
    if (u.animKind === 'humanoid') {
      animationDirector.setState(id, 'death');
    }
    // pigment dispersal
    this.particles.burst(at, BURST_COLORS[u.piece.side], {
      count: u.sinkDeath ? 150 : 90,
      dir: new THREE.Vector3(0, 1, 0),
      spread: 0.9,
    });
    bus.emit('capture:beat', {
      beat: 3,
      attacker: attacker ? attacker.piece : u.piece,
      victim: u.piece,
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
    // hover/selection lifts (skipped for moving or dying units)
    const movingIds = new Set(this.movers.map((m) => m.u.piece.id));
    for (const [id, u] of this.units) {
      const target =
        u.piece.alive && !movingIds.has(id) && u.dying < 0 ? (this.lifted.get(id) ?? 0) : 0;
      const cur = this.liftCur.get(id) ?? 0;
      const next = cur + (target - cur) * Math.min(1, dt * 10);
      if (Math.abs(next) < 1e-4 && target === 0) {
        this.liftCur.delete(id);
        if (u.dying < 0 && !movingIds.has(id)) u.built.root.position.y = 0;
      } else {
        this.liftCur.set(id, next);
        if (u.dying < 0 && !movingIds.has(id)) u.built.root.position.y = next;
      }
    }

    // movers
    for (let i = this.movers.length - 1; i >= 0; i--) {
      const m = this.movers[i];
      m.t += dt;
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

      if (!m.hitFired && m.victim && k > 0.62) {
        m.hitFired = true;
        if (m.victim.animKind === 'humanoid')
          animationDirector.setState(String(m.victim.piece.id), 'hit');
      }

      if (k >= 1) {
        this.movers.splice(i, 1);
        m.u.built.root.position.copy(m.to);
        m.u.yawTarget = restYaw(m.u.piece.side);
        const id = String(m.u.piece.id);
        if (m.u.animKind !== 'none') animationDirector.setState(id, 'idle', { fade: 0.22 });
        if (m.victim) this.killUnit(m.victim, m.u);
        m.resolve();
      }
    }

    // yaw springs
    for (const u of this.units.values()) {
      if (u.yaw !== u.yawTarget) {
        u.yaw = angleLerp(u.yaw, u.yawTarget, Math.min(1, dt * 7.5));
        if (Math.abs(u.yaw - u.yawTarget) < 0.004) u.yaw = u.yawTarget;
        u.built.root.rotation.y = u.yaw;
      }
      // death bookkeeping
      if (u.dying >= 0) {
        u.dying += dt;
        if (u.sinkDeath) {
          // mounts/machines: tilt + sink under the pigment burst (wave-2
          // choreography replaces this with authored collapses)
          const s = Math.min(1, u.dying / 0.9);
          u.built.root.position.y = -0.55 * s * s;
          u.built.root.rotation.z = 0.24 * s;
        }
        if (u.dying > 2.05) {
          u.built.root.visible = false;
          u.dying = -1;
        }
      }
    }

    animationDirector.update(dt);
    this.particles.update(dt);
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
}
