/**
 * Skeleton rigs — humanoid + quadruped bone hierarchies with the EXACT
 * bone names from ARCHITECTURE.md. Rest pose is a relaxed A-pose with the
 * feet on y = 0 (humanoid) / hooves on y = 0 (quadruped). All rest-pose
 * rotations are identity: limb directions are baked into bone position
 * offsets, so animation clips compose rotations on top of a clean base.
 *
 * Every bone stores its unit-space rest position in `bone.userData.rest`
 * (THREE.Vector3) — the parts library authors geometry against these.
 */
import * as THREE from 'three';

export type HumanBoneName =
  | 'root'
  | 'pelvis'
  | 'spine1'
  | 'spine2'
  | 'neck'
  | 'head'
  | 'clavL'
  | 'upperArmL'
  | 'forearmL'
  | 'handL'
  | 'clavR'
  | 'upperArmR'
  | 'forearmR'
  | 'handR'
  | 'thighL'
  | 'shinL'
  | 'footL'
  | 'thighR'
  | 'shinR'
  | 'footR'
  | 'prop'
  | 'prop2';

export const HUMAN_BONE_ORDER: HumanBoneName[] = [
  'root', 'pelvis', 'spine1', 'spine2', 'neck', 'head',
  'clavL', 'upperArmL', 'forearmL', 'handL',
  'clavR', 'upperArmR', 'forearmR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'prop', 'prop2',
];

export interface Proportions {
  /** total figure height (sole → crown, no headgear), world units */
  height: number;
  /** shoulder joint to shoulder joint distance */
  shoulderWidth: number;
  /** head length multiplier (1 = default 0.15·height) */
  headScale: number;
  /** pelvis → base of neck */
  torsoLength: number;
  /** shoulder → wrist (upper + forearm) */
  armLength: number;
  /** ground → hip joint */
  legLength: number;
  /** distance between foot centers */
  stanceWidth: number;
}

/** Canonical stocky gongbi-figure proportions for a given height. */
export function defaultProportions(height: number, over: Partial<Proportions> = {}): Proportions {
  const headLen = 0.15 * height * (over.headScale ?? 1);
  const neckLen = 0.045 * height;
  const legLength = over.legLength ?? 0.455 * height;
  return {
    height,
    shoulderWidth: 0.335 * height,
    headScale: 1,
    torsoLength: height - legLength - neckLen - headLen,
    armLength: 0.42 * height,
    legLength,
    stanceWidth: 0.19 * height,
    ...over,
  };
}

/** Landmark heights/vectors derived from proportions, all unit space. */
export interface HumanLandmarks {
  hipY: number;
  waistY: number;
  chestY: number;
  shoulderY: number;
  neckY: number; // base of neck
  headY: number; // skull base (head bone origin)
  headTopY: number;
  headLen: number;
  neckLen: number;
  upperLen: number;
  foreLen: number;
  handLen: number;
  thighLen: number;
  shinLen: number;
  ankleY: number;
}

export interface HumanoidRig {
  bones: Record<HumanBoneName, THREE.Bone>;
  /** bones in HUMAN_BONE_ORDER */
  list: THREE.Bone[];
  p: Proportions;
  /** landmarks in RIG-LOCAL space — add `origin` for unit space */
  m: HumanLandmarks;
  /** unit-space position of the rig root (feet center) */
  origin: THREE.Vector3;
  /** unit-space rest position of a bone */
  pos(name: HumanBoneName): THREE.Vector3;
}

/**
 * Create a bone with a unit-space rest position (stored in userData.rest);
 * local position derived from the parent's rest. Exported for the machine
 * sub-rigs (chariot wheels, trebuchet arm) built in the parts library.
 */
export function mkBone(
  name: string,
  parent: THREE.Bone | null,
  rest: THREE.Vector3,
): THREE.Bone {
  const b = new THREE.Bone();
  b.name = name;
  b.userData.rest = rest.clone();
  if (parent) {
    const pr = parent.userData.rest as THREE.Vector3;
    b.position.copy(rest).sub(pr);
    parent.add(b);
  } else {
    b.position.copy(rest);
  }
  return b;
}

