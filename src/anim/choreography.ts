/**
 * Combat choreography — every capture is a small battle staged in three
 * beats (timing anchored on CAPTURE_TIMING in core/config):
 *
 *  BEAT 1 — approach + windup: the attacker travels to a per-unit STANDOFF
 *  distance from the victim (chariot: standoff 0, it rolls THROUGH; the
 *  trebuchet never travels — it aims, fires, and only walks after impact)
 *  then plays its unit-specific attack windup.
 *  BEAT 2 — contact: at the attack clip's strike marker (or stone landing /
 *  chariot pass-over) a TIME HOLD (~0.06× for ~3 real frames), a fullscreen
 *  white-gold additive flash, and the OTS camera cut (CameraDirector reacts
 *  to the capture:beat event).
 *  BEAT 3 — follow-through: victim knocked back, per-unit collapse
 *  (humanoid death clip / horse rear+topple / elephant kneel+roll /
 *  machine keel-over), pigment chip burst, sink+hide. The attacker then
 *  advances onto the square and settles to idle.
 *
 * The choreographer is advanced from UnitManager.update via tick(dt); the
 * dt it RETURNS is what the whole unit world (mixers, movers, particles)
 * advances by, which is how the beat-2 hold slows the world in
 * deterministic mode without touching clock.timeScale (real-time mode uses
 * clock.timeScale so the entire game slows). Everything is deterministic:
 * time from the caller, randomness from core/rng.
 *
 * Events emitted (contract in core/events): capture:beat 1/2/3,
 * cannon:fire / cannon:impact, unit:footfall, unit:moveLoop.
 */
import * as THREE from 'three';
import { animationDirector } from './AnimationDirector';
import type { PigmentBurstSystem } from './particles';
import { clock } from '../core/clock';
import { bus } from '../core/events';
import { CAPTURE_TIMING, MOVE_SPEED, boardToWorld, type UnitSizeKey } from '../core/config';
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
import { PieceType, RED, sq, type Piece, type Side } from '../core/types';
import { pebble } from '../characters/parts/common';
import { makeGongbiMaterial } from '../render/GongbiMaterial';

// ---------------------------------------------------------------------------
// tunables (the motion critic edits these; beat anchors live in CAPTURE_TIMING)
// ---------------------------------------------------------------------------

export const CHOREO_TUNE = {
  /** world rate during the beat-2 hold */
  holdScale: 0.06,
  /** stop-short distance from the victim per attacker type (world units) */
  standoff: {
    soldier: 0.52,
    advisor: 0.5,
    general: 0.55,
    horse: 0.68,
    elephant: 0.82,
    chariot: 0,
    cannon: 0,
  } as Record<UnitSizeKey, number>,
  approachMinS: 0.42,
  /** attacker advance onto the square, fraction of its travel speed */
  advanceSpeedMul: 0.78,
  /** victim knockback distances by weight class — a knocked-back victim
   *  must clear the destination square (two plinth radii ≈ 0.6) so the
   *  corpse never tangles with the attacker settling on the square */
  knockLight: 0.6,
  knockHeavy: 0.32,
  /** elephants toss victims, chariots bowl them over */
  knockElephantAtk: 0.72,
  knockChariotAtk: 0.9,
  /** chariot victims are also thrown ASIDE — clear of the wheel line and
   *  visible past the cab from the OTS framing */
  knockChariotSide: 0.55,
  knockS: 0.36,
  /** victim collapse start after beat 3, seconds (machines / quads) */
  deathDelayS: 0.14,
  /** humanoid victims: the death clip chains off the hit reaction's stagger
   *  apex (hit keys: recoil 0.09 / stagger 0.2 / caught 0.3) — the collapse
   *  must start while the recoil still carries, no upright hold between */
  deathDelayHumanS: 0.26,
  /** crossfade INTO the death clip for humanoids — the death clip's first
   *  keys are near-upright, so a long blend from the staggered hit pose is
   *  what removes the stand-back-up-then-die beat */
  deathFadeHumanS: 0.32,
  /** humanoid death playback rate — compresses the death clip's standing
   *  flinch preamble so the buckle lands while the stagger still reads */
  deathRateHuman: 1.4,
  burstDelayS: 0.07,
  /** pigment chips: fewer, larger, harder than wave-1 (see PARTICLE_TUNE) */
  burstSmall: 30,
  burstLarge: 46,
  burstSpeed: 1.25,
  /** corpse lingers, then sinks and hides */
  hideAfterS: 2.1,
  sinkS: 0.4,
  /** wait at least this long after beat 3 before resolving the move */
  minCollapseS: 1.15,
  chariot: { contactLead: 0.58, accelS: 0.3 },
  treb: {
    /** near-zero: the fire clip's own crew-haul windup IS the aim — the
     *  machine must never stand motionless before the arm cranks */
    aimS: 0.05,
    flightBaseS: 0.5,
    flightPerDistS: 0.055,
    apexBase: 0.42,
    apexPerDist: 0.2,
    /** big enough to read on the 7-file arc at the wide OTS framing */
    stoneR: 0.13,
    travelDelayS: 0.25,
    /** post-impact walk-on speed multiplier — fire-recoil momentum: the
     *  machine lurches for the square while the victim is still collapsing,
     *  never a crawl the audience has to sit through */
    travelSpeedMul: 2.85,
    /** resolve the move (move:animEnd → HUD row + OTS camera release) once
     *  the machine is this far through its post-impact travel — the kill is
     *  long over; the camera's return spring covers the final approach and
     *  the machine parks as the framing settles home */
    releaseK: 0.6,
    /** pigment-streak trail: one small chip every N seconds of flight */
    trailEveryS: 0.03,
  },
  flash: { riseS: 0.022, peak: 0.5, color: 0xffe6b8 },
  /** footfall cadence seconds (humanoids by type), hoof/heavy by gait */
  stepS: { soldier: 0.5, advisor: 0.58, general: 0.64 },
  hoofCanterS: 0.215,
  hoofWalkS: 0.3,
  heavyS: 0.9,
  /** wheel tick every N world units of travel */
  wheelTickDist: 0.5,
};

