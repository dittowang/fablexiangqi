/**
 * buildUnit(kind) — assembles the 14 unit designs (7 piece types × Han/Chu)
 * from the rig + parts library into a single-skeleton SkinnedMesh group.
 *
 * Every unit stands on/around the octagonal plinth (BOARD.baseRadius/
 * baseHeight). Silhouette differentiation runs on three axes at once:
 * height ladder (UNIT_SCALE), outline aspect, and headgear. Static stance
 * poses are applied by direct bone rotation after binding.
 */
import * as THREE from 'three';
import { BOARD } from '../core/config';
import type { UnitKind } from '../core/types';
import { CHU, HAN, type Army } from './army';
import { UnitAssembler, type RigidSink } from './assembler';
import {
  buildHumanoidRig,
  buildQuadrupedRig,
  defaultProportions,
  type HumanBoneName,
  type HumanoidRig,
  type QuadrupedRig,
} from './rig';
import { addArms, addBoot, addEars, addHead, addLegs, addTorso, type BodyLod } from './parts/body';
import {
  addChuPlumeCrown,
  addChuTopknot,
  addChuWarHelmet,
  addGeneralCrown,
  addHanScholarCap,
  addHanWarHelmet,
} from './parts/headgear';
import {
  addArmorSkirt,
  addBelt,
  addCloak,
  addCuirass,
  addMotifBand,
  addNeckCloth,
  addRobe,
  addSash,
  addShoulderGuards,
} from './parts/armor';
import {
  addGe,
  addGlaive,
  addJi,
  addJianDown,
  addDaoDown,
  addRoundShield,
  addSpear,
  addStandard,
  addTowerShield,
} from './parts/weapons';
import { addElephant, addHorse } from './parts/mounts';
import {
  addChariot,
  addTrebuchet,
  armButt,
  CHARIOT,
  makeChariotBones,
  makeTrebuchetBones,
  TREB,
} from './parts/machines';
import { addDais, addPlinth } from './parts/platform';
import { loftTube, slab, xf } from './parts/common';

export interface BuiltUnit {
  kind: UnitKind;
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  /** primary humanoid rig bones (crew[0]) — canonical ARCHITECTURE names */
  bones: Record<HumanBoneName, THREE.Bone>;
  /** all humanoid crews (bones === crew[0]) */
  crew: Record<HumanBoneName, THREE.Bone>[];
  /** mount / machine sub-skeleton bones by canonical name */
  mount?: Record<string, THREE.Bone>;
  meshes: THREE.Mesh[];
  props: Record<string, THREE.Object3D>;
}

const BASE = BOARD.baseHeight;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** unit-space matrix of a bone (walks the bone chain only). */
function boneMatrix(bone: THREE.Object3D): THREE.Matrix4 {
  const chain: THREE.Object3D[] = [];
  let o: THREE.Object3D | null = bone;
  while (o && (o as THREE.Bone).isBone) {
    chain.unshift(o);
    o = o.parent;
  }
  const m = new THREE.Matrix4();
  for (const c of chain) {
    c.updateMatrix();
    m.multiply(c.matrix);
  }
  return m;
}

/**
 * A RigidSink that authors geometry in POSED space: apply `pose`, capture
 * the target bone's posed matrix, reset, and pre-transform geometry by
 * rest · posed⁻¹ (optionally after a placement matrix). After the final
 * pose is applied the geometry lands exactly where authored.
 */
function posedSink(
  asm: UnitAssembler,
  allBones: THREE.Bone[],
  bone: THREE.Bone,
  pose: () => void,
): RigidSink {
  pose();
  const posed = boneMatrix(bone);
  for (const b of allBones) b.rotation.set(0, 0, 0);
  const rest = boneMatrix(bone);
  const m = rest.multiply(posed.invert());
  return {
    rigid: (family, geo, b) => {
      geo.applyMatrix4(m);
      asm.rigid(family, geo, b);
    },
  };
}

/** Parent a rig's root bone under a mount/machine bone, keeping unit-space rest. */
function parentTo(rootBone: THREE.Bone, parent: THREE.Bone): void {
  const pr = parent.userData.rest as THREE.Vector3;
  rootBone.position.sub(pr);
  parent.add(rootBone);
}

function finish(
  kind: UnitKind,
  asm: UnitAssembler,
  boneRoots: THREE.Object3D[],
  primary: HumanoidRig,
  crew: HumanoidRig[],
  mount: Record<string, THREE.Bone> | undefined,
  pose: () => void,
  props: Record<string, THREE.Object3D> = {},
): BuiltUnit {
  const root = new THREE.Group();
  root.name = kind;
  for (const b of boneRoots) root.add(b);
  const { skeleton, meshes } = asm.build(root, boneRoots);
  pose();
  return {
    kind,
    root,
    skeleton,
    bones: primary.bones,
    crew: crew.map((c) => c.bones),
    mount,
    meshes,
    props,
  };
}