export interface RigOpts {
  /** unit-space position of the root (feet plane center). Default (0,0,0). */
  origin?: THREE.Vector3;
  /** prefix for THREE bone .name (record keys stay canonical) */
  namePrefix?: string;
}

/**
 * Humanoid rig. Figure faces +Z; character-left = +X. Relaxed A-pose:
 * arms hang down and slightly out/forward, legs vertical, feet on y=0.
 */
export function buildHumanoidRig(p: Proportions, opts: RigOpts = {}): HumanoidRig {
  const o = opts.origin ?? new THREE.Vector3();
  const px = opts.namePrefix ?? '';
  const h = p.height;
  const t = p.torsoLength;

  const headLen = 0.15 * h * p.headScale;
  const neckLen = 0.045 * h;
  const hipY = p.legLength;
  const neckY = hipY + t;
  const headY = neckY + neckLen;
  const shoulderY = hipY + t * 0.93;
  const upperLen = p.armLength * 0.47;
  const foreLen = p.armLength * 0.41;
  const handLen = p.armLength * 0.12;
  const ankleY = 0.045 * h;
  const legSpan = hipY - 0.015 * h - ankleY;
  const thighLen = legSpan * 0.52;
  const shinLen = legSpan * 0.48;

  const m: HumanLandmarks = {
    hipY,
    waistY: hipY + t * 0.3,
    chestY: hipY + t * 0.66,
    shoulderY,
    neckY,
    headY,
    headTopY: headY + headLen,
    headLen,
    neckLen,
    upperLen,
    foreLen,
    handLen,
    thighLen,
    shinLen,
    ankleY,
  };

  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).add(o);

  const root = mkBone(px + 'root', null, v(0, 0, 0));
  const pelvis = mkBone(px + 'pelvis', root, v(0, hipY, 0));
  const spine1 = mkBone(px + 'spine1', pelvis, v(0, m.waistY, 0.005 * h));
  const spine2 = mkBone(px + 'spine2', spine1, v(0, m.chestY, 0.008 * h));
  const neck = mkBone(px + 'neck', spine2, v(0, neckY, 0));
  const head = mkBone(px + 'head', neck, v(0, headY, 0.004 * h));

  const sw = p.shoulderWidth / 2;
  const armDirU = new THREE.Vector3(0.24, -1, 0.02).normalize();
  const armDirF = new THREE.Vector3(0.06, -1, 0.15).normalize();

  const mkArm = (s: 1 | -1, suffix: 'L' | 'R') => {
    const clav = mkBone(px + 'clav' + suffix, spine2, v(s * 0.05 * h, hipY + t * 0.88, 0.01 * h));
    const shoulder = v(s * sw, shoulderY, 0);
    const upper = mkBone(px + 'upperArm' + suffix, clav, shoulder);
    const elbow = shoulder.clone().addScaledVector(new THREE.Vector3(s * armDirU.x, armDirU.y, armDirU.z), upperLen);
    const fore = mkBone(px + 'forearm' + suffix, upper, elbow);
    const wrist = elbow.clone().addScaledVector(new THREE.Vector3(s * armDirF.x, armDirF.y, armDirF.z), foreLen);
    const hand = mkBone(px + 'hand' + suffix, fore, wrist);
    return { clav, upper, fore, hand, wrist };
  };
  const armL = mkArm(1, 'L');
  const armR = mkArm(-1, 'R');

  const hw = p.stanceWidth / 2;
  const mkLeg = (s: 1 | -1, suffix: 'L' | 'R') => {
    const thigh = mkBone(px + 'thigh' + suffix, pelvis, v(s * hw, hipY - 0.015 * h, 0));
    const shin = mkBone(px + 'shin' + suffix, thigh, v(s * hw, hipY - 0.015 * h - thighLen, 0.012 * h));
    const foot = mkBone(px + 'foot' + suffix, shin, v(s * hw, ankleY, 0));
    return { thigh, shin, foot };
  };
  const legL = mkLeg(1, 'L');
  const legR = mkLeg(-1, 'R');

  // prop bones sit in the palms
  const prop = mkBone(px + 'prop', armR.hand, armR.wrist.clone().add(new THREE.Vector3(0, -handLen * 0.5, 0.012 * h)));
  const prop2 = mkBone(px + 'prop2', armL.hand, armL.wrist.clone().add(new THREE.Vector3(0, -handLen * 0.5, 0.012 * h)));

  const bones: Record<HumanBoneName, THREE.Bone> = {
    root, pelvis, spine1, spine2, neck, head,
    clavL: armL.clav, upperArmL: armL.upper, forearmL: armL.fore, handL: armL.hand,
    clavR: armR.clav, upperArmR: armR.upper, forearmR: armR.fore, handR: armR.hand,
    thighL: legL.thigh, shinL: legL.shin, footL: legL.foot,
    thighR: legR.thigh, shinR: legR.shin, footR: legR.foot,
    prop, prop2,
  };

  return {
    bones,
    list: HUMAN_BONE_ORDER.map((n) => bones[n]),
    p,
    m,
    origin: o.clone(),
    pos: (n) => (bones[n].userData.rest as THREE.Vector3).clone(),
  };
}