const BURST_COLORS: Record<Side, number[]> = {
  0: [CINNABAR, CINNABAR_LIGHT, GOLD, OCHRE_LIGHT, SHELL_WHITE],
  1: [INK_MID, INK_PALE, AZURITE, MALACHITE, GOLD_BRIGHT],
};
const STONE_COLORS = [OCHRE_LIGHT, SHELL_WHITE, INK_PALE];

const TYPE_KEY = ['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'] as const;

/** structural view of UnitManager's ManagedUnit — no game/ import (no cycle) */
export interface ChoreoUnit {
  piece: Piece;
  built: { root: THREE.Group; mount?: Record<string, THREE.Bone> };
  yaw: number;
  yawTarget: number;
  wheels: { updateFromTravel(d: number): void }[];
  animKind: 'humanoid' | 'horse' | 'elephant' | 'trebuchet' | 'none';
}

function restYaw(side: Side): number {
  return side === RED ? Math.PI : 0;
}

/** UnitManager's march ease — accel/decel ramps, near-constant middle */
function marchEase(k: number): number {
  const ramp = 0.18;
  const e =
    k < ramp
      ? (k * k) / (2 * ramp * (1 - ramp))
      : k > 1 - ramp
        ? 1 - ((1 - k) * (1 - k)) / (2 * ramp * (1 - ramp))
        : (k - ramp / 2) / (1 - ramp);
  return Math.min(1, Math.max(0, e));
}

function easeOutK(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return 1 - (1 - t) * (1 - t);
}

// ---------------------------------------------------------------------------
// contact flash — fullscreen additive white-gold quad, clip-space
// ---------------------------------------------------------------------------

class ContactFlash {
  readonly mesh: THREE.Mesh;
  private t = -1;
  private uA: THREE.IUniform<number>;

  constructor() {
    const c = new THREE.Color(CHOREO_TUNE.flash.color);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 }, uC: { value: new THREE.Vector3(c.r, c.g, c.b) } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader:
        'uniform float uA; uniform vec3 uC;\n' +
        'void main(){ gl_FragColor = vec4(uC * uA, uA); }',
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.uA = mat.uniforms.uA as THREE.IUniform<number>;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 990;
    this.mesh.visible = false;
    this.mesh.userData.silhouette = 'hide';
  }

  trigger(): void {
    this.t = 0;
  }

  off(): void {
    this.t = -1;
    this.uA.value = 0;
    this.mesh.visible = false;
  }

  /** advances on RAW dt — the flash reads in real time even inside the hold */
  update(rawDt: number): void {
    if (this.t < 0) return;
    this.t += rawDt;
    const F = CHOREO_TUNE.flash;
    const dur = CAPTURE_TIMING.flash;
    let a = 0;
    if (this.t < F.riseS) a = (this.t / F.riseS) * F.peak;
    else if (this.t < dur) a = F.peak * (1 - (this.t - F.riseS) / (dur - F.riseS));
    else {
      this.off();
      return;
    }
    this.uA.value = a;
    this.mesh.visible = a > 0.003;
  }
}

// ---------------------------------------------------------------------------
// stone projectile
// ---------------------------------------------------------------------------

interface Stone {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  apex: number;
  t: number;
  dur: number;
  spin: THREE.Vector3;
  onLand: () => void;
  done: boolean;
  /** pigment-streak trail emission accumulator + last position */
  trailAcc: number;
  prevPos: THREE.Vector3;
}

let stoneMat: THREE.Material | null = null;

function makeStoneMesh(): THREE.Mesh {
  stoneMat ??= makeGongbiMaterial('stone');
  const m = new THREE.Mesh(pebble(CHOREO_TUNE.treb.stoneR, 0.86, 2.3), stoneMat);
  m.userData.silhouette = 'hide';
  return m;
}