interface FigureOpts {
  /** mesh density tier — `hero` for every single-instance unit */
  lod?: BodyLod;
  /** armoured war-skirt (off for mounted crew: the thighs swing through it) */
  skirt?: boolean;
  /** war-skirt hem multiplier */
  skirtLen?: number;
  /** torso/cuirass breadth multiplier */
  broad?: number;
  /** 护心镜 heart-guard boss — rank furniture */
  mirror?: boolean;
  /** pauldron lame courses (rank) */
  lames?: number;
  /** the army's war helmet (off when a crown supplies its own) */
  helmet?: boolean;
  /** 回纹/卷云纹 ornament band at the waist */
  motif?: boolean;
}

/**
 * THE ARMOURED FIGURE, one definition for every crew on the board.
 *
 * Rider, mahout, driver, crewman and general were each hand-assembled from
 * a different subset of the parts library, which is why they were the
 * crudest humans in the game: whatever the soldier round rebuilt, they did
 * not get. They are all the same person in different jobs, so they are now
 * all built here — sculpted head with the 墨线 face, section-stack torso,
 * lofted limbs, cuirass and pauldrons cut from the army's own plate module,
 * rolled collar, war helmet — and the per-job differences are the four or
 * five flags above, not five copies of the assembly.
 */
function armoredFigure(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: FigureOpts = {},
): void {
  const lod = opts.lod ?? 'hero';
  const square = army.line === 'square';
  addHead(asm, rig, { army });
  addTorso(asm, rig, army, { broad: opts.broad });
  addArms(asm, rig, army, { lod });
  addLegs(asm, rig, army, { lod });
  addCuirass(asm, rig, army, { broad: opts.broad, mirror: opts.mirror });
  if (opts.skirt !== false) {
    addArmorSkirt(asm, rig, army, { length: opts.skirtLen ?? (square ? 0.86 : 1.02) });
  }
  addShoulderGuards(asm, rig, army, { lames: opts.lames });
  // undyed neck cloth on Han (a value break against the ochre tunic, which
  // otherwise melts into the skin at the chest), 楚 green on Chu
  addNeckCloth(asm, rig, army, { family: square ? 'ivory' : army.clothAlt });
  if (square) {
    addBelt(asm, rig);
    if (opts.motif !== false) {
      addMotifBand(asm, rig, army, {
        radius: rig.p.shoulderWidth * 0.435,
        y: rig.m.hipY + 0.048 * rig.p.height,
        height: 0.030 * rig.p.height,
        relief: 0.008 * rig.p.height,
        repeats: 10,
        squashZ: 0.80,
      });
    }
  } else {
    addSash(asm, rig, army);
    if (opts.motif !== false) {
      addMotifBand(asm, rig, army, {
        radius: rig.p.shoulderWidth * 0.532,
        y: rig.m.waistY + 0.018 * rig.p.height,
        height: 0.058 * rig.p.height,
        relief: 0.006 * rig.p.height,
        repeats: 8,
        squashZ: 0.84,
      });
    }
  }
  if (opts.helmet !== false) {
    if (square) addHanWarHelmet(asm, rig, army);
    else addChuWarHelmet(asm, rig, army);
  }
}

/**
 * Push a leg chain forward in the REST pose (Chu's lead foot). Bone names,
 * hierarchy and the identity-rotation rest convention are untouched — only
 * the rest OFFSET moves, exactly as the per-unit proportion ladder already
 * moves it — so rotation-driven clips and the foot-plant IK are unaffected.
 */
function leadLeg(rig: HumanoidRig, side: 'L' | 'R', dz: number): void {
  if (Math.abs(dz) < 1e-6) return;
  const chain = [rig.bones[`thigh${side}`], rig.bones[`shin${side}`], rig.bones[`foot${side}`]];
  chain[0].position.z += dz; // parent (pelvis) does not move
  for (const b of chain) (b.userData.rest as THREE.Vector3).z += dz;
}

// ---------------------------------------------------------------------------
// soldier 兵/卒 — compact, vertical shafted weapon, shield
// ---------------------------------------------------------------------------

