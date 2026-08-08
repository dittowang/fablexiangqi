/**
 * Humanoid clip set — idle / walk-march / attack-thrust / hit / death /
 * victory, authored in normalized space on the shared rig bone names
 * (ARCHITECTURE.md). Rotation-driven so the same clips replay on any
 * proportions; the only translations are root/pelvis offsets scaled by the
 * subject's own leg length (root bob, lunge, collapse).
 *
 * Frame conventions (see clips.ts): +Z forward, +Y up, L bones at +X.
 * For down-hanging chains (legs/arms) NEGATIVE rot.x swings forward (+Z);
 * for up chains (spine/neck) POSITIVE rot.x leans forward.
 *
 * Tuning: every amplitude lives in HUMANOID_TUNE (motion critic: edit and
 * rebuild clips via the factory; nothing is hard-coded inside key math).
 */
import * as THREE from 'three';
import {
  buildClip,
  lagBones,
  mergePose,
  mirrorLR,
  toAdditive,
  type ClipRig,
  type ClipSpec,
  type Pose,
} from './clips';
import type { AnimState } from '../core/types';

export interface HumanoidMeasure {
  /** total figure height, world units */
  height: number;
  /** hip-to-ankle length, world units */
  legLen: number;
}

export interface WalkParams {
  /** steps per second (military march ~1.8–2.1) */
  strideHz: number;
  /** world units per single step */
  strideLen: number;
  /** 0..1.5 vertical weight-drop scale */
  bounce: number;
}

// march: measured, crisp, shortish steps — long strides also break flat-foot
// pinning (ankle pin must stay inside leg reach while the body passes over)
export const DEFAULT_WALK: WalkParams = { strideHz: 2.0, strideLen: 0.24, bounce: 1 };