// ---------------------------------------------------------------------------
// footfall stepper
// ---------------------------------------------------------------------------

class Stepper {
  private acc: number;
  constructor(
    private readonly pieceId: number,
    private readonly kind: 'foot' | 'hoof' | 'heavy' | 'wheel',
    private readonly intervalS: number,
  ) {
    this.acc = intervalS * 0.55; // first fall lands quickly after start
  }
  tick(dt: number): void {
    this.acc += dt;
    if (this.acc >= this.intervalS) {
      this.acc = 0;
      bus.emit('unit:footfall', { pieceId: this.pieceId, kind: this.kind });
    }
  }
}

/** distance-driven wheel ticks */
class WheelTicker {
  private next = CHOREO_TUNE.wheelTickDist * 0.5;
  constructor(private readonly pieceId: number) {}
  travel(total: number): void {
    while (total >= this.next) {
      this.next += CHOREO_TUNE.wheelTickDist;
      bus.emit('unit:footfall', { pieceId: this.pieceId, kind: 'wheel' });
    }
  }
}

// ---------------------------------------------------------------------------
// capture sequence
// ---------------------------------------------------------------------------

type Family = 'melee' | 'horse' | 'elephant' | 'chariot' | 'trebuchet';

function familyOf(t: PieceType): Family {
  switch (t) {
    case PieceType.Horse:
      return 'horse';
    case PieceType.Elephant:
      return 'elephant';
    case PieceType.Chariot:
      return 'chariot';
    case PieceType.Cannon:
      return 'trebuchet';
    default:
      return 'melee';
  }
}

type Phase =
  | 'approach'
  | 'strike'
  | 'advance'
  | 'drive'
  | 'aim'
  | 'fire'
  | 'flight'
  | 'wait'
  | 'travel'
  | 'settle'
  | 'done';

export class CaptureSequence {
  readonly family: Family;
  /** raw (unheld) seconds since the sequence began — the scrub axis */
  rawElapsed = 0;
  /** raw duration of beat 1, computed at setup (for scrubCapture) */
  readonly beat1RawS: number;
  done = false;

  private phase: Phase = 'approach';
  private tPhase = 0;
  private readonly F: THREE.Vector3;
  private readonly T: THREE.Vector3;
  private readonly S: THREE.Vector3;
  private readonly dir: THREE.Vector3;
  private readonly ctrl: THREE.Vector3 | null = null;
  private readonly approachDist: number;
  private readonly approachDur: number;
  private readonly speed: number;
  private readonly strikeT: number;
  private readonly recoverT: number;
  private stepper: Stepper | null = null;
  private wheelTicker: WheelTicker | null = null;
  private loopKind: 'hoof' | 'rumble' | null = null;
  private loopOn = false;

  // contact / victim track
  private contactFired = false;
  private beat3Fired = false;
  private rawSinceContact = 0;
  private tSinceBeat3 = 0;
  private deathStarted = false;
  private burstFired = false;
  private vStart = new THREE.Vector3();
  private knockDist = 0;
  /** knock direction — attack dir, plus a lateral component for chariots */
  private knockDir = new THREE.Vector3();
  private victimGone = false;

  // chariot drive profile
  private driveS = 0;
  private driveV = 0;
  private contactDist = 0;
  private totalDist = 0;
  private wheelsLocked = false;

  // trebuchet
  private stone: Stone | null = null;

  private resolved = false;