function buildSoldier(army: Army): BuiltUnit {
  const A = army.prop;
  const height = 0.575 * A.height;
  const p = defaultProportions(height, {
    headScale: 1.12 / A.height, // absolute head size stays a constant read
    shoulderWidth: 0.215 * A.shoulder * A.height,
    stanceWidth: 0.125 * A.stance * A.height,
    legLength: A.legFrac * height,
  });
  const rig = buildHumanoidRig(p, { origin: new THREE.Vector3(0, BASE, 0) });
  leadLeg(rig, 'R', A.leadFoot * height);
  const asm = new UnitAssembler(rig.list);

  // 兵/卒 are the only units that stand on the board five at a time, so
  // their limb lofts build at the `crowd` tier — see BodyLod in parts/body.
  // Chu 卒 go bare-headed under a bound topknot: the rank and file of this
  // army are not helmeted, which is the fastest way to tell 卒 from every
  // other Chu figure at the gameplay camera.
  armoredFigure(asm, rig, army, { lod: 'crowd', helmet: army.line === 'square' });
  if (army.line !== 'square') addChuTopknot(asm, rig);

  // grounded vertical weapon at the resting right hand
  const prop = rig.pos('prop');
  const at = new THREE.Vector3(prop.x - 0.015, BASE, prop.z);
  if (army.line === 'square') addSpear(asm, rig, at, 0.72 * A.height);
  else addGe(asm, rig, at, 0.74 * A.height);
  if (army.line === 'square') addTowerShield(asm, rig, army);
  else addRoundShield(asm, rig, army);
  addPlinth(asm, army, rig.bones.root);

  const pose = (): void => {
    if (army.line === 'square') {
      // Han: planted, level, weight through both heels
      rig.bones.head.rotation.y = 0.05;
      rig.bones.spine1.rotation.z = 0.02;
      rig.bones.forearmL.rotation.set(-0.3, 0, 0.12);
    } else {
      // Chu: weight on the back foot, a shallow S through the spine
      rig.bones.head.rotation.set(0.03, -0.10, -0.03);
      rig.bones.neck.rotation.z = 0.03;
      rig.bones.spine1.rotation.set(-0.02, 0.04, -0.05);
      rig.bones.spine2.rotation.set(0.03, -0.02, 0.06);
      rig.bones.pelvis.rotation.z = -0.035;
      rig.bones.forearmL.rotation.set(-0.42, 0, 0.16);
      rig.bones.upperArmL.rotation.set(-0.06, 0, -0.06);
    }
  };
  return finish(`${army.id}-soldier` as UnitKind, asm, [rig.bones.root], rig, [rig], undefined, pose, {
    prop: rig.bones.prop,
  });
}

// ---------------------------------------------------------------------------
// advisor 仕/士 — tall narrow robe, scholar/plume crown, hu tablet
// ---------------------------------------------------------------------------