/** All tunable amplitudes (radians / fractions). Exposed for the motion critic. */
export const HUMANOID_TUNE = {
  idle: {
    period: 3.4,
    breathRiseFrac: 0.012, // of height
    swayRot: 0.028,
    weaponSettle: 0.05,
  },
  walk: {
    stanceFrac: 0.62, // stance window fraction of cycle
    pinStart: 0.06, // foot-plant pin window (fraction of cycle after contact)
    pinEnd: 0.4, // release as the hip outruns leg reach (heel-rise takes over)
    kneeAbsorb: 0.34, // knee flex at weight drop
    swingKnee: 0.85, // knee flex mid-swing (march lift)
    armDamp: 0.55, // armor damping of arm counter-swing
    armBase: 0.32,
    weaponArmScale: 0.4, // weapon-carry arm swings less than the free arm
    kneeDrive: 0.42, // march swing-knee thigh lift
    pelvisYaw: 0.07,
    pelvisRoll: 0.055,
    torsoCounter: 0.05,
    bobDownFrac: 0.05, // of legLen, heel-strike dip
    bobUpFrac: 0.028, // of legLen, vault rise
    lamellarBounce: 0.03, // spine2 bounce rot
    overlapLagS: 0.06, // head/spine2 follow-through lag
  },
  attack: {
    duration: 1.05,
    windupEnd: 0.38,
    strike: 0.5,
    recover: 0.72,
    coilTwist: 0.42,
    coilCrouchFrac: 0.11, // pelvis drop through the gather, of legLen
    lungeFrac: 0.24, // pelvis forward shift, of legLen
    thrustArm: -1.2,
  },
  // advisor: two-part parry → riposte (deflect pose, then jian thrust)
  attackParry: {
    duration: 1.3,
    parry: 0.26,
    windupEnd: 0.52,
    strike: 0.68,
    recover: 0.94,
  },
  // general: single decisive overhead cut, unhurried authority, cloak flare
  attackCut: {
    duration: 1.55,
    raise: 0.5,
    windupEnd: 0.72,
    strike: 0.88,
    recover: 1.16,
  },
  hit: {
    // compact ~0.32 s reaction: whip → half-step stagger → caught, then the
    // death clip chains straight off the stagger apex (choreography's
    // deathDelayHumanS) — no return-to-neutral tail, the clip clamps on a
    // slumped pose so a late death start never shows an upright hold
    duration: 0.6,
    recoil: 0.62,
    staggerFrac: 0.28, // pelvis back shift, of legLen — a real half-step
    armFling: 0.85, // arms thrown wide at the whip, rad
  },
  death: {
    duration: 1.45,
    buckleFrac: 0.55, // pelvis drop at knee buckle, of legLen
    floorFrac: 0.78, // pelvis drop when down, of legLen
    fallRotZ: 1.38, // side-collapse root roll
  },
  victory: {
    duration: 1.8,
    raise1: -2.2,
    raise2: -2.45,
    torsoLift: 0.16,
  },
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** relaxed guard base — weight settled, right hand on weapon haft */
function basePose(): Pose {
  return {
    pelvis: { rot: [0.02, 0.02, 0.018] },
    spine1: { rot: [0.045, -0.02, -0.012] },
    spine2: { rot: [0.05, -0.028, -0.014] },
    neck: { rot: [-0.05, 0.02, 0.0] },
    head: { rot: [-0.02, 0.035, 0.012] },
    clavL: { rot: [0, 0, 0.03] },
    clavR: { rot: [0, 0, -0.03] },
    upperArmL: { rot: [0.07, 0, 0.14] },
    forearmL: { rot: [-0.28, 0, 0] },
    handL: { rot: [-0.05, 0, 0] },
    upperArmR: { rot: [0.06, 0.05, -0.12] },
    forearmR: { rot: [-0.42, 0, 0] },
    handR: { rot: [-0.06, 0, 0] },
    thighL: { rot: [-0.03, 0.05, 0.012] },
    shinL: { rot: [0.07, 0, 0] },
    footL: { rot: [-0.04, 0, 0] },
    thighR: { rot: [0.04, -0.04, -0.012] },
    shinR: { rot: [0.09, 0, 0] },
    footR: { rot: [-0.05, 0, 0] },
  };
}

// ---------------------------------------------------------------------------
// idle
// ---------------------------------------------------------------------------

function idleSpec(m: HumanoidMeasure): ClipSpec {
  const T = HUMANOID_TUNE.idle.period;
  const rise = HUMANOID_TUNE.idle.breathRiseFrac * m.height;
  const sway = HUMANOID_TUNE.idle.swayRot;
  const ws = HUMANOID_TUNE.idle.weaponSettle;
  const b = basePose();
  // NOT a metronome: keys at uneven times, breath + micro weight shift +
  // weapon settle each peak at different moments.
  return {
    name: 'idle',
    duration: T,
    loop: true,
    keys: [
      { t: 0, pose: b },
      {
        t: 1.3,
        ease: 'easeInOut',
        pose: mergePose(b, {
          spine2: { rot: [0.036, -0.028, -0.014], pos: [0, rise, 0] },
          spine1: { rot: [0.052, -0.02, -0.012] },
          clavL: { rot: [0, 0, 0.05] },
          clavR: { rot: [0, 0, -0.05] },
          neck: { rot: [-0.058, 0.02, 0] },
          head: { rot: [-0.028, 0.02, 0.012] },
        }),
      },
      {
        t: 2.15,
        ease: 'easeInOut',
        pose: mergePose(b, {
          spine2: { rot: [0.052, -0.03, -0.02], pos: [0, rise * 0.25, 0] },
          pelvis: { rot: [0.02, 0.02 + sway * 0.4, 0.018 + sway * 0.5] },
          head: { rot: [-0.02, 0.055, 0.012] },
        }),
      },
      {
        t: 2.8,
        ease: 'easeOut',
        pose: mergePose(b, {
          // micro weapon settle — grip eases, haft nods once
          handR: { rot: [-0.06 - ws, 0, ws * 0.6] },
          forearmR: { rot: [-0.46, 0, 0] },
          prop: { rot: [ws * 0.5, 0, ws * 0.35] },
          spine2: { rot: [0.05, -0.028, -0.014], pos: [0, rise * 0.1, 0] },
          pelvis: { rot: [0.02, 0.014, 0.012] },
        }),
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// walk-march
// ---------------------------------------------------------------------------

function walkSpec(m: HumanoidMeasure, p: WalkParams): ClipSpec {
  const W = HUMANOID_TUNE.walk;
  const T = 2 / p.strideHz; // full cycle = 2 steps
  const amp = Math.asin(Math.min(0.85, p.strideLen / (2 * m.legLen)));
  const dipY = -W.bobDownFrac * m.legLen * p.bounce;
  const upY = W.bobUpFrac * m.legLen * p.bounce;
  const armF = -W.armBase * W.armDamp; // arm forward
  const armB = W.armBase * W.armDamp * 0.8; // arm back (damped shorter)
  const wep = W.weaponArmScale; // weapon (right) arm swings much less — spear stays quiet

  // key phases (fraction of cycle) — left contact at 0
  const contactL: Pose = mergePose(basePose(), {
    root: { pos: [0, dipY * 0.25, 0] },
    pelvis: { rot: [0.03, W.pelvisYaw, W.pelvisRoll * 0.4] },
    spine1: { rot: [0.09, -W.torsoCounter, 0] }, // march carries slightly forward
    spine2: { rot: [0.07 + W.lamellarBounce, -W.torsoCounter * 0.6, 0] },
    thighL: { rot: [-amp, 0.02, 0.01] },
    shinL: { rot: [0.08, 0, 0] },
    footL: { rot: [-0.28, 0, 0] }, // heel strike, toes up
    thighR: { rot: [amp * 0.92, -0.02, -0.01] },
    shinR: { rot: [0.3, 0, 0] },
    footR: { rot: [0.34, 0, 0] }, // toe-off behind
    upperArmL: { rot: [armB, 0, 0.14] },
    forearmL: { rot: [-0.18, 0, 0] },
    upperArmR: { rot: [armF * wep, 0, -0.14] },
    forearmR: { rot: [-0.4, 0, 0] },
  });
  const downL: Pose = mergePose(contactL, {
    root: { pos: [0, dipY, 0] }, // heel-strike weight drop
    pelvis: { rot: [0.035, W.pelvisYaw * 0.9, W.pelvisRoll] },
    thighL: { rot: [-amp * 0.9, 0.02, 0.01] },
    shinL: { rot: [W.kneeAbsorb, 0, 0] }, // knee absorbs
    footL: { rot: [0, 0, 0] }, // slap flat
    spine2: { rot: [0.05 + W.lamellarBounce * 1.6, -W.torsoCounter * 0.5, 0] },
  });
  const passL: Pose = mergePose(basePose(), {
    root: { pos: [0, dipY * 0.2, 0] },
    pelvis: { rot: [0.03, 0, -W.pelvisRoll * 0.7] }, // swing-side hip drops
    spine1: { rot: [0.08, 0, 0] },
    spine2: { rot: [0.06, 0, 0] },
    thighL: { rot: [0.02, 0.02, 0.01] }, // support upright
    shinL: { rot: [0.1, 0, 0] },
    footL: { rot: [-0.05, 0, 0] },
    thighR: { rot: [-W.kneeDrive, -0.02, -0.01] }, // march knee drives up through the pass
    shinR: { rot: [W.swingKnee, 0, 0] },
    footR: { rot: [-0.12, 0, 0] },
    upperArmL: { rot: [armB * 0.35, 0, 0.14] },
    upperArmR: { rot: [armF * 0.35 * wep, 0, -0.14] },
    forearmL: { rot: [-0.24, 0, 0] },
    forearmR: { rot: [-0.3, 0, 0] },
  });
  const upL: Pose = mergePose(passL, {
    root: { pos: [0, upY, 0] }, // vault over straight support
    thighL: { rot: [0.14, 0.02, 0.01] },
    shinL: { rot: [0.05, 0, 0] },
    footL: { rot: [0.12, 0, 0] },
    thighR: { rot: [-amp * 0.85, -0.02, -0.01] }, // swing reaching
    shinR: { rot: [0.4, 0, 0] },
    footR: { rot: [-0.2, 0, 0] },
  });

  const spec: ClipSpec = {
    name: 'walk',
    duration: T,
    loop: true,
    keys: [
      { t: 0, pose: contactL, ease: 'easeOut' },
      { t: 0.07 * T, pose: downL, ease: 'snapIn' }, // drop hits hard
      { t: 0.27 * T, pose: passL, ease: 'easeInOut' },
      { t: 0.36 * T, pose: upL, ease: 'easeOut' },
      { t: 0.5 * T, pose: mirrorLR(contactL), ease: 'easeOut' },
      { t: 0.57 * T, pose: mirrorLR(downL), ease: 'snapIn' },
      { t: 0.77 * T, pose: mirrorLR(passL), ease: 'easeInOut' },
      { t: 0.86 * T, pose: mirrorLR(upL), ease: 'easeOut' },
    ],
    // pin only the flat-foot span: after heel-strike settles, before heel-rise
    stanceWindows: {
      footL: [[W.pinStart * T, W.pinEnd * T]],
      footR: [[(0.5 + W.pinStart) * T, (0.5 + W.pinEnd) * T]],
    },
    userData: { travel: { cycleDist: 2 * p.strideLen, cycleT: T } },
  };
  return spec;
}

// ---------------------------------------------------------------------------
// attack-thrust
// ---------------------------------------------------------------------------

function attackSpec(m: HumanoidMeasure): ClipSpec {
  const A = HUMANOID_TUNE.attack;
  const b = basePose();
  const coil: Pose = mergePose(b, {
    // BIG-silhouette gather (reads at the wide staging camera): deep crouch
    // back, torso wound hard, spear arm cocked HIGH behind the shoulder,
    // front knee lifted for the plant — not a wrist-only tell
    pelvis: {
      rot: [0.06, A.coilTwist * 0.9, 0.03],
      pos: [0, -A.coilCrouchFrac * m.legLen, -0.16 * m.legLen],
    },
    spine1: { rot: [-0.1, A.coilTwist * 1.15, -0.04] },
    spine2: { rot: [-0.14, A.coilTwist, -0.04] },
    neck: { rot: [-0.02, -A.coilTwist * 0.6, 0] },
    head: { rot: [0.04, -A.coilTwist * 1.1, 0] }, // eyes stay on target
    thighL: { rot: [-0.55, 0.06, 0.02] }, // front knee lifts — step tell
    shinL: { rot: [0.9, 0, 0] },
    footL: { rot: [-0.25, 0, 0] },
    thighR: { rot: [0.22, -0.06, -0.03] }, // rear leg loads under the crouch
    shinR: { rot: [0.45, 0, 0] },
    clavR: { rot: [0, 0, -0.12] },
    upperArmR: { rot: [0.85, 0.15, -0.55] }, // elbow drawn high behind
    forearmR: { rot: [-1.55, 0, 0] }, // hand couched at the ribs
    handR: { rot: [-0.15, 0, 0] },
    prop: { rot: [2.4, 0, 0] }, // haft rotates in grip: couched level, tip at the target
    upperArmL: { rot: [-0.75, 0, 0.5] }, // lead hand thrown forward-up
    forearmL: { rot: [-0.6, 0, 0] },
  });
  const strike: Pose = mergePose(b, {
    pelvis: { rot: [0.06, -0.12, 0], pos: [0, -0.05 * m.legLen, A.lungeFrac * m.legLen] },
    spine1: { rot: [0.2, -0.16, 0] },
    spine2: { rot: [0.16, -0.1, 0] },
    head: { rot: [-0.1, 0.02, 0] },
    thighL: { rot: [-0.6, 0.03, 0.01] }, // deep front lunge
    shinL: { rot: [0.55, 0, 0] },
    footL: { rot: [0.05, 0, 0] },
    thighR: { rot: [0.5, -0.03, -0.02] }, // drive leg extended
    shinR: { rot: [0.12, 0, 0] },
    footR: { rot: [0.4, 0, 0] },
    upperArmR: { rot: [A.thrustArm, 0.05, 0.05] }, // full thrust
    forearmR: { rot: [-0.08, 0, 0] },
    handR: { rot: [0.05, 0, 0] },
    prop: { rot: [2.78, 0, 0] }, // shaft horizontal, TIP leads the lunge
    upperArmL: { rot: [0.25, 0, 0.3] }, // lead arm sweeps clear
    forearmL: { rot: [-0.6, 0, 0] },
  });
  const recoverP: Pose = mergePose(b, {
    pelvis: { rot: [0.03, 0.05, 0.01], pos: [0, -0.02 * m.legLen, 0.04 * m.legLen] },
    spine1: { rot: [0.09, 0.06, 0] },
    spine2: { rot: [0.07, 0.04, 0] },
    thighL: { rot: [-0.3, 0.04, 0.01] },
    shinL: { rot: [0.3, 0, 0] },
    thighR: { rot: [0.25, -0.03, -0.01] },
    shinR: { rot: [0.2, 0, 0] },
    upperArmR: { rot: [-0.4, 0.05, -0.1] },
    forearmR: { rot: [-0.5, 0, 0] },
    prop: { rot: [1.1, 0, 0] }, // haft swinging back toward carry
  });
  // non-loop clips hold a channel's FIRST key backward to t=0 — every
  // animated channel needs an explicit start key
  const start = mergePose(b, { pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] }, prop: { rot: [0.05, 0, 0] } });
  return {
    name: 'attack',
    duration: A.duration,
    loop: false,
    keys: [
      { t: 0, pose: start },
      // easeOut: the snatch-back starts moving IMMEDIATELY, then settles
      // into the full coil — anticipation reads through the whole windup
      { t: A.windupEnd, pose: coil, ease: 'easeOut' },
      { t: A.strike, pose: strike, ease: 'snapIn' }, // explosive lunge, peak speed at contact
      { t: A.strike + 0.045, pose: strike }, // contact hold (~3f)
      { t: A.recover, pose: recoverP, ease: 'easeOut' },
      { t: A.duration, pose: start, ease: 'easeInOut' },
    ],
    markers: { windupEnd: A.windupEnd, strike: A.strike, recover: A.recover },
  };
}

// ---------------------------------------------------------------------------
// attack: advisor parry → riposte
// ---------------------------------------------------------------------------

function parrySpec(m: HumanoidMeasure): ClipSpec {
  const A = HUMANOID_TUNE.attackParry;
  const b = basePose();
  const parry: Pose = mergePose(b, {
    // sharp cross-body deflect: lead arm SWEEPS high across, weight drops
    // hard onto the back leg — a full-body flinch-and-catch, not a wrist tell
    pelvis: { rot: [0.05, -0.24, 0.03], pos: [0, -0.1 * m.legLen, -0.14 * m.legLen] },
    spine1: { rot: [-0.1, -0.34, -0.05] },
    spine2: { rot: [-0.14, -0.38, -0.06] },
    head: { rot: [0, 0.32, 0.03] }, // eyes stay downrange
    clavL: { rot: [0, 0, 0.14] },
    upperArmL: { rot: [-1.35, 0.2, -0.55] }, // deflecting sweep up across the body
    forearmL: { rot: [-1.15, 0.35, 0] },
    upperArmR: { rot: [0.45, 0.05, -0.35] },
    forearmR: { rot: [-1.0, 0, 0] },
    thighL: { rot: [-0.42, 0.06, 0.02] }, // front foot lifts off the deflect
    shinL: { rot: [0.65, 0, 0] },
    footL: { rot: [-0.2, 0, 0] },
    thighR: { rot: [0.3, -0.06, -0.03] },
    shinR: { rot: [0.5, 0, 0] },
  });
  const coil: Pose = mergePose(b, {
    // gather behind the parry: torso winds hard, right hand drawn high back
    pelvis: { rot: [0.05, 0.32, 0.03], pos: [0, -0.1 * m.legLen, -0.13 * m.legLen] },
    spine1: { rot: [-0.08, 0.38, -0.03] },
    spine2: { rot: [-0.11, 0.34, -0.03] },
    head: { rot: [0.03, -0.36, 0] },
    upperArmL: { rot: [-0.6, 0, -0.2] }, // lead hand keeps the line
    forearmL: { rot: [-0.7, 0.25, 0] },
    clavR: { rot: [0, 0, -0.12] },
    upperArmR: { rot: [0.8, 0.15, -0.5] }, // drawn high behind the shoulder
    forearmR: { rot: [-1.55, 0, 0] },
    prop: { rot: [2.35, 0, 0] },
    thighL: { rot: [-0.5, 0.06, 0.02] }, // front knee lifts for the riposte step
    shinL: { rot: [0.8, 0, 0] },
    footL: { rot: [-0.22, 0, 0] },
    thighR: { rot: [0.24, -0.06, -0.03] },
    shinR: { rot: [0.45, 0, 0] },
  });
  const strike: Pose = mergePose(b, {
    // riposte: compact straight thrust, shorter lunge than the soldier
    pelvis: { rot: [0.05, -0.1, 0], pos: [0, -0.045 * m.legLen, 0.18 * m.legLen] },
    spine1: { rot: [0.17, -0.14, 0] },
    spine2: { rot: [0.14, -0.08, 0] },
    head: { rot: [-0.08, 0, 0] },
    thighL: { rot: [-0.5, 0.03, 0.01] },
    shinL: { rot: [0.48, 0, 0] },
    footL: { rot: [0.04, 0, 0] },
    thighR: { rot: [0.42, -0.03, -0.02] },
    shinR: { rot: [0.14, 0, 0] },
    footR: { rot: [0.36, 0, 0] },
    upperArmR: { rot: [-1.28, 0.05, 0.05] },
    forearmR: { rot: [-0.06, 0, 0] },
    handR: { rot: [0.04, 0, 0] },
    prop: { rot: [2.8, 0, 0] },
    upperArmL: { rot: [0.2, 0, 0.32] }, // lead arm sweeps clear
    forearmL: { rot: [-0.55, 0, 0] },
  });
  const recoverP: Pose = mergePose(b, {
    pelvis: { rot: [0.03, 0.04, 0.01], pos: [0, -0.02 * m.legLen, 0.03 * m.legLen] },
    spine1: { rot: [0.08, 0.05, 0] },
    upperArmR: { rot: [-0.35, 0.05, -0.1] },
    forearmR: { rot: [-0.55, 0, 0] },
    prop: { rot: [1.0, 0, 0] },
    thighL: { rot: [-0.26, 0.04, 0.01] },
    shinL: { rot: [0.28, 0, 0] },
    thighR: { rot: [0.22, -0.03, -0.01] },
    shinR: { rot: [0.2, 0, 0] },
  });
  const start = mergePose(b, { pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] }, prop: { rot: [0.05, 0, 0] } });
  return {
    name: 'attack',
    duration: A.duration,
    loop: false,
    keys: [
      { t: 0, pose: start },
      { t: A.parry, pose: parry, ease: 'snapOut' }, // the deflect is instant
      { t: A.windupEnd, pose: coil, ease: 'easeInOut' },
      { t: A.strike, pose: strike, ease: 'snapIn' },
      { t: A.strike + 0.045, pose: strike },
      { t: A.recover, pose: recoverP, ease: 'easeOut' },
      { t: A.duration, pose: start, ease: 'easeInOut' },
    ],
    markers: { windupEnd: A.windupEnd, strike: A.strike, recover: A.recover },
  };
}

// ---------------------------------------------------------------------------
// attack: general overhead cut
// ---------------------------------------------------------------------------

function cutSpec(m: HumanoidMeasure): ClipSpec {
  const A = HUMANOID_TUNE.attackCut;
  const b = basePose();
  const raise: Pose = mergePose(b, {
    // slow, tall raise — the blade climbs overhead, cloak lifts with the spine
    pelvis: { rot: [-0.02, 0.06, 0.01], pos: [0, 0.01 * m.legLen, -0.04 * m.legLen] },
    spine1: { rot: [-0.14, 0.1, 0] },
    spine2: { rot: [-0.18, 0.1, -0.02] },
    neck: { rot: [-0.08, 0, 0] },
    head: { rot: [-0.1, 0.02, 0] },
    clavR: { rot: [0, 0, -0.14] },
    upperArmR: { rot: [-2.35, 0.12, 0.1] },
    forearmR: { rot: [-0.42, 0, 0] },
    handR: { rot: [-0.1, 0, 0] },
    prop: { rot: [2.3, 0, 0.05] }, // blade re-rotates in grip: edge forward, tip high
    upperArmL: { rot: [-0.2, 0, 0.4] },
    forearmL: { rot: [-0.5, 0, 0] },
    thighL: { rot: [-0.1, 0.05, 0.01] },
    shinL: { rot: [0.12, 0, 0] },
    thighR: { rot: [0.08, -0.04, -0.01] },
    shinR: { rot: [0.14, 0, 0] },
  });
  const apex: Pose = mergePose(raise, {
    // micro-rise at the top — the pause of a man who is not hurried
    spine2: { rot: [-0.21, 0.08, -0.02], pos: [0, 0.008 * m.legLen, 0] },
    upperArmR: { rot: [-2.5, 0.12, 0.08] },
    prop: { rot: [2.45, 0, 0.05] },
  });
  const strike: Pose = mergePose(b, {
    // the cut: torso folds through, blade sweeps down-forward
    pelvis: { rot: [0.09, -0.06, 0], pos: [0, -0.06 * m.legLen, 0.14 * m.legLen] },
    spine1: { rot: [0.3, -0.08, 0] },
    spine2: { rot: [0.26, -0.06, 0.02] }, // cloak snaps forward with this
    neck: { rot: [0.04, 0, 0] },
    head: { rot: [-0.06, 0, 0] },
    clavR: { rot: [0, 0, -0.06] },
    upperArmR: { rot: [-0.42, -0.08, 0.02] },
    forearmR: { rot: [-0.1, 0, 0] },
    handR: { rot: [0.06, 0, 0] },
    prop: { rot: [1.15, 0, 0.02] }, // blade finishing low-forward
    upperArmL: { rot: [0.3, 0, 0.42] }, // off arm flares back for balance
    forearmL: { rot: [-0.4, 0, 0] },
    thighL: { rot: [-0.44, 0.03, 0.01] },
    shinL: { rot: [0.42, 0, 0] },
    footL: { rot: [0.03, 0, 0] },
    thighR: { rot: [0.38, -0.03, -0.02] },
    shinR: { rot: [0.12, 0, 0] },
    footR: { rot: [0.3, 0, 0] },
  });
  const recoverP: Pose = mergePose(b, {
    pelvis: { rot: [0.03, 0.02, 0.01], pos: [0, -0.015 * m.legLen, 0.03 * m.legLen] },
    spine1: { rot: [0.06, 0, 0] },
    spine2: { rot: [0.05, 0, 0] },
    upperArmR: { rot: [-0.25, 0, -0.05] },
    forearmR: { rot: [-0.6, 0, 0] },
    prop: { rot: [0.5, 0, 0] },
    thighL: { rot: [-0.2, 0.04, 0.01] },
    shinL: { rot: [0.24, 0, 0] },
    thighR: { rot: [0.18, -0.03, -0.01] },
    shinR: { rot: [0.16, 0, 0] },
  });
  const start = mergePose(b, { pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] }, prop: { rot: [0.05, 0, 0] } });
  return {
    name: 'attack',
    duration: A.duration,
    loop: false,
    keys: [
      { t: 0, pose: start },
      { t: A.raise, pose: raise, ease: 'easeInOut' }, // unhurried climb
      { t: A.windupEnd, pose: apex, ease: 'easeOut' },
      { t: A.strike, pose: strike, ease: 'snapIn' }, // one decisive cut
      { t: A.strike + 0.05, pose: strike },
      { t: A.recover, pose: recoverP, ease: 'easeOut' },
      { t: A.duration, pose: start, ease: 'easeInOut' },
    ],
    markers: { windupEnd: A.windupEnd, strike: A.strike, recover: A.recover },
  };
}

