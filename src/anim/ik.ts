/**
 * Analytic two-bone IK + post-mixer controllers.
 *
 * solveTwoBone works as a CORRECTION on top of the mixer's pose: it rotates
 * joint `a` then joint `b` (direct parent chain a → b → end assumed, as in
 * thigh→shin→foot / upperArm→forearm→hand) so `end` lands on a world
 * target, preserving the authored twist. Stable at the edge of reach: the
 * target distance is clamped to maxReachFrac (default 0.99) of the chain
 * length so the elbow/knee never snaps straight (no pops).
 *
 * FootPlantController — zero foot slide: during each stance window baked
 * into clip.userData.stanceWindows (seconds, keyed by foot bone name), the
 * foot's world position is pinned to the plant point captured at stance
 * entry, blending in/out at window edges.
 *
 * HandOnPropController — hands never detach from weapon hafts: after the
 * mixer runs, listed hands are IK'd onto grip offsets in the prop bone's
 * local space.
 */
import * as THREE from 'three';

export interface TwoBoneOpts {
  /** clamp target distance below full extension (default true) */
  clampReach?: boolean;
  /** fraction of l1+l2 treated as full reach (default 0.99) */
  maxReachFrac?: number;
  /** 0..1 blend of the correction (default 1) */
  weight?: number;
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _pE = new THREE.Vector3();
const _t = new THREE.Vector3();
const _tn = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _bendDir = new THREE.Vector3();
const _pBdes = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qAw = new THREE.Quaternion();
const _qBw = new THREE.Quaternion();
const _qPar = new THREE.Quaternion();
const _qNew = new THREE.Quaternion();

/**
 * @param a upper joint (e.g. thigh) — direct parent of b
 * @param b mid joint (e.g. shin) — direct parent of end
 * @param end effector (e.g. foot)
 * @param targetWorld desired world position of `end`'s origin
 * @param poleHintWorld world point the mid joint bends toward
 */
export function solveTwoBone(
  a: THREE.Object3D,
  b: THREE.Object3D,
  end: THREE.Object3D,
  targetWorld: THREE.Vector3,
  poleHintWorld: THREE.Vector3,
  opts: TwoBoneOpts = {},
): void {
  const clampReach = opts.clampReach !== false;
  const maxFrac = opts.maxReachFrac ?? 0.99;
  const weight = opts.weight ?? 1;
  if (weight <= 0) return;

  a.updateWorldMatrix(true, false);
  b.updateWorldMatrix(false, false);
  end.updateWorldMatrix(false, false);
  _pA.setFromMatrixPosition(a.matrixWorld);
  _pB.setFromMatrixPosition(b.matrixWorld);
  _pE.setFromMatrixPosition(end.matrixWorld);

  const l1 = _pA.distanceTo(_pB);
  const l2 = _pB.distanceTo(_pE);
  if (l1 < 1e-6 || l2 < 1e-6) return;

  _t.copy(targetWorld).sub(_pA);
  let d = _t.length();
  if (d < 1e-6) return;
  const minD = Math.abs(l1 - l2) * 1.02 + 1e-4;
  const maxD = (l1 + l2) * (clampReach ? maxFrac : 1);
  d = Math.min(Math.max(d, minD), maxD);
  _tn.copy(_t).normalize();

  // bend direction: component of (pole - pA) perpendicular to target dir
  _pole.copy(poleHintWorld).sub(_pA);
  _bendDir.copy(_pole).addScaledVector(_tn, -_pole.dot(_tn));
  if (_bendDir.lengthSq() < 1e-8) {
    // degenerate pole: fall back to current bend plane, then any perpendicular
    _bendDir.copy(_pB).sub(_pA).addScaledVector(_tn, -_v1.copy(_pB).sub(_pA).dot(_tn));
    if (_bendDir.lengthSq() < 1e-8) {
      _bendDir.set(_tn.y, _tn.z, _tn.x).cross(_tn);
    }
  }
  _bendDir.normalize();

  // law of cosines — where the mid joint must sit
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _pBdes.copy(_pA).addScaledVector(_tn, cosA * l1).addScaledVector(_bendDir, sinA * l1);

  // rotate a: current a→b direction onto desired
  _v1.copy(_pB).sub(_pA).normalize();
  _v2.copy(_pBdes).sub(_pA).normalize();
  _q1.setFromUnitVectors(_v1, _v2);
  if (weight < 1) _q1.slerp(_qNew.identity(), 1 - weight);

  a.getWorldQuaternion(_qAw);
  if (a.parent) a.parent.getWorldQuaternion(_qPar);
  else _qPar.identity();
  _qNew.copy(_q1).multiply(_qAw); // new world quat of a
  a.quaternion.copy(_qPar).invert().multiply(_qNew);

  // end position after a's rotation (rigid rotation of the chain about pA)
  _v1.copy(_pE).sub(_pA).applyQuaternion(_q1);
  const pE2 = _v1.add(_pA);
  const pB2 = weight < 1 ? _pB.lerp(_pBdes, weight) : _pBdes;

  // rotate b: current b→end onto b→target
  _v2.copy(pE2).sub(pB2).normalize();
  const toTarget = _pole.copy(_pA).addScaledVector(_tn, 0); // reuse _pole as scratch
  toTarget.copy(targetWorld).sub(pB2).normalize();
  _q2.setFromUnitVectors(_v2, toTarget);
  if (weight < 1) _q2.slerp(_qNew.identity(), 1 - weight);

  // getWorldQuaternion refreshes matrixWorld, so this ALREADY includes a's
  // correction applied above — do not premultiply _q1 again
  b.getWorldQuaternion(_qBw);
  _qNew.copy(_q2).multiply(_qBw);
  // b's parent is a → parent world quat = a's new world quat
  a.getWorldQuaternion(_qPar);
  b.quaternion.copy(_qPar).invert().multiply(_qNew);
  b.updateWorldMatrix(false, false);
  end.updateWorldMatrix(false, false);
}

// ---------------------------------------------------------------------------
// FootPlantController
// ---------------------------------------------------------------------------

export interface FootChain {
  /** upper joint (thigh / leg1) */
  a: THREE.Object3D;
  /** mid joint (shin / leg2) */
  b: THREE.Object3D;
  /** foot bone — its name must match a stanceWindows key */
  foot: THREE.Object3D;
  /** bend direction in the unit root's local space (default +Z = forward) */
  poleLocal?: THREE.Vector3;
  /** reach clamp override (columnar quadruped legs need ~0.999) */
  maxReachFrac?: number;
}

interface FootState {
  planted: boolean;
  plant: THREE.Vector3;
  weight: number;
}

type Windows = Record<string, [number, number][]>;

const _target = new THREE.Vector3();
const _poleW = new THREE.Vector3();
const _rootQ = new THREE.Quaternion();

/**
 * Pin feet to their plant points during clip stance windows. Call apply()
 * every frame AFTER mixer.update() with the active clip + its local time.
 */
export class FootPlantController {
  private states: FootState[];
  /** blend margin at window edges, seconds */
  blendS = 0.09;