function buildAdvisor(army: Army): BuiltUnit {
  const A = army.prop;
  const height = 0.70 * A.height;
  const p = defaultProportions(height, {
    headScale: 0.95 / A.height,
    shoulderWidth: 0.185 * A.shoulder * A.height,
    stanceWidth: 0.10 * A.stance * A.height,
  });
  const rig = buildHumanoidRig(p, { origin: new THREE.Vector3(0, BASE, 0) });
  const asm = new UnitAssembler(rig.list);
  addHead(asm, rig, { army });
  addEars(asm, rig);
  // 深衣 with a real shoulder fall, waist and hem flare, plus the 交领右衽
  // crossed collar. Han's runs a shade tighter; Chu's sweeps at the hem.
  addRobe(asm, rig, army);
  addArms(asm, rig, army, { wideSleeve: true });
  addBoot(asm, rig, 'L', army);
  addBoot(asm, rig, 'R', army);
  if (army.line === 'square') addHanScholarCap(asm, rig, army);
  else addChuPlumeCrown(asm, rig, army);
  addPlinth(asm, army, rig.bones.root);
  const pose = (): void => {
    if (army.line === 'square') {
      rig.bones.upperArmL.rotation.set(-0.38, 0, -0.34);
      rig.bones.upperArmR.rotation.set(-0.38, 0, 0.34);
      rig.bones.forearmL.rotation.set(-0.95, 0.3, 0);
      rig.bones.forearmR.rotation.set(-0.95, -0.3, 0);
      rig.bones.head.rotation.x = 0.07;
    } else {
      // Chu carries the S-curve into the civil figure too
      rig.bones.upperArmL.rotation.set(-0.42, 0, -0.30);
      rig.bones.upperArmR.rotation.set(-0.34, 0, 0.38);
      rig.bones.forearmL.rotation.set(-1.00, 0.32, 0);
      rig.bones.forearmR.rotation.set(-0.90, -0.28, 0);
      rig.bones.spine1.rotation.set(-0.02, 0.05, -0.03);
      rig.bones.spine2.rotation.set(0.03, -0.03, 0.04);
      rig.bones.head.rotation.set(0.06, -0.09, -0.02);
    }
  };
  // 广袖 hanging fall. The sleeve loft runs along the arm, and the arm is
  // posed with the forearms raised across the chest, so the sleeve MOUTH
  // ends up aimed at the camera — two portholes. Cloth does not do that: it
  // hangs. The fall is therefore authored in POSED space, dropping straight
  // down from the sleeve mouth under gravity, and pre-transformed back onto
  // the forearm bone, which is also what makes it swing with the arm in
  // animation instead of being welded to the torso.
  for (const s of ['L', 'R'] as const) {
    pose();
    const wrist = new THREE.Vector3().setFromMatrixPosition(boneMatrix(rig.bones[`hand${s}`]));
    const elbow = new THREE.Vector3().setFromMatrixPosition(boneMatrix(rig.bones[`forearm${s}`]));
    for (const b of rig.list) b.rotation.set(0, 0, 0);
    const dir = wrist.clone().sub(elbow).normalize();
    const mouth = wrist.clone().addScaledVector(dir, 0.055 * height);
    const rr = 0.052 * height;
    const drop = (d: number): THREE.Vector3 =>
      mouth.clone().add(new THREE.Vector3(0, -d * height, d * height * 0.10));
    const fall = loftTube(
      [
        mouth.clone().addScaledVector(dir, -0.030 * height),
        mouth,
        drop(0.06), drop(0.15), drop(0.25), drop(0.32),
      ],
      [rr * 1.30, rr * 1.46, rr * 1.62, rr * 1.50, rr * 1.10, rr * 0.30],
      10,
      { section: [1, 0.58], smooth: 1 },
    );
    posedSink(asm, rig.list, rig.bones[`forearm${s}`], pose)
      .rigid(army.cloth, fall, rig.bones[`forearm${s}`]);
  }
  // 笏 hu tablet held at the chest in the posed hands
  const sink = posedSink(asm, rig.list, rig.bones.prop, pose);
  const tablet = slab(0.038 * A.height, 0.145 * A.height, 0.011, 0.007);
  xf(tablet, { r: [-0.5, 0, 0] });
  xf(tablet, {
    p: [0, rig.origin.y + rig.m.chestY - 0.01, 0.5 * p.shoulderWidth + 0.075],
  });
  sink.rigid('ivory', tablet, rig.bones.prop);
  return finish(`${army.id}-advisor` as UnitKind, asm, [rig.bones.root], rig, [rig], undefined, pose, {
    prop: rig.bones.prop,
  });
}

// ---------------------------------------------------------------------------
// general 帥/將 — tallest human, crown crest, cloak, dais, back banner
// ---------------------------------------------------------------------------

function buildGeneral(army: Army): BuiltUnit {
  const A = army.prop;
  const height = 0.87 * A.height;
  const p = defaultProportions(height, {
    headScale: 1.0 / A.height,
    shoulderWidth: 0.31 * A.shoulder * A.height,
    stanceWidth: 0.17 * A.stance * A.height,
  });
  // figure stands on the dais (plinth + two steps)
  const standY = BASE + 0.12;
  const rig = buildHumanoidRig(p, { origin: new THREE.Vector3(0, standY, 0) });
  leadLeg(rig, 'R', A.leadFoot * height * 0.5);
  const asm = new UnitAssembler(rig.list);
  // The commander wears his army's own armour, one rank up: a broader
  // cuirass, a 护心镜 heart-guard the rank and file never get, a pauldron
  // course further down the arm, and a longer war-skirt.
  armoredFigure(asm, rig, army, {
    broad: 1.04,
    mirror: true,
    lames: 3,
    skirtLen: army.line === 'square' ? 1.0 : 1.15,
    helmet: false, // the crown builds its own helmet under itself
  });
  addCloak(asm, rig, army);
  addGeneralCrown(asm, rig, army);
  addPlinth(asm, army, rig.bones.root);
  addDais(asm, army, rig.bones.root);
  addStandard(asm, rig.bones.root, army, new THREE.Vector3(0.04, standY, -0.21), 1.08);
  const pose = (): void => {
    rig.bones.spine2.rotation.x = -0.06;
    rig.bones.upperArmR.rotation.set(-0.32, 0, 0.5);
    rig.bones.forearmR.rotation.set(-0.9, -0.3, 0);
    rig.bones.upperArmL.rotation.set(-0.32, 0, -0.5);
    rig.bones.forearmL.rotation.set(-0.9, 0.3, 0);
    rig.bones.head.rotation.y = -0.05;
  };
  // ceremonial blade point-down at center front, hands resting on the pommel
  const sink = posedSink(asm, rig.list, rig.bones.prop, pose);
  const gripAt = new THREE.Vector3(0, rig.origin.y + rig.m.waistY + 0.02, 0.5 * p.shoulderWidth + 0.075);
  if (army.line === 'square') addJianDown(sink, rig, gripAt, 0.5 * A.height);
  else addDaoDown(sink, rig, gripAt, 0.5 * A.height);
  return finish(`${army.id}-general` as UnitKind, asm, [rig.bones.root], rig, [rig], undefined, pose, {
    prop: rig.bones.prop,
  });
}