// ---------------------------------------------------------------------------
// hit
// ---------------------------------------------------------------------------

function hitSpec(m: HumanoidMeasure): ClipSpec {
  const H = HUMANOID_TUNE.hit;
  const fl = H.armFling;
  const b = basePose();
  const recoil: Pose = mergePose(b, {
    // torso WHIPS around the blow, head snaps hard, arms fling wide — must
    // read at the OTS distance, not just the wide staging camera
    head: { rot: [-H.recoil * 1.3, 0.1, 0.08] },
    neck: { rot: [-H.recoil * 0.85, 0.02, 0] },
    spine2: { rot: [-H.recoil, -0.09, 0.07] },
    spine1: { rot: [-H.recoil * 0.6, -0.05, 0.04] },
    pelvis: { rot: [0.08, 0.02, 0.02], pos: [0, -0.04 * m.legLen, -0.06 * m.legLen] },
    upperArmL: { rot: [-0.85, 0, fl] }, // arms jolt out wide
    upperArmR: { rot: [-0.7, 0, -fl] },
    forearmL: { rot: [-0.6, 0, 0] },
    forearmR: { rot: [-0.65, 0, 0] },
    prop: { rot: [0.7, 0, 0.45] }, // weapon knocked loose in the grip
  });
  const stagger: Pose = mergePose(b, {
    // half-step stagger back: rear knee lifts and reaches, arms still flung,
    // torso stays whipped — the reaction CARRIES instead of easing to rest
    head: { rot: [-H.recoil * 0.75, 0.12, 0.06] },
    spine2: { rot: [-H.recoil * 0.65, -0.08, 0.05] },
    spine1: { rot: [-H.recoil * 0.4, -0.05, 0.03] },
    pelvis: { rot: [0.06, 0.03, 0.02], pos: [0, -0.06 * m.legLen, -H.staggerFrac * m.legLen] },
    thighR: { rot: [0.55, -0.05, -0.03] }, // rear leg thrown back, reaching
    shinR: { rot: [0.75, 0, 0] },
    footR: { rot: [-0.3, 0, 0] },
    thighL: { rot: [-0.3, 0.05, 0.01] },
    shinL: { rot: [0.4, 0, 0] },
    upperArmL: { rot: [-0.7, 0, fl * 0.85] }, // fling carries through the step
    upperArmR: { rot: [-0.35, 0, -fl * 0.8] },
    forearmL: { rot: [-0.4, 0, 0] },
    forearmR: { rot: [-0.45, 0, 0] },
    prop: { rot: [0.85, 0, 0.5] },
  });
  const caught: Pose = mergePose(stagger, {
    pelvis: { rot: [0.1, 0.03, 0.03], pos: [0, -0.1 * m.legLen, -H.staggerFrac * 1.2 * m.legLen] },
    thighR: { rot: [0.4, -0.05, -0.03] },
    shinR: { rot: [0.45, 0, 0] },
    footR: { rot: [0, 0, 0] }, // back foot plants — weight caught, knees soft
    thighL: { rot: [-0.38, 0.05, 0.01] },
    shinL: { rot: [0.55, 0, 0] },
    spine2: { rot: [-H.recoil * 0.35, -0.06, 0.04] },
    head: { rot: [-H.recoil * 0.4, 0.08, 0.04] },
    upperArmL: { rot: [-0.45, 0, fl * 0.6] },
    upperArmR: { rot: [-0.2, 0, -fl * 0.55] },
  });
  // final key: a sagging slump, NOT neutral — the clip clamps here, so if
  // the death chain is ever late the victim keeps reading as struck
  const slump: Pose = mergePose(caught, {
    pelvis: { rot: [0.14, 0.03, 0.03], pos: [0, -0.14 * m.legLen, -H.staggerFrac * 1.2 * m.legLen] },
    spine1: { rot: [0.1, -0.03, 0.02] }, // torso begins to fold forward
    spine2: { rot: [0.06, -0.04, 0.03] },
    head: { rot: [0.05, 0.06, 0.03] },
    upperArmL: { rot: [-0.2, 0, fl * 0.4] },
    upperArmR: { rot: [-0.05, 0, -fl * 0.35] },
  });
  const start = mergePose(b, { pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] } });
  return {
    name: 'hit',
    duration: H.duration,
    loop: false,
    keys: [
      { t: 0, pose: start },
      { t: 0.09, pose: recoil, ease: 'snapOut' }, // sharp — impact is instant
      { t: 0.2, pose: stagger, ease: 'easeOut' }, // half-step back
      { t: 0.3, pose: caught, ease: 'snapIn' }, // weight lands on back foot
      { t: H.duration, pose: slump, ease: 'easeOut' }, // sag — never upright
    ],
  };
}