  constructor(
    private readonly unitRoot: THREE.Object3D,
    private readonly feet: FootChain[],
  ) {
    this.states = feet.map(() => ({ planted: false, plant: new THREE.Vector3(), weight: 0 }));
  }

  /** drop all plants (unit teleported / clip switched) */
  reset(): void {
    for (const s of this.states) {
      s.planted = false;
      s.weight = 0;
    }
  }

  /** verification probe: per-foot pin state + world error vs plant point */
  debugState(): { foot: string; planted: boolean; weight: number; errMm: number }[] {
    return this.feet.map((chain, i) => {
      const st = this.states[i];
      let errMm = 0;
      if (st.planted) {
        chain.foot.updateWorldMatrix(true, false);
        _target.setFromMatrixPosition(chain.foot.matrixWorld);
        errMm = _target.distanceTo(st.plant) * 2700; // 1 wu ≈ 2.7 m
      }
      return { foot: chain.foot.name, planted: st.planted, weight: st.weight, errMm };
    });
  }

  /** merged in-window weight at time t (handles windows split across the loop seam) */
  private windowWeight(windows: [number, number][], t: number, duration: number): number {
    let w = 0;
    // merge seam: window ending at duration + window starting at 0 are one stance
    const eps = 1e-3;
    const spans: [number, number][] = [];
    let head: [number, number] | null = null;
    let tail: [number, number] | null = null;
    for (const [s, e] of windows) {
      if (s <= eps) head = [s, e];
      else if (e >= duration - eps) tail = [s, e];
      else spans.push([s, e]);
    }
    if (head && tail) spans.push([tail[0], head[1] + duration]);
    else {
      if (head) spans.push(head);
      if (tail) spans.push(tail);
    }
    for (const [s, e] of spans) {
      for (const u of [t, t + duration]) {
        if (u >= s && u <= e) {
          const inW = Math.min((u - s) / this.blendS, (e - u) / this.blendS, 1);
          w = Math.max(w, Math.min(1, Math.max(0, inW)));
        }
      }
    }
    return w;
  }