// ---------------------------------------------------------------------------
// horse 傌/馬 — quadruped + rider with diagonal polearm
// ---------------------------------------------------------------------------

function buildHorseUnit(army: Army): BuiltUnit {
  const quad = buildQuadrupedRig(
    {
      bodyY: 0.5,
      bodyLen: 0.54,
      bodyR: 0.15,
      legLen: 0.4,
      trackW: 0.17,
      neckLen: 0.21,
      neckPitchDeg: 52,
      headLen: 0.17,
      tailLen: 0.24,
    },
    { origin: new THREE.Vector3(0, BASE, 0) },
  );
  const seatY = BASE + 0.5 + 0.15 * 1.3;
  const rp = defaultProportions(0.56, { headScale: 1.05, shoulderWidth: 0.19, stanceWidth: 0.11 });
  const rider = buildHumanoidRig(rp, {
    origin: new THREE.Vector3(0, seatY - rp.legLength, 0.05),
    namePrefix: 'r_',
  });
  parentTo(rider.bones.root, quad.bones.qRoot);
  const allBones = [...quad.list, ...rider.list];
  const asm = new UnitAssembler(allBones);
  addHorse(asm, quad, army, { barding: true, saddle: true });
  // Rider: the full armoured figure. NO war-skirt — the thighs are rotated
  // 1.25 rad forward to sit the man on the barrel, and a pelvis-bound
  // flared skirt would swing straight through them.
  armoredFigure(asm, rider, army, { broad: 1.05, skirt: false });
  addPlinth(asm, army, quad.bones.qRoot);
  const pose = (): void => {
    // seat the rider: thighs forward + spread, shins down against the barrel
    rider.bones.thighL.rotation.set(-1.25, 0, 0.62);
    rider.bones.thighR.rotation.set(-1.25, 0, -0.62);
    rider.bones.shinL.rotation.set(1.28, 0, -0.35);
    rider.bones.shinR.rotation.set(1.28, 0, 0.35);
    rider.bones.footL.rotation.x = 0.55;
    rider.bones.footR.rotation.x = 0.55;
    // left hand forward to the reins
    rider.bones.upperArmL.rotation.set(-0.45, 0, -0.15);
    rider.bones.forearmL.rotation.set(-0.95, 0.25, 0);
    // right arm carries the polearm
    rider.bones.upperArmR.rotation.set(-0.3, 0, 0.28);
    rider.bones.forearmR.rotation.set(-0.55, -0.15, 0);
    rider.bones.spine1.rotation.x = -0.04;
    // horse life: slight head turn, tail sway
    quad.bones.qHead.rotation.y = 0.16;
    quad.bones.tail1.rotation.z = 0.2;
  };
  // diagonal polearm through the posed right hand
  {
    pose();
    const handM = boneMatrix(rider.bones.prop);
    for (const b of allBones) b.rotation.set(0, 0, 0);
    const hand = new THREE.Vector3().setFromMatrixPosition(handM);
    const dir = new THREE.Vector3(-0.38, 1, 0.14).normalize();
    const gripFrac = 0.42;
    const L = 0.92;
    const base = hand.clone().addScaledVector(dir, -gripFrac * L);
    const place = new THREE.Matrix4()
      .makeTranslation(base.x, base.y, base.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir),
      ));
    const sink = posedSink(asm, allBones, rider.bones.prop, pose);
    const placed: RigidSink = {
      rigid: (f, g, b) => {
        g.applyMatrix4(place);
        sink.rigid(f, g, b);
      },
    };
    if (army.line === 'square') addJi(placed, rider, new THREE.Vector3(0, 0, 0), L);
    else addGlaive(placed, rider, new THREE.Vector3(0, 0, 0), L);
  }
  // reins: bit → left-hand rest position, authored at REST and organically
  // bound so the posed hand carries its end (contact stays true under pose)
  {
    const hb = quad.pos('qHead');
    const bit = hb.clone().add(new THREE.Vector3(0, -0.05, 0.1));
    const hand = rider.pos('prop2');
    const { sweepTube } = requireCommon();
    const rein = sweepTube(
      [bit, bit.clone().lerp(hand, 0.5).add(new THREE.Vector3(0, -0.02, 0.02)), hand],
      0.0055,
      4,
    );
    asm.organic('leather', rein, { qHead: quad.bones.qHead, prop2: rider.bones.prop2 }, {
      qHead: 0.02,
      prop2: 0.015,
    });
  }
  return finish(
    `${army.id}-horse` as UnitKind,
    asm,
    [quad.bones.qRoot],
    rider,
    [rider],
    quad.bones as unknown as Record<string, THREE.Bone>,
    pose,
    { prop: rider.bones.prop },
  );
}