// ---------------------------------------------------------------------------
// death
// ---------------------------------------------------------------------------

function deathSpec(m: HumanoidMeasure): ClipSpec {
  const D = HUMANOID_TUNE.death;
  const b = basePose();
  const flinch: Pose = mergePose(b, {
    spine2: { rot: [-0.16, -0.04, 0.03] },
    head: { rot: [-0.24, 0.05, 0.04] },
    upperArmL: { rot: [-0.2, 0, 0.3] },
    pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] }, // still standing tall here
  });
  const buckle: Pose = mergePose(b, {
    pelvis: { rot: [0.15, 0.03, 0.04], pos: [0, -D.buckleFrac * m.legLen, -0.05 * m.legLen] },
    spine1: { rot: [0.3, 0.02, 0.03] },
    spine2: { rot: [0.28, 0, 0.02] },
    neck: { rot: [0.1, 0, 0] },
    head: { rot: [0.18, 0.04, 0.02] },
    thighL: { rot: [-0.85, 0.05, 0.02] }, // knees fold under
    shinL: { rot: [1.5, 0, 0] },
    footL: { rot: [0.5, 0, 0] },
    thighR: { rot: [-0.6, -0.04, -0.02] },
    shinR: { rot: [1.65, 0, 0] },
    footR: { rot: [0.6, 0, 0] },
    upperArmL: { rot: [0.1, 0, 0.2] }, // arms go slack
    forearmL: { rot: [-0.15, 0, 0] },
    upperArmR: { rot: [0.1, 0, -0.15] },
    forearmR: { rot: [-0.2, 0, 0] },
    prop: { rot: [0.3, 0, 0.2] }, // weapon droops in the slack grip
  });
  const folded: Pose = mergePose(buckle, {
    pelvis: { rot: [0.22, 0.05, 0.08], pos: [0, -(D.buckleFrac + 0.12) * m.legLen, -0.06 * m.legLen] },
    spine1: { rot: [0.52, 0.04, 0.05] },
    spine2: { rot: [0.45, 0.02, 0.04] },
    head: { rot: [0.32, 0.06, 0.03] },
  });
  const down: Pose = mergePose(folded, {
    root: { rot: [0, -0.22, D.fallRotZ] }, // topple to the left side
    pelvis: {
      rot: [0.18, 0.08, 0.1],
      pos: [0.02 * m.legLen, -D.floorFrac * m.legLen, -0.04 * m.legLen],
    },
    spine1: { rot: [0.34, 0.1, 0.08] }, // torso unrolls a little on impact
    spine2: { rot: [0.28, 0.08, 0.06] },
    neck: { rot: [0.05, 0.1, 0] },
    head: { rot: [0.1, 0.15, -0.05] },
    upperArmL: { rot: [-0.7, 0, 0.35] }, // top arm flops forward across the body
    forearmL: { rot: [-0.45, 0, 0] },
    upperArmR: { rot: [-0.2, 0, -0.5] },
    forearmR: { rot: [-0.35, 0, 0] },
    prop: { rot: [0.6, 0.1, 0.4] },
  });
  const settleUp: Pose = mergePose(down, {
    root: { rot: [0, -0.2, D.fallRotZ - 0.09] }, // tiny rebound off the ground
    pelvis: {
      rot: [0.18, 0.08, 0.1],
      pos: [0.02 * m.legLen, -(D.floorFrac - 0.045) * m.legLen, -0.04 * m.legLen],
    },
    upperArmL: { rot: [-0.82, 0, 0.4] }, // arm carried by the rebound
  });
  const rest: Pose = mergePose(down, {
    root: { rot: [0, -0.2, D.fallRotZ + 0.02] },
    pelvis: {
      rot: [0.18, 0.08, 0.1],
      pos: [0.02 * m.legLen, -(D.floorFrac + 0.015) * m.legLen, -0.04 * m.legLen],
    },
    head: { rot: [0.12, 0.18, -0.08] },
  });
  const start = mergePose(b, {
    root: { rot: [0, 0, 0] },
    pelvis: { rot: [0.02, 0.02, 0.018], pos: [0, 0, 0] },
    prop: { rot: [0, 0, 0] },
  });
  return {
    name: 'death',
    duration: D.duration,
    loop: false,
    keys: [
      { t: 0, pose: start },
      { t: 0.12, pose: flinch, ease: 'snapOut' },
      // root stays upright THROUGH the kneel — the topple only starts after
      { t: 0.45, pose: mergePose(buckle, { root: { rot: [0, 0, 0] } }), ease: 'easeIn' },
      { t: 0.64, pose: mergePose(folded, { root: { rot: [0, -0.04, 0.1] } }), ease: 'easeOut' },
      { t: 0.95, pose: down, ease: 'snapIn' }, // MASS hits ground at full speed
      { t: 1.07, pose: settleUp, ease: 'easeOut' }, // settle bounce
      { t: 1.22, pose: rest, ease: 'easeIn' }, // second, smaller impact
      { t: D.duration, pose: rest, ease: 'linear' },
    ],
  };
}