  constructor(
    readonly u: ChoreoUnit,
    readonly v: ChoreoUnit,
    private readonly toX: number,
    private readonly toY: number,
    private readonly owner: Choreographer,
    private readonly resolve: () => void,
  ) {
    this.family = familyOf(u.piece.type);
    this.F = u.built.root.position.clone();
    this.F.y = 0;
    const w = boardToWorld(toX, toY);
    this.T = new THREE.Vector3(w.x, 0, w.z);
    this.dir = this.T.clone().sub(this.F);
    this.totalDist = this.dir.length();
    this.dir.normalize();
    const typeKey = TYPE_KEY[u.piece.type];
    this.speed = MOVE_SPEED[typeKey];
    const standoff = CHOREO_TUNE.standoff[typeKey];
    this.S = this.T.clone().addScaledVector(this.dir, -standoff);
    this.approachDist = Math.max(0.05, this.totalDist - standoff);
    this.approachDur = Math.max(CHOREO_TUNE.approachMinS, this.approachDist / this.speed);

    // attack clip markers
    const clip = animationDirector.clipOf(String(u.piece.id), 'attack');
    const ud = (clip?.userData ?? {}) as Partial<Record<'strike' | 'recover', number>>;
    this.strikeT = ud.strike ?? 0.5;
    this.recoverT = ud.recover ?? this.strikeT + 0.25;

    // horse path bows through the knee of its L
    if (this.family === 'horse') {
      const dx = toX - u.piece.x;
      const dy = toY - u.piece.y;
      const kneeX = Math.abs(dx) === 2 ? u.piece.x + Math.sign(dx) : u.piece.x;
      const kneeY = Math.abs(dy) === 2 ? u.piece.y + Math.sign(dy) : u.piece.y;
      const kw = boardToWorld(kneeX, kneeY);
      this.ctrl = new THREE.Vector3(kw.x, 0, kw.z);
    }

    // beat-1 raw duration for the scrub axis
    if (this.family === 'chariot') {
      const C = CHOREO_TUNE.chariot;
      this.contactDist = Math.max(this.totalDist * 0.45, this.totalDist - C.contactLead);
      const vMax = this.speed;
      const accelDist = (vMax * C.accelS) / 2;
      const cruise = Math.max(0, this.contactDist - accelDist);
      this.beat1RawS = C.accelS + cruise / vMax;
      this.phase = 'drive';
      this.loopKind = 'rumble';
      this.wheelTicker = new WheelTicker(u.piece.id);
    } else if (this.family === 'trebuchet') {
      const TT = CHOREO_TUNE.treb;
      const flight = TT.flightBaseS + TT.flightPerDistS * this.totalDist;
      this.beat1RawS = TT.aimS + this.strikeT + flight;
      this.phase = 'aim';
    } else {
      this.beat1RawS = this.approachDur + this.strikeT;
      this.phase = 'approach';
      if (this.family === 'horse') this.loopKind = 'hoof';
      const id = u.piece.id;
      if (u.animKind === 'humanoid') {
        const s = CHOREO_TUNE.stepS[typeKey as 'soldier' | 'advisor' | 'general'] ?? 0.5;
        this.stepper = new Stepper(id, 'foot', s);
      } else if (this.family === 'horse') {
        this.stepper = new Stepper(id, 'hoof', CHOREO_TUNE.hoofCanterS);
      } else if (this.family === 'elephant') {
        this.stepper = new Stepper(id, 'heavy', CHOREO_TUNE.heavyS);
      }
    }

    // victim knockback distance + direction
    this.knockDir.copy(this.dir);
    if (this.family === 'elephant') this.knockDist = CHOREO_TUNE.knockElephantAtk;
    else if (this.family === 'chariot') {
      this.knockDist = CHOREO_TUNE.knockChariotAtk;
      // bowled over AND thrown aside, clear of the wheel line — always
      // toward the side the OTS camera swings (CameraDirector adds +side
      // for Han, -side for Chu), so the corpse lands IN frame, not behind
      // the cab
      const side = u.piece.side === RED ? -1 : 1;
      this.knockDir
        .addScaledVector(
          new THREE.Vector3(this.dir.z * side, 0, -this.dir.x * side),
          CHOREO_TUNE.knockChariotSide / Math.max(0.01, CHOREO_TUNE.knockChariotAtk),
        )
        .normalize();
    } else {
      const heavy =
        v.piece.type === PieceType.Elephant ||
        v.piece.type === PieceType.Chariot ||
        v.piece.type === PieceType.Cannon;
      this.knockDist = heavy ? CHOREO_TUNE.knockHeavy : CHOREO_TUNE.knockLight;
    }

    // the victim braces: turns to face its attacker (knockback then reads
    // as being driven BACK, and the hit/death recoils read frontally)
    v.yawTarget = Math.atan2(-this.dir.x, -this.dir.z);

    bus.emit('capture:beat', { beat: 1, attacker: { ...u.piece }, victim: { ...v.piece } });

    // start beat 1
    const id = String(u.piece.id);
    if (this.family === 'melee' || this.family === 'elephant') {
      animationDirector.setState(id, 'walk', { fade: 0.14 });
      this.faceAlongPath(0);
    } else if (this.family === 'horse') {
      animationDirector.setState(id, 'canter', { fade: 0.15 });
      this.faceAlongPath(0);
      this.setLoop(true);
    } else if (this.family === 'chariot') {
      this.faceAlongPath(0);
      this.setLoop(true);
    } else if (this.family === 'trebuchet') {
      u.yawTarget = Math.atan2(this.dir.x, this.dir.z);
    }
  }

  /** raw-time offset for a normalized position inside a beat */
  scrubTarget(beat: 1 | 2 | 3, t01: number): number {
    const hold = CAPTURE_TIMING.contactHold;
    if (beat === 1) return t01 * this.beat1RawS;
    if (beat === 2) return this.beat1RawS + t01 * hold;
    return this.beat1RawS + hold + t01 * (CAPTURE_TIMING.collapse + CAPTURE_TIMING.disperse);
  }

  private setLoop(on: boolean): void {
    if (!this.loopKind || this.loopOn === on) return;
    this.loopOn = on;
    bus.emit('unit:moveLoop', { pieceId: this.u.piece.id, kind: this.loopKind, on });
  }