// lazy import indirection to avoid circular-import noise in the parts barrel
import * as commonParts from './parts/common';
function requireCommon(): typeof commonParts {
  return commonParts;
}

// ---------------------------------------------------------------------------
// elephant 相/象 — mass + trunk + tusks + platform + mahout
// ---------------------------------------------------------------------------

function buildElephantUnit(army: Army): BuiltUnit {
  const quad = buildQuadrupedRig(
    {
      bodyY: 0.62,
      bodyLen: 0.62,
      bodyR: 0.26,
      legLen: 0.44,
      trackW: 0.3,
      neckLen: 0.1,
      neckPitchDeg: 15,
      headLen: 0.24,
      tailLen: 0.26,
      elephant: true,
    },
    { origin: new THREE.Vector3(0, BASE, 0) },
  );
  const mp = defaultProportions(0.48, { headScale: 1.1, shoulderWidth: 0.16, stanceWidth: 0.1 });
  const seatY = BASE + 0.62 + 0.26 * 0.62;
  const mahout = buildHumanoidRig(mp, {
    origin: new THREE.Vector3(0, seatY - mp.legLength, 0.62 * 0.34),
    namePrefix: 'm_',
  });
  parentTo(mahout.bones.root, quad.bones.qChest);
  const allBones = [...quad.list, ...mahout.list];
  const asm = new UnitAssembler(allBones);
  addElephant(asm, quad, army);
  // Mahout: armoured like the rest of the cast, no skirt (he straddles the
  // neck), no ornament band — his waist is behind the elephant's skull from
  // every camera the player ever uses.
  armoredFigure(asm, mahout, army, { skirt: false, motif: false });
  addPlinth(asm, army, quad.bones.qRoot);
  // back banner on the platform rear
  addStandard(
    asm,
    quad.bones.qRoot,
    army,
    new THREE.Vector3(0, BASE + 0.62 + 0.26 * 1.24, -0.62 * 0.24),
    0.5,
  );
  const pose = (): void => {
    // mahout astride the neck
    mahout.bones.thighL.rotation.set(-1.3, 0, 0.85);
    mahout.bones.thighR.rotation.set(-1.3, 0, -0.85);
    mahout.bones.shinL.rotation.set(1.35, 0, -0.5);
    mahout.bones.shinR.rotation.set(1.35, 0, 0.5);
    mahout.bones.upperArmL.rotation.set(-0.55, 0, -0.2);
    mahout.bones.forearmL.rotation.x = -0.7;
    mahout.bones.upperArmR.rotation.set(-0.7, 0, 0.3);
    mahout.bones.forearmR.rotation.x = -0.85;
    // slight trunk sway + ear flare (the forward curl is authored in)
    quad.bones.trunk2.rotation.x = 0.06;
    quad.bones.trunk3.rotation.x = 0.1;
    quad.bones.earL.rotation.y = 0.18;
    quad.bones.earR.rotation.y = -0.18;
    quad.bones.qHead.rotation.x = 0.04;
    quad.bones.tail1.rotation.z = -0.15;
  };
  // mahout goad (short hooked staff) in posed right hand
  {
    const sink = posedSink(asm, allBones, mahout.bones.prop, pose);
    pose();
    const handM = boneMatrix(mahout.bones.prop);
    for (const b of allBones) b.rotation.set(0, 0, 0);
    const hand = new THREE.Vector3().setFromMatrixPosition(handM);
    const { shaft, sweepTube } = requireCommon();
    const staff = shaft(0.008, 0.3, 6, 1);
    xf(staff, { r: [0.5, 0, 0] });
    xf(staff, { p: [hand.x, hand.y + 0.05, hand.z + 0.05] });
    sink.rigid('timber', staff, mahout.bones.prop);
    const hook = sweepTube(
      [
        new THREE.Vector3(hand.x, hand.y + 0.19, hand.z + 0.12),
        new THREE.Vector3(hand.x, hand.y + 0.22, hand.z + 0.15),
        new THREE.Vector3(hand.x, hand.y + 0.19, hand.z + 0.18),
      ],
      [0.006, 0.005, 0.002],
      4,
    );
    sink.rigid('gold', hook, mahout.bones.prop);
  }
  return finish(
    `${army.id}-elephant` as UnitKind,
    asm,
    [quad.bones.qRoot],
    mahout,
    [mahout],
    quad.bones as unknown as Record<string, THREE.Bone>,
    pose,
    { prop: mahout.bones.prop },
  );
}

