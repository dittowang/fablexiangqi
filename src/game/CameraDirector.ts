/**
 * CameraDirector — the event-cut language for combat. Reacts to bus events
 * only (never called by game logic) and drives the CameraRig through the
 * structural CameraHandle in fxHooks — every move is a damped spring, no
 * hard cuts anywhere.
 *
 *  capture:beat 2 → over-the-shoulder cut behind the attacker toward the
 *    victim (side picked by attacker army), input locked, plus a short
 *    push-in accent (CAPTURE_TIMING.cameraPush).
 *  capture:beat 3 → the input lock lifts; the framing holds.
 *  move:animEnd   → the OTS cut releases (popPose — the return arc is the
 *    spring, never a hard cut).
 *  check          → fast push toward the threatened general (~0.5 s focus +
 *    push-in, then popPose). QUEUE DISCIPLINE: the capture cut always wins —
 *    a check push never fires during a capture cut, and a capture cut
 *    cancels an in-flight check push before it frames.
 *
 * Instantiated by UnitManager (main.ts stays untouched); reads
 * fxHooks.cameraRig lazily because main registers the rig after the
 * UnitManager is constructed.
 */
import { CAPTURE_TIMING, UNIT_SCALE, boardToWorld, type UnitSizeKey } from '../core/config';
import { bus } from '../core/events';
import { fxHooks, type CameraHandle } from '../core/hooks';
import { PieceType, RED, sqX, sqY, type Piece } from '../core/types';

export const CAMERA_DIRECTOR_TUNE = {
  ots: {
    pitchDeg: 22,
    /** distance = base + perScale · max(attacker, victim) UNIT_SCALE */
    distanceBase: 2.5,
    distancePerScale: 1.5,
    /** azimuth offset off the attack axis — enough that the victim clears
     *  the attacker's silhouette instead of hiding behind it */
    sideDeg: 26,
    /** long attackers (chariot) need a wider swing or the cab hides the
     *  victim at pass-over */
    sideDegChariot: 50,
    targetY: 0.42,
    targetBias: 0.34,
    /** projectile captures: the attacker never travels, so the cut aims at
     *  the IMPACT POINT — a midpoint bias would shove the victim to the
     *  frame edge at the money frame */
    targetBiasCannon: 0.1,
    pushAmount: 0.24,
  },
  check: { durS: 0.5, pushAmount: 0.32 },
};

const TYPE_KEY: UnitSizeKey[] = ['general', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'];

export class CameraDirector {
  private captureRelease: (() => void) | null = null;
  /** >= 0 while a check push is holding, seconds elapsed */
  private checkT = -1;
  /** cannon capture in flight (beat 1 fired, contact pending) — the OTS cut
   *  LEADS the impact: it starts at fire time so the spring has the whole
   *  stone flight to converge instead of recentering after the flash */
  private pendingCannon: { attacker: Piece; victim: Piece } | null = null;

  constructor() {
    bus.on('capture:beat', ({ beat, attacker, victim }) => this.onBeat(beat, attacker, victim));
    bus.on('move:animEnd', () => this.releaseCapture());
    bus.on('game:new', () => {
      this.releaseCapture();
      this.cancelCheck();
      this.pendingCannon = null;
    });
    bus.on('check', ({ generalSquare }) => this.onCheck(generalSquare));
    bus.on('cannon:fire', () => this.onCannonFire());
    fxHooks.updaters.add(this.update);
  }

  private rig(): CameraHandle | undefined {
    return fxHooks.cameraRig;
  }

  private onBeat(beat: 1 | 2 | 3, attacker: Piece, victim: Piece): void {
    const rig = this.rig();
    if (!rig) return;
    if (beat === 1) {
      // fresh capture: clear any stale framing (scrub restarts, back-to-back)
      this.releaseCapture();
      this.cancelCheck();
      this.pendingCannon =
        attacker.type === PieceType.Cannon ? { attacker, victim } : null;
      return;
    }
    if (beat === 2) {
      this.cancelCheck(); // capture cut wins
      this.pendingCannon = null;
      // cannon cuts fire early (cannon:fire) — at contact only the push-in
      // accent lands on the already-settled framing
      if (!this.captureRelease) this.cutOTS(attacker, victim);
      rig.pushIn(CAMERA_DIRECTOR_TUNE.ots.pushAmount, CAPTURE_TIMING.cameraPush);
      return;
    }
    // beat 3: user input locked during beat 2 ONLY; the framing itself holds
    rig.setLocked(false);
  }

  /** the beat-2 over-the-shoulder cut (also fired early at cannon:fire) */
  private cutOTS(attacker: Piece, victim: Piece): void {
    const rig = this.rig();
    if (!rig) return;
    const O = CAMERA_DIRECTOR_TUNE.ots;
    const A = boardToWorld(attacker.x, attacker.y);
    const V = boardToWorld(victim.x, victim.y);
    let dx = A.x - V.x;
    let dz = A.z - V.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const side = attacker.type === PieceType.Chariot ? O.sideDegChariot : O.sideDeg;
    const az =
      (Math.atan2(dx, dz) * 180) / Math.PI + (attacker.side === RED ? side : -side);
    const bias = attacker.type === PieceType.Cannon ? O.targetBiasCannon : O.targetBias;
    const target = {
      x: V.x + (A.x - V.x) * bias,
      y: O.targetY,
      z: V.z + (A.z - V.z) * bias,
    };
    const scale = Math.max(UNIT_SCALE[TYPE_KEY[attacker.type]], UNIT_SCALE[TYPE_KEY[victim.type]]);
    const distance = O.distanceBase + O.distancePerScale * scale;
    this.captureRelease = rig.cutTo(
      { azimuthDeg: az, pitchDeg: O.pitchDeg, distance, target },
      { lock: true },
    );
  }

  /** projectile capture: lead the money shot — cut as the stone leaves */
  private onCannonFire(): void {
    if (!this.pendingCannon || this.captureRelease) return;
    const { attacker, victim } = this.pendingCannon;
    this.pendingCannon = null;
    this.cancelCheck();
    this.cutOTS(attacker, victim);
  }

  private releaseCapture(): void {
    if (!this.captureRelease) return;
    this.captureRelease();
    this.captureRelease = null;
  }

  private onCheck(generalSquare: number): void {
    const rig = this.rig();
    if (!rig) return;
    if (this.captureRelease) return; // capture cut wins — no fight
    this.cancelCheck();
    const g = boardToWorld(sqX(generalSquare), sqY(generalSquare));
    rig.pushPose();
    rig.focusOn({ x: g.x, y: 0.5, z: g.z });
    rig.pushIn(CAMERA_DIRECTOR_TUNE.check.pushAmount, CAMERA_DIRECTOR_TUNE.check.durS);
    this.checkT = 0;
  }

  private cancelCheck(): void {
    if (this.checkT < 0) return;
    this.checkT = -1;
    this.rig()?.popPose();
  }

  private update = (dt: number): void => {
    if (this.checkT >= 0) {
      this.checkT += dt;
      if (this.checkT >= CAMERA_DIRECTOR_TUNE.check.durS + 0.12) this.cancelCheck();
    }
  };
}