  private pathPoint(k: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.ctrl) {
      // quadratic bezier F → ctrl → S
      const a = 1 - k;
      out
        .set(0, 0, 0)
        .addScaledVector(this.F, a * a)
        .addScaledVector(this.ctrl, 2 * a * k)
        .addScaledVector(this.S, k * k);
      return out;
    }
    return out.copy(this.F).lerp(this.S, k);
  }

  private faceAlongPath(k: number): void {
    const p0 = this.pathPoint(Math.min(1, k), _v1);
    const p1 = this.pathPoint(Math.min(1, k + 0.04), _v2);
    const d = p1.sub(p0);
    if (d.lengthSq() < 1e-8) d.copy(this.dir);
    this.u.yawTarget = Math.atan2(d.x, d.z);
  }

  // -------------------------------------------------------------------------

  update(eff: number, raw: number): void {
    if (this.done) return;
    this.rawElapsed += raw;
    this.victimTick(eff, raw);

    switch (this.phase) {
      case 'approach': {
        this.tPhase += eff;
        const k = Math.min(1, this.tPhase / this.approachDur);
        const e = marchEase(k);
        this.pathPoint(e, this.u.built.root.position);
        this.faceAlongPath(e);
        this.stepper?.tick(eff);
        if (k >= 1) {
          this.u.built.root.position.copy(this.S);
          this.u.yawTarget = Math.atan2(this.dir.x, this.dir.z);
          this.setLoop(false);
          animationDirector.setState(String(this.u.piece.id), 'attack', { restart: true });
          this.phase = 'strike';
          this.tPhase = 0;
        }
        break;
      }
      case 'strike': {
        this.tPhase += eff;
        if (!this.contactFired && this.tPhase >= this.strikeT) this.contact();
        if (this.contactFired && this.tPhase >= this.recoverT + 0.12) {
          this.phase = 'advance';
          this.tPhase = 0;
          if (this.u.animKind === 'humanoid' || this.u.animKind === 'elephant')
            animationDirector.setState(String(this.u.piece.id), 'walk', { fade: 0.18 });
          else if (this.u.animKind === 'horse')
            animationDirector.setState(String(this.u.piece.id), 'walk', { fade: 0.18 });
        }
        break;
      }
      case 'advance': {
        this.tPhase += eff;
        const standoff = this.S.distanceTo(this.T);
        const dur = Math.max(0.36, standoff / (this.speed * CHOREO_TUNE.advanceSpeedMul));
        const k = Math.min(1, this.tPhase / dur);
        this.u.built.root.position.copy(this.S).lerp(this.T, marchEase(k));
        this.stepper?.tick(eff);
        if (k >= 1) this.arrive();
        break;
      }

      case 'drive': {
        // chariot: accel → cruise → (contact) → wheel-locked brake onto T
        const C = CHOREO_TUNE.chariot;
        const vMax = this.speed;
        this.tPhase += eff;
        if (!this.contactFired) {
          if (this.tPhase < C.accelS) this.driveV = vMax * (this.tPhase / C.accelS);
          else this.driveV = vMax;
        } else {
          // brake over the remaining lead
          const brakeDist = Math.max(0.05, this.totalDist - this.contactDist);
          const decel = (vMax * vMax) / (2 * brakeDist);
          this.driveV = Math.max(0, this.driveV - decel * eff);
        }
        const prev = this.driveS;
        this.driveS = Math.min(this.totalDist, this.driveS + this.driveV * eff);
        const d = this.driveS - prev;
        this.u.built.root.position.copy(this.F).addScaledVector(this.dir, this.driveS);
        if (!this.wheelsLocked) {
          for (const w of this.u.wheels) w.updateFromTravel(d);
          this.wheelTicker?.travel(this.driveS);
        }
        if (!this.contactFired && this.driveS >= this.contactDist) {
          this.contact();
          this.wheelsLocked = true; // skid onto the square
        }
        if (this.contactFired && (this.driveS >= this.totalDist - 1e-4 || this.driveV <= 0.01)) {
          this.u.built.root.position.copy(this.T);
          this.setLoop(false);
          this.arrive();
        }
        break;
      }

      case 'aim': {
        this.tPhase += eff;
        if (this.tPhase >= CHOREO_TUNE.treb.aimS) {
          animationDirector.setState(String(this.u.piece.id), 'attack', { restart: true });
          this.phase = 'fire';
          this.tPhase = 0;
        }
        break;
      }
      case 'fire': {
        this.tPhase += eff;
        if (this.tPhase >= this.strikeT) {
          this.launchStone();
          this.phase = 'flight';
          this.tPhase = 0;
        }
        break;
      }
      case 'flight':
        // stone advanced by the choreographer; landing calls onLand → contact
        break;
      case 'wait': {
        this.tPhase += eff;
        if (this.tPhase >= CHOREO_TUNE.treb.travelDelayS) {
          this.phase = 'travel';
          this.tPhase = 0;
          this.faceAlongPath(0);
          this.wheelTicker = new WheelTicker(this.u.piece.id);
        }
        break;
      }
      case 'travel': {
        this.tPhase += eff;
        const dur = Math.max(0.4, this.totalDist / (this.speed * CHOREO_TUNE.treb.travelSpeedMul));
        const k = Math.min(1, this.tPhase / dur);
        const e = marchEase(k);
        this.u.built.root.position.copy(this.F).lerp(this.T, e);
        this.wheelTicker?.travel(e * this.totalDist);
        // long-arc pacing: resolve the move once the walk-on is mostly done
        // (kill + collapse are already gated by minCollapseS) — the OTS cut
        // releases here and its return spring covers the final approach
        if (
          !this.resolved &&
          k >= CHOREO_TUNE.treb.releaseK &&
          this.beat3Fired &&
          this.tSinceBeat3 >= CHOREO_TUNE.minCollapseS
        ) {
          this.resolved = true;
          this.u.piece.x = this.toX;
          this.u.piece.y = this.toY;
          this.resolve();
        }
        if (k >= 1) this.arrive();
        break;
      }

      case 'settle': {
        this.tPhase += eff;
        if (
          this.tPhase >= 0.16 &&
          this.beat3Fired &&
          this.tSinceBeat3 >= CHOREO_TUNE.minCollapseS
        ) {
          if (!this.resolved) {
            this.resolved = true;
            this.resolve();
          }
          // an early-released trebuchet (travel releaseK) still finishes its
          // walk-on and settles here before the sequence retires
          this.done = true;
        }
        break;
      }
      case 'done':
        break;
    }
  }

  private arrive(): void {
    this.u.built.root.position.copy(this.T);
    this.u.piece.x = this.toX;
    this.u.piece.y = this.toY;
    // the physical park moment — move:animEnd may already have fired at
    // releaseK; audio lands the knock here so it matches the visual stop
    bus.emit('unit:parked', { pieceId: this.u.piece.id });
    this.u.yawTarget = restYaw(this.u.piece.side);
    const id = String(this.u.piece.id);
    if (this.u.animKind !== 'none' && this.u.animKind !== 'trebuchet')
      animationDirector.setState(id, 'idle', { fade: 0.22 });
    this.setLoop(false);
    this.phase = 'settle';
    this.tPhase = 0;
  }

  private launchStone(): void {
    const mount = this.u.built.mount;
    const from = new THREE.Vector3();
    if (mount?.tSling) {
      this.u.built.root.updateMatrixWorld(true);
      mount.tSling.getWorldPosition(from);
    } else {
      from.copy(this.F).setY(1.2);
    }
    const to = this.T.clone().setY(0.34);
    const TT = CHOREO_TUNE.treb;
    const dur = TT.flightBaseS + TT.flightPerDistS * this.totalDist;
    const apex = TT.apexBase + TT.apexPerDist * this.totalDist;
    bus.emit('cannon:fire', {
      from: sq(this.u.piece.x, this.u.piece.y),
      to: sq(this.toX, this.toY),
    });
    this.stone = this.owner.spawnStone(from, to, apex, dur, () => {
      bus.emit('cannon:impact', { square: sq(this.toX, this.toY) });
      this.contact();
      this.owner.burstAt(to.clone().setY(0.4), STONE_COLORS, 14, 1.5);
      this.phase = 'wait';
      this.tPhase = 0;
    });
  }

  /** BEAT 2 — strike-connect */
  private contact(): void {
    if (this.contactFired) return;
    this.contactFired = true;
    this.rawSinceContact = 0;
    bus.emit('capture:beat', {
      beat: 2,
      attacker: { ...this.u.piece },
      victim: { ...this.v.piece },
    });
    this.owner.flashNow();
    this.owner.beginHold();
    this.vStart.copy(this.v.built.root.position);
    if (this.v.animKind === 'humanoid') {
      animationDirector.setState(String(this.v.piece.id), 'hit');
    }
  }

  /** BEAT 3 — knockback, collapse, dispersal (starts as the hold releases) */
  private beat3(): void {
    this.beat3Fired = true;
    this.tSinceBeat3 = 0;
    this.v.piece.alive = false;
    bus.emit('capture:beat', {
      beat: 3,
      attacker: { ...this.u.piece },
      victim: { ...this.v.piece },
    });
  }

  private victimTick(eff: number, raw: number): void {
    if (!this.contactFired || this.victimGone) return;
    this.rawSinceContact += raw;
    if (!this.beat3Fired) {
      if (this.rawSinceContact >= CAPTURE_TIMING.contactHold) this.beat3();
      else return;
    }
    this.tSinceBeat3 += eff;
    const t = this.tSinceBeat3;

    // knockback slide
    const kk = easeOutK(t / CHOREO_TUNE.knockS);
    const root = this.v.built.root;
    root.position.x = this.vStart.x + this.knockDir.x * this.knockDist * kk;
    root.position.z = this.vStart.z + this.knockDir.z * this.knockDist * kk;

    // collapse — humanoids first play the hit recoil through the slide
    const deathDelay =
      this.v.animKind === 'humanoid' ? CHOREO_TUNE.deathDelayHumanS : CHOREO_TUNE.deathDelayS;
    if (!this.deathStarted && t >= deathDelay) {
      this.deathStarted = true;
      const id = String(this.v.piece.id);
      if (this.v.animKind === 'humanoid') {
        // chain the collapse off the hit stagger: long blend + faster rate
        // so the buckle arrives while the recoil still carries (no upright
        // neutral beat between reaction and collapse)
        animationDirector.setState(id, 'death', {
          fade: CHOREO_TUNE.deathFadeHumanS,
          timeScale: CHOREO_TUNE.deathRateHuman,
        });
      } else if (this.v.animKind === 'horse' || this.v.animKind === 'elephant') {
        animationDirector.setState(id, 'death');
      }
      // machines collapse procedurally (below)
    }
    if (this.deathStarted && (this.v.animKind === 'none' || this.v.animKind === 'trebuchet')) {
      this.machineCollapse(t - CHOREO_TUNE.deathDelayS);
    }

    // pigment burst
    if (!this.burstFired && t >= CHOREO_TUNE.burstDelayS) {
      this.burstFired = true;
      const big =
        this.v.piece.type === PieceType.Elephant ||
        this.v.piece.type === PieceType.Chariot ||
        this.v.piece.type === PieceType.Cannon ||
        this.v.piece.type === PieceType.Horse;
      const at = root.position.clone();
      at.y = big ? 0.55 : 0.42;
      this.owner.burstAt(
        at,
        BURST_COLORS[this.v.piece.side],
        big ? CHOREO_TUNE.burstLarge : CHOREO_TUNE.burstSmall,
        CHOREO_TUNE.burstSpeed,
      );
    }

    // sink + hide handled by the choreographer's aftermath list
    if (t >= CHOREO_TUNE.hideAfterS) {
      this.victimGone = true;
      this.owner.scheduleHide(this.v);
    }
  }

  /** chariot / trebuchet victims: authored procedural keel-over */
  private machineCollapse(t: number): void {
    const dur = CAPTURE_TIMING.collapse;
    const k = Math.min(1, t / dur);
    // accelerating fall with one small settle bounce
    const fall = k < 0.72 ? (k / 0.72) * (k / 0.72) : 1 - 0.08 * Math.sin(((k - 0.72) / 0.28) * Math.PI);
    const root = this.v.built.root;
    if (this.v.piece.type === PieceType.Chariot) {
      // cab pitches over a shattering wheel — tilt + drop, wheel bone tips
      root.rotation.z = 0.52 * fall;
      root.rotation.x = -0.16 * fall;
      root.position.y = -0.2 * fall;
      const wheel = this.v.built.mount?.wheelL;
      if (wheel) wheel.rotation.z = 0.85 * fall;
    } else {
      // trebuchet frame keels over backward
      root.rotation.x = -0.78 * fall;
      root.rotation.z = 0.1 * fall;
      root.position.y = -0.16 * fall;
    }
  }

  /** immediate teardown (setPieces / scrub restart) — resolves the promise */
  cancel(): void {
    if (this.done) return;
    this.done = true;
    this.setLoop(false);
    if (this.stone) this.stone.done = true;
    if (!this.resolved) {
      this.resolved = true;
      // logical landing so the board state stays coherent
      this.u.piece.x = this.toX;
      this.u.piece.y = this.toY;
      this.resolve();
    }
  }
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