// ---------------------------------------------------------------------------
// chariot 俥/車 — widest: wheels + cab + canopy + pony team + driver
// ---------------------------------------------------------------------------

function buildChariotUnit(army: Army): BuiltUnit {
  const mb = makeChariotBones();
  // ponies ride tall and wide: heads/necks crane ABOVE the cab front rail
  // (floorY + wallH ≈ 0.56) and barrels sit proud of the cab sides so the
  // draft team breaks the car-box outline from front views — without them
  // the head-on silhouette reads as a barrel between two wheels (a cannon)
  const ponyQ = {
    bodyY: 0.45,
    bodyLen: 0.32,
    bodyR: 0.115,
    legLen: 0.36,
    trackW: 0.12,
    // steeper, shorter necks: heads still crane ABOVE the cab rail for the
    // front silhouette, but the team's noses stay inside this square —
    // full-length necks at 60° reached ~0.86 forward and gored any piece
    // standing on the square ahead (round-2 characters defect)
    neckLen: 0.22,
    neckPitchDeg: 68,
    headLen: 0.1,
    tailLen: 0.16,
  };
  const ponyL = buildQuadrupedRig(ponyQ, { origin: new THREE.Vector3(0.225, 0, 0.22), namePrefix: 'pL_' });
  const ponyR = buildQuadrupedRig(ponyQ, { origin: new THREE.Vector3(-0.225, 0, 0.22), namePrefix: 'pR_' });
  const dp = defaultProportions(0.5, { headScale: 1.08, shoulderWidth: 0.17, stanceWidth: 0.1 });
  const driver = buildHumanoidRig(dp, {
    origin: new THREE.Vector3(0, CHARIOT.floorY + 0.005, CHARIOT.axleZ + 0.06),
    namePrefix: 'd_',
  });
  parentTo(driver.bones.root, mb.mRoot);
  parentTo(ponyL.bones.qRoot, mb.mRoot);
  parentTo(ponyR.bones.qRoot, mb.mRoot);
  const allBones = [...mb.list, ...ponyL.list, ...ponyR.list, ...driver.list];
  const asm = new UnitAssembler(allBones);
  addChariot(asm, mb, army);
  addHorse(asm, ponyL, army, { saddle: false, pony: true });
  addHorse(asm, ponyR, army, { saddle: false, pony: true });
  // Driver: standing in the cab, so he keeps the war-skirt — but a short
  // one, because the cab rail crosses him at the hip and a long hem would
  // be a fringe of plates hanging through the floor.
  armoredFigure(asm, driver, army, { skirtLen: 0.7, motif: false });
  addPlinth(asm, army, mb.mRoot);
  // rein lines: pony bits → driver hand area (static, driver hands posed onto them)
  {
    const { sweepTube } = requireCommon();
    for (const [pony, s] of [[ponyL, 1], [ponyR, -1]] as [QuadrupedRig, number][]) {
      const hb = pony.pos('qHead');
      const bit = hb.clone().add(new THREE.Vector3(0, -0.035, 0.06));
      const handAt = new THREE.Vector3(s * 0.05, CHARIOT.floorY + dp.height * 0.56, CHARIOT.axleZ + 0.2);
      const rein = sweepTube(
        [bit, bit.clone().lerp(handAt, 0.5).add(new THREE.Vector3(0, -0.045, 0)), handAt],
        0.005,
        4,
      );
      asm.organic('leather', rein, { qHead: pony.bones.qHead, mRoot: mb.mRoot } as Record<string, THREE.Bone>, {
        qHead: 0.02,
        mRoot: 0.4,
      });
    }
  }
  const pose = (): void => {
    driver.bones.upperArmL.rotation.set(-0.55, 0, -0.12);
    driver.bones.upperArmR.rotation.set(-0.55, 0, 0.12);
    driver.bones.forearmL.rotation.set(-0.85, 0.15, 0);
    driver.bones.forearmR.rotation.set(-0.85, -0.15, 0);
    driver.bones.spine1.rotation.x = 0.05;
    // pony head toss asymmetry — tossed OUTWARD so the raised heads crest
    // the silhouette as two stalks flanking the canopy pole, not one blob
    ponyL.bones.qHead.rotation.y = 0.28;
    ponyR.bones.qHead.rotation.y = -0.22;
    ponyL.bones.tail1.rotation.z = 0.18;
    ponyR.bones.tail1.rotation.z = -0.14;
  };
  return finish(
    `${army.id}-chariot` as UnitKind,
    asm,
    [mb.mRoot],
    driver,
    [driver],
    { mRoot: mb.mRoot, wheelL: mb.wheelL, wheelR: mb.wheelR },
    pose,
    { wheelL: mb.wheelL, wheelR: mb.wheelR },
  );
}