// ---------------------------------------------------------------------------
// victory
// ---------------------------------------------------------------------------

function victorySpec(m: HumanoidMeasure): ClipSpec {
  const V = HUMANOID_TUNE.victory;
  const b = mergePose(basePose(), {
    spine1: { rot: [-0.05, -0.02, 0] },
    spine2: { rot: [-0.06, -0.02, 0] },
    head: { rot: [-0.06, 0.02, 0] },
  });
  const raise = (arm: number, lift: number, up: number): Pose =>
    mergePose(b, {
      pelvis: { pos: [0, up * m.legLen, 0] },
      spine1: { rot: [-lift, -0.02, 0] },
      spine2: { rot: [-lift * 0.9, -0.02, 0] },
      neck: { rot: [-0.06, 0, 0] },
      head: { rot: [-lift * 0.8, 0.02, 0] },
      clavR: { rot: [0, 0, -0.12] },
      upperArmR: { rot: [arm, 0.1, -0.2] },
      forearmR: { rot: [-0.3, 0, 0] },
      handR: { rot: [-0.15, 0, 0] },
      // haft re-rotates in the grip so the raised spear points UP, tip skyward
      // (world pitch ≈ arm + forearm(-0.3) + prop ⇒ prop = -arm + 0.2 ≈ vertical)
      prop: { rot: [-arm + 0.2, 0, 0.05] },
      upperArmL: { rot: [0.1, 0, 0.45] },
      forearmL: { rot: [-0.35, 0, 0] },
    });
  return {
    name: 'victory',
    duration: V.duration,
    loop: true,
    keys: [
      { t: 0, pose: b },
      { t: 0.28, pose: raise(V.raise1, V.torsoLift * 0.75, 0.02), ease: 'overshoot' },
      { t: 0.52, pose: raise(V.raise1 * 0.65, V.torsoLift * 0.35, 0.008), ease: 'easeOut' },
      { t: 0.78, pose: raise(V.raise2, V.torsoLift, 0.035), ease: 'overshoot' }, // second, higher
      { t: 1.2, pose: raise(V.raise1 * 0.4, V.torsoLift * 0.3, 0.005), ease: 'easeInOut' },
      { t: V.duration - 0.25, pose: b, ease: 'easeInOut' }, // loopable tail settles early
    ],
  };
}