// ---------------------------------------------------------------------------
// choreographer
// ---------------------------------------------------------------------------

interface Aftermath {
  root: THREE.Object3D;
  t: number;
  y0: number;
}

export class Choreographer {
  private seqs: CaptureSequence[] = [];
  private stones: Stone[] = [];
  private aftermath: Aftermath[] = [];
  private flash = new ContactFlash();
  private holdRawLeft = 0;
  private savedTimeScale: number | null = null;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly particles: PigmentBurstSystem,
  ) {
    parent.add(this.flash.mesh);
  }

  get active(): boolean {
    return this.seqs.some((s) => !s.done);
  }

  /** the most recently started sequence (scrubCapture) */
  get current(): CaptureSequence | null {
    return this.seqs.length ? this.seqs[this.seqs.length - 1] : null;
  }

  startCapture(u: ChoreoUnit, v: ChoreoUnit, toX: number, toY: number): Promise<void> {
    return new Promise<void>((resolve) => {
      this.seqs.push(new CaptureSequence(u, v, toX, toY, this, resolve));
    });
  }

  /**
   * Advance the choreography; returns the dt the rest of the unit world
   * (mixers, movers, particles) must advance by — the beat-2 hold funnels
   * through here in deterministic mode.
   */
  tick(dt: number): number {
    if (dt <= 0) {
      return dt;
    }
    const det = clock.deterministic;
    const raw = det ? dt : clock.timeScale > 0 ? dt / clock.timeScale : dt;
    let eff = dt;
    if (this.holdRawLeft > 0) {
      if (det) eff = dt * CHOREO_TUNE.holdScale;
      this.holdRawLeft -= raw;
      if (this.holdRawLeft <= 0) this.endHold();
    }

    for (const s of this.seqs) s.update(eff, raw);
    this.seqs = this.seqs.filter((s) => !s.done);

    // stones (ballistic arc with spin)
    for (let i = this.stones.length - 1; i >= 0; i--) {
      const st = this.stones[i];
      if (!st.done) {
        st.prevPos.copy(st.mesh.position);
        st.t += eff;
        const u = Math.min(1, st.t / st.dur);
        st.mesh.position.copy(st.from).lerp(st.to, u);
        st.mesh.position.y += st.apex * 4 * u * (1 - u);
        st.mesh.rotation.x += st.spin.x * eff;
        st.mesh.rotation.z += st.spin.z * eff;
        // pigment-streak trail along the velocity — makes the arc read at
        // the wide OTS framing (the stone alone is a handful of pixels)
        st.trailAcc += eff;
        if (st.trailAcc >= CHOREO_TUNE.treb.trailEveryS && st.t > 0.04) {
          st.trailAcc = 0;
          _v1.copy(st.prevPos).sub(st.mesh.position); // opposite of travel
          if (_v1.lengthSq() > 1e-8) {
            this.particles.burst(st.mesh.position, STONE_COLORS, {
              count: 1,
              dir: _v1.normalize(),
              spread: 0.12,
              speed: 0.22,
            });
          }
        }
        if (u >= 1) {
          st.done = true;
          st.onLand();
        }
      }
      if (st.done) {
        this.parent.remove(st.mesh);
        st.mesh.geometry.dispose();
        this.stones.splice(i, 1);
      }
    }

    // corpse sink + hide
    for (let i = this.aftermath.length - 1; i >= 0; i--) {
      const a = this.aftermath[i];
      a.t += eff;
      const k = Math.min(1, a.t / CHOREO_TUNE.sinkS);
      a.root.position.y = a.y0 - 0.8 * k * k;
      if (k >= 1) {
        a.root.visible = false;
        this.aftermath.splice(i, 1);
      }
    }

    this.flash.update(raw);
    return eff;
  }

  beginHold(): void {
    this.holdRawLeft = CAPTURE_TIMING.contactHold;
    if (!clock.deterministic) {
      this.savedTimeScale = clock.timeScale;
      clock.timeScale = CHOREO_TUNE.holdScale;
    }
  }

  private endHold(): void {
    this.holdRawLeft = 0;
    if (this.savedTimeScale !== null) {
      clock.timeScale = this.savedTimeScale;
      this.savedTimeScale = null;
    }
  }

  flashNow(): void {
    this.flash.trigger();
  }

  burstAt(at: THREE.Vector3, colors: number[], count: number, speed: number): void {
    this.particles.burst(at, colors, {
      count,
      dir: UP,
      spread: 0.55,
      speed,
    });
  }

  spawnStone(
    from: THREE.Vector3,
    to: THREE.Vector3,
    apex: number,
    dur: number,
    onLand: () => void,
  ): Stone {
    const mesh = makeStoneMesh();
    mesh.position.copy(from);
    this.parent.add(mesh);
    const st: Stone = {
      mesh,
      from: from.clone(),
      to: to.clone(),
      apex,
      t: 0,
      dur,
      spin: new THREE.Vector3(9, 0, 5.5),
      onLand,
      done: false,
      trailAcc: 0,
      prevPos: from.clone(),
    };
    this.stones.push(st);
    return st;
  }

  scheduleHide(v: ChoreoUnit): void {
    this.aftermath.push({ root: v.built.root, t: 0, y0: v.built.root.position.y });
  }

  /** hard reset (setPieces / scrub restart) — never leaves promises hanging */
  cancelAll(): void {
    for (const s of this.seqs) s.cancel();
    this.seqs = [];
    for (const st of this.stones) {
      this.parent.remove(st.mesh);
      st.mesh.geometry.dispose();
    }
    this.stones = [];
    this.aftermath = [];
    this.flash.off();
    this.endHold();
  }

  /** debug probe for the capture harness */
  debugState(): Record<string, unknown> {
    const s = this.current;
    return {
      active: this.active,
      holding: this.holdRawLeft > 0,
      rawElapsed: s?.rawElapsed ?? -1,
      beat1RawS: s?.beat1RawS ?? -1,
      stones: this.stones.length,
    };
  }
}

const UP = new THREE.Vector3(0, 1, 0);