// ---------------------------------------------------------------------------
// cannon 炮/砲 — traction trebuchet + crewman at the pull ropes
// ---------------------------------------------------------------------------

function buildCannonUnit(army: Army): BuiltUnit {
  const tb = makeTrebuchetBones();
  const cp = defaultProportions(0.53, { headScale: 1.1, shoulderWidth: 0.18, stanceWidth: 0.12 });
  const crew = buildHumanoidRig(cp, {
    origin: new THREE.Vector3(0.14, 0, TREB.sledL * 0.66),
    namePrefix: 'c_',
  });
  const allBones = [...tb.list, ...crew.list];
  const asm = new UnitAssembler(allBones);
  addTrebuchet(asm, tb, army);
  // Crewman: the only figure on the board hauling on something, so he is
  // built full — the player's eye goes to him when the machine fires.
  armoredFigure(asm, crew, army, { skirtLen: 0.8 });
  addPlinth(asm, army, tb.tBase);
  const pose = (): void => {
    // face the machine (authored facing +Z; machine is at -Z from the crew)
    crew.bones.root.rotation.y = Math.PI;
    // reach forward-down to the grab bar, leaning back slightly
    crew.bones.upperArmL.rotation.set(-0.8, 0, -0.5);
    crew.bones.upperArmR.rotation.set(-0.8, 0, 0.5);
    crew.bones.forearmL.rotation.set(-0.3, 0.25, 0);
    crew.bones.forearmR.rotation.set(-0.3, -0.25, 0);
    crew.bones.spine1.rotation.x = -0.14;
    crew.bones.head.rotation.x = -0.15;
  };
  // crew grip ropes: grab bar → rest hands; organic bind lets the posed
  // hands carry the rope ends so the grip contact stays true
  {
    const { sweepTube } = requireCommon();
    const bar = armButt().add(new THREE.Vector3(0, -0.06, 0.13));
    for (const [hb, key] of [[crew.bones.prop2, 'prop2'], [crew.bones.prop, 'prop']] as [THREE.Bone, string][]) {
      const hand = (hb.userData.rest as THREE.Vector3).clone();
      const rope = sweepTube(
        [bar.clone().add(new THREE.Vector3(hand.x > bar.x ? 0.05 : -0.05, 0, 0)), hand],
        0.0055,
        4,
      );
      asm.organic('leather', rope, { tArm: tb.tArm, [key]: hb }, { tArm: 0.03, [key]: 0.012 });
    }
  }
  return finish(
    `${army.id}-cannon` as UnitKind,
    asm,
    [tb.tBase, crew.bones.root],
    crew,
    [crew],
    { tBase: tb.tBase, tArm: tb.tArm, tSling: tb.tSling },
    pose,
    { tArm: tb.tArm },
  );
}

// ---------------------------------------------------------------------------

export function buildUnit(kind: UnitKind): BuiltUnit {
  const army = kind.startsWith('han') ? HAN : CHU;
  const type = kind.split('-')[1];
  switch (type) {
    case 'soldier':
      return buildSoldier(army);
    case 'advisor':
      return buildAdvisor(army);
    case 'general':
      return buildGeneral(army);
    case 'horse':
      return buildHorseUnit(army);
    case 'elephant':
      return buildElephantUnit(army);
    case 'chariot':
      return buildChariotUnit(army);
    case 'cannon':
      return buildCannonUnit(army);
    default:
      throw new Error(`unknown unit kind ${kind}`);
  }
}

export const ALL_KINDS: UnitKind[] = [
  'han-soldier', 'han-advisor', 'han-elephant', 'han-horse', 'han-chariot', 'han-cannon', 'han-general',
  'chu-soldier', 'chu-advisor', 'chu-elephant', 'chu-horse', 'chu-chariot', 'chu-cannon', 'chu-general',
];