// ---------------------------------------------------------------------------
// breath additive layer
// ---------------------------------------------------------------------------

/** Additive chest-rise layer (~1.2% height, 3.4 s) stacked over any base clip. */
export function makeBreathLayer(m: HumanoidMeasure, rig: ClipRig): THREE.AnimationClip {
  const rise = HUMANOID_TUNE.idle.breathRiseFrac * m.height;
  const spec: ClipSpec = {
    name: 'breath-add',
    duration: HUMANOID_TUNE.idle.period,
    loop: true,
    keys: [
      { t: 0, pose: { spine2: { rot: [0, 0, 0], pos: [0, 0, 0] }, clavL: { rot: [0, 0, 0] }, clavR: { rot: [0, 0, 0] } } },
      {
        t: 1.45,
        ease: 'easeInOut',
        pose: {
          spine2: { rot: [-0.014, 0, 0], pos: [0, rise, 0] },
          clavL: { rot: [0, 0, 0.02] },
          clavR: { rot: [0, 0, -0.02] },
        },
      },
      {
        t: 2.6,
        ease: 'easeOut',
        pose: { spine2: { rot: [0, 0, 0], pos: [0, rise * 0.15, 0] }, clavL: { rot: [0, 0, 0] }, clavR: { rot: [0, 0, 0] } },
      },
    ],
  };
  return toAdditive(buildClip(spec, rig));
}