  apply(clip: THREE.AnimationClip | null, time: number): void {
    const windows = (clip?.userData as { stanceWindows?: Windows } | undefined)?.stanceWindows;
    if (!windows || !clip) {
      for (const s of this.states) {
        s.planted = false;
        s.weight = 0;
      }
      return;
    }
    const dur = clip.duration;
    const t = ((time % dur) + dur) % dur;
    this.unitRoot.getWorldQuaternion(_rootQ);

    for (let i = 0; i < this.feet.length; i++) {
      const chain = this.feet[i];
      const st = this.states[i];
      const wins = windows[chain.foot.name];
      if (!wins) continue;
      const w = this.windowWeight(wins, t, dur);
      if (w <= 0) {
        st.planted = false;
        st.weight = 0;
        continue;
      }
      chain.foot.updateWorldMatrix(true, false);
      _target.setFromMatrixPosition(chain.foot.matrixWorld);
      if (!st.planted) {
        // stance entry: capture the plant point from the animated pose
        st.plant.copy(_target);
        st.planted = true;
      }
      st.weight = w;
      // blended target: animated position → plant point
      _target.lerp(st.plant, w);
      const pole = chain.poleLocal ?? FORWARD;
      _poleW.copy(pole).applyQuaternion(_rootQ);
      chain.a.updateWorldMatrix(true, false);
      _v1.setFromMatrixPosition(chain.a.matrixWorld);
      _poleW.multiplyScalar(1.5).add(_v1);
      solveTwoBone(chain.a, chain.b, chain.foot, _target, _poleW, {
        clampReach: true,
        maxReachFrac: chain.maxReachFrac,
      });
    }
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1);

// ---------------------------------------------------------------------------
// HandOnPropController
// ---------------------------------------------------------------------------

export interface HandGrip {
  /** shoulder joint (upperArm) */
  a: THREE.Object3D;
  /** elbow joint (forearm) */
  b: THREE.Object3D;
  hand: THREE.Object3D;
  /** the prop bone the hand grips */
  prop: THREE.Object3D;
  /** grip point in the prop bone's local space */
  gripOffset: THREE.Vector3;
  /** elbow bend hint in unit-root local space (default down-back) */
  poleLocal?: THREE.Vector3;
}

const ELBOW_POLE = new THREE.Vector3(0, -0.6, -1).normalize();

/** Solve hands onto weapon-haft grip points every frame after the mixer. */
export class HandOnPropController {
  constructor(
    private readonly unitRoot: THREE.Object3D,
    private readonly grips: HandGrip[],
  ) {}

  apply(weight = 1): void {
    if (weight <= 0) return;
    this.unitRoot.getWorldQuaternion(_rootQ);
    for (const g of this.grips) {
      g.prop.updateWorldMatrix(true, false);
      _target.copy(g.gripOffset).applyMatrix4(g.prop.matrixWorld);
      const pole = g.poleLocal ?? ELBOW_POLE;
      _poleW.copy(pole).applyQuaternion(_rootQ);
      g.a.updateWorldMatrix(true, false);
      _v1.setFromMatrixPosition(g.a.matrixWorld);
      _poleW.add(_v1);
      solveTwoBone(g.a, g.b, g.hand, _target, _poleW, { clampReach: true, weight });
    }
  }
}