// ---------------------------------------------------------------------------
// Quadruped
// ---------------------------------------------------------------------------

export type QuadBoneName =
  | 'qRoot' | 'qChest' | 'qNeck' | 'qHead'
  | 'legFL1' | 'legFL2' | 'legFL3'
  | 'legFR1' | 'legFR2' | 'legFR3'
  | 'legBL1' | 'legBL2' | 'legBL3'
  | 'legBR1' | 'legBR2' | 'legBR3'
  | 'tail1' | 'tail2'
  | 'trunk1' | 'trunk2' | 'trunk3'
  | 'earL' | 'earR' | 'tuskL' | 'tuskR';

export const QUAD_BONE_ORDER: QuadBoneName[] = [
  'qRoot', 'qChest', 'qNeck', 'qHead',
  'legFL1', 'legFL2', 'legFL3', 'legFR1', 'legFR2', 'legFR3',
  'legBL1', 'legBL2', 'legBL3', 'legBR1', 'legBR2', 'legBR3',
  'tail1', 'tail2',
];
export const ELEPHANT_EXTRA: QuadBoneName[] = [
  'trunk1', 'trunk2', 'trunk3', 'earL', 'earR', 'tuskL', 'tuskR',
];

export interface QuadProportions {
  /** barrel center height */
  bodyY: number;
  /** chest→rump length (along Z, faces +Z) */
  bodyLen: number;
  /** barrel radius (vertical) */
  bodyR: number;
  /** ground → shoulder/hip joint */
  legLen: number;
  /** lateral distance between left/right leg columns */
  trackW: number;
  neckLen: number;
  /** neck pitch above horizontal, degrees */
  neckPitchDeg: number;
  headLen: number;
  tailLen: number;
  elephant?: boolean;
}

export interface QuadrupedRig {
  bones: Record<QuadBoneName, THREE.Bone>;
  list: THREE.Bone[];
  q: QuadProportions;
  pos(name: QuadBoneName): THREE.Vector3;
}