// ---------------------------------------------------------------------------
// public factory
// ---------------------------------------------------------------------------

/** Per-unit attack vocabulary (choreography wave 2). */
export type AttackStyle = 'thrust' | 'parry' | 'cut';

export function humanoidClipSet(
  m: HumanoidMeasure,
  rig: ClipRig,
  walk: WalkParams = DEFAULT_WALK,
  style: AttackStyle = 'thrust',
): Record<AnimState, THREE.AnimationClip> {
  const W = HUMANOID_TUNE.walk;
  const walkClip = buildClip(walkSpec(m, walk), rig);
  // overlapping action: armor/head trail the spine
  lagBones(walkClip, ['spine2'], W.overlapLagS * 0.7);
  lagBones(walkClip, ['head', 'neck'], W.overlapLagS);
  const idleClip = buildClip(idleSpec(m), rig);
  lagBones(idleClip, ['head'], 0.08);
  const attackSpecOf =
    style === 'parry' ? parrySpec(m) : style === 'cut' ? cutSpec(m) : attackSpec(m);
  return {
    idle: idleClip,
    walk: walkClip,
    attack: buildClip(attackSpecOf, rig),
    hit: buildClip(hitSpec(m), rig),
    death: buildClip(deathSpec(m), rig),
    victory: buildClip(victorySpec(m), rig),
  };
}