export function buildQuadrupedRig(q: QuadProportions, opts: RigOpts = {}): QuadrupedRig {
  const o = opts.origin ?? new THREE.Vector3();
  const px = opts.namePrefix ?? '';
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).add(o);

  const qRoot = mkBone(px + 'qRoot', null, v(0, q.bodyY, -q.bodyLen * 0.24));
  const qChest = mkBone(px + 'qChest', qRoot, v(0, q.bodyY + 0.015, q.bodyLen * 0.26));

  const neckBase = v(0, q.bodyY + q.bodyR * 0.5, q.bodyLen * 0.36);
  const pitch = (q.neckPitchDeg * Math.PI) / 180;
  const qNeck = mkBone(px + 'qNeck', qChest, neckBase);
  const headBase = neckBase.clone().add(
    new THREE.Vector3(0, Math.sin(pitch) * q.neckLen, Math.cos(pitch) * q.neckLen),
  );
  const qHead = mkBone(px + 'qHead', qNeck, headBase);

  const hx = q.trackW / 2;
  const hipJointY = q.legLen;
  const mkLeg = (sx: 1 | -1, front: boolean, name: string) => {
    const zv = (front ? 0.36 : -0.36) * q.bodyLen;
    const l1 = mkBone(px + name + '1', front ? qChest : qRoot, v(sx * hx, hipJointY, zv));
    const l2 = mkBone(px + name + '2', l1, v(sx * hx, hipJointY * 0.52, zv + (front ? 0.008 : -0.01)));
    const l3 = mkBone(px + name + '3', l2, v(sx * hx, hipJointY * 0.16, zv + (front ? -0.004 : 0.006)));
    return { l1, l2, l3 };
  };
  const fl = mkLeg(1, true, 'legFL');
  const fr = mkLeg(-1, true, 'legFR');
  const bl = mkLeg(1, false, 'legBL');
  const br = mkLeg(-1, false, 'legBR');

  const tail1 = mkBone(px + 'tail1', qRoot, v(0, q.bodyY + q.bodyR * 0.42, -q.bodyLen * 0.5));
  const tail2 = mkBone(px + 'tail2', tail1, v(0, q.bodyY + q.bodyR * 0.42 - q.tailLen * 0.5, -q.bodyLen * 0.5 - q.tailLen * 0.28));

  const bones = {
    qRoot, qChest, qNeck, qHead,
    legFL1: fl.l1, legFL2: fl.l2, legFL3: fl.l3,
    legFR1: fr.l1, legFR2: fr.l2, legFR3: fr.l3,
    legBL1: bl.l1, legBL2: bl.l2, legBL3: bl.l3,
    legBR1: br.l1, legBR2: br.l2, legBR3: br.l3,
    tail1, tail2,
  } as Record<QuadBoneName, THREE.Bone>;

  let order: QuadBoneName[] = [...QUAD_BONE_ORDER];
  if (q.elephant) {
    const hb = headBase;
    // trunk chains down-forward from the head front
    const t1 = hb.clone().add(new THREE.Vector3(0, -q.headLen * 0.25, q.headLen * 0.75));
    const t2 = t1.clone().add(new THREE.Vector3(0, -q.headLen * 0.75, q.headLen * 0.28));
    const t3 = t2.clone().add(new THREE.Vector3(0, -q.headLen * 0.8, q.headLen * 0.05));
    bones.trunk1 = mkBone(px + 'trunk1', qHead, t1);
    bones.trunk2 = mkBone(px + 'trunk2', bones.trunk1, t2);
    bones.trunk3 = mkBone(px + 'trunk3', bones.trunk2, t3);
    bones.earL = mkBone(px + 'earL', qHead, hb.clone().add(new THREE.Vector3(q.headLen * 0.55, q.headLen * 0.25, 0.02)));
    bones.earR = mkBone(px + 'earR', qHead, hb.clone().add(new THREE.Vector3(-q.headLen * 0.55, q.headLen * 0.25, 0.02)));
    bones.tuskL = mkBone(px + 'tuskL', qHead, hb.clone().add(new THREE.Vector3(q.headLen * 0.28, -q.headLen * 0.42, q.headLen * 0.6)));
    bones.tuskR = mkBone(px + 'tuskR', qHead, hb.clone().add(new THREE.Vector3(-q.headLen * 0.28, -q.headLen * 0.42, q.headLen * 0.6)));
    order = [...order, ...ELEPHANT_EXTRA];
  }

  return {
    bones,
    list: order.map((n) => bones[n]),
    q,
    pos: (n) => (bones[n].userData.rest as THREE.Vector3).clone(),
  };
}

/**
 * Unit-space rest matrices for a bone hierarchy (parent chains walked from
 * the given roots; roots' parents are ignored). Used for skeleton bind
 * inverses so binding never depends on scene matrixWorld state.
 */
export function computeRest(roots: THREE.Object3D[]): Map<THREE.Object3D, THREE.Matrix4> {
  const map = new Map<THREE.Object3D, THREE.Matrix4>();
  const walk = (obj: THREE.Object3D, parent: THREE.Matrix4): void => {
    obj.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(parent, obj.matrix);
    map.set(obj, m);
    for (const c of obj.children) walk(c, m);
  };
  for (const r of roots) walk(r, new THREE.Matrix4());
  return map;
}
