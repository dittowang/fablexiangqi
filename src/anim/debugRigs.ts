/**
 * Debug stand-in rigs for the animation stage (?anim=1) — segmented faceted
 * box-volumes skinned rigidly to the SHARED bone layouts (ARCHITECTURE.md
 * humanoid + quadruped bone names). These are crude armature-visualizers,
 * NOT character art: the characters agent ships the real bodies; clips
 * authored here replay on those rigs because only the bone names and the
 * rest conventions (see clips.ts) are shared.
 *
 * All meshes use makeGongbiMaterial families and are tagged
 * userData.silhouette = 'unit'.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import type { MaterialFamily } from '../core/palette';
import type { HumanoidMeasure } from './humanoidClips';
import type { QuadMeasure } from './quadrupedClips';

export interface DebugRig {
  /** rig root group — add to scene, move/rotate this */
  root: THREE.Group;
  bones: Map<string, THREE.Bone>;
  kind: 'humanoid' | 'horse' | 'elephant';
  humanoid?: HumanoidMeasure;
  quad?: QuadMeasure;
}

interface Seg {
  bone: string;
  /** bind-space center */
  c: [number, number, number];
  /** box size */
  s: [number, number, number];
  f: MaterialFamily;
}

type Joint = [name: string, parent: string | null, world: [number, number, number]];

function buildRig(joints: Joint[], segs: Seg[], kind: DebugRig['kind']): DebugRig {
  const root = new THREE.Group();
  root.name = `debug-${kind}`;
  const bones = new Map<string, THREE.Bone>();
  const world = new Map<string, [number, number, number]>();
  const order: THREE.Bone[] = [];
  for (const [name, parent, w] of joints) {
    const b = new THREE.Bone();
    b.name = name;
    world.set(name, w);
    if (parent) {
      const pw = world.get(parent)!;
      b.position.set(w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]);
      bones.get(parent)!.add(b);
    } else {
      b.position.set(...w);
      root.add(b);
    }
    bones.set(name, b);
    order.push(b);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(order);
  const index = new Map(order.map((b, i) => [b.name, i]));

  // group segments by material family → one SkinnedMesh per family
  const byFamily = new Map<MaterialFamily, THREE.BufferGeometry[]>();
  for (const seg of segs) {
    const g = new THREE.BoxGeometry(seg.s[0], seg.s[1], seg.s[2]);
    g.translate(seg.c[0], seg.c[1], seg.c[2]);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    const bi = index.get(seg.bone);
    if (bi === undefined) throw new Error(`debugRigs: unknown bone ${seg.bone}`);
    for (let i = 0; i < n; i++) {
      si[i * 4] = bi;
      sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    let list = byFamily.get(seg.f);
    if (!list) byFamily.set(seg.f, (list = []));
    list.push(g);
  }
  for (const [family, geos] of byFamily) {
    const merged = mergeGeometries(geos, false);
    const mesh = new THREE.SkinnedMesh(merged, makeGongbiMaterial(family));
    mesh.name = `debug-${kind}-${family}`;
    mesh.userData.silhouette = 'unit';
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton);
    for (const g of geos) g.dispose();
  }
  return { root, bones, kind };
}

// ---------------------------------------------------------------------------
// humanoid
// ---------------------------------------------------------------------------

export function buildDebugHumanoid(H = 0.62): DebugRig {
  const X = 0.115 * H; // shoulder line half-width
  const HX = 0.055 * H; // hip half-width
  const joints: Joint[] = [
    ['root', null, [0, 0, 0]],
    ['pelvis', 'root', [0, 0.52 * H, 0]],
    ['spine1', 'pelvis', [0, 0.61 * H, 0]],
    ['spine2', 'spine1', [0, 0.7 * H, 0]],
    ['neck', 'spine2', [0, 0.82 * H, 0]],
    ['head', 'neck', [0, 0.87 * H, 0]],
    ['clavL', 'spine2', [0.05 * H, 0.79 * H, 0]],
    ['upperArmL', 'clavL', [X, 0.79 * H, 0]],
    ['forearmL', 'upperArmL', [X, 0.62 * H, 0]],
    ['handL', 'forearmL', [X, 0.47 * H, 0]],
    ['clavR', 'spine2', [-0.05 * H, 0.79 * H, 0]],
    ['upperArmR', 'clavR', [-X, 0.79 * H, 0]],
    ['forearmR', 'upperArmR', [-X, 0.62 * H, 0]],
    ['handR', 'forearmR', [-X, 0.47 * H, 0]],
    ['thighL', 'pelvis', [HX, 0.5 * H, 0]],
    ['shinL', 'thighL', [HX, 0.26 * H, 0]],
    ['footL', 'shinL', [HX, 0.04 * H, 0]],
    ['thighR', 'pelvis', [-HX, 0.5 * H, 0]],
    ['shinR', 'thighR', [-HX, 0.26 * H, 0]],
    ['footR', 'shinR', [-HX, 0.04 * H, 0]],
    ['prop', 'handR', [-X, 0.45 * H, 0.015 * H]],
  ];
  const segs: Seg[] = [
    { bone: 'pelvis', c: [0, 0.545 * H, 0], s: [0.2 * H, 0.1 * H, 0.11 * H], f: 'lacquerRed' },
    { bone: 'spine1', c: [0, 0.655 * H, 0], s: [0.17 * H, 0.095 * H, 0.1 * H], f: 'clothRed' },
    { bone: 'spine2', c: [0, 0.755 * H, 0], s: [0.21 * H, 0.12 * H, 0.12 * H], f: 'lacquerRed' },
    { bone: 'neck', c: [0, 0.845 * H, 0], s: [0.05 * H, 0.05 * H, 0.05 * H], f: 'skin' },
    { bone: 'head', c: [0, 0.925 * H, 0.005 * H], s: [0.11 * H, 0.12 * H, 0.11 * H], f: 'skin' },
    { bone: 'clavL', c: [0.082 * H, 0.79 * H, 0], s: [0.075 * H, 0.05 * H, 0.055 * H], f: 'lacquerRed' },
    { bone: 'clavR', c: [-0.082 * H, 0.79 * H, 0], s: [0.075 * H, 0.05 * H, 0.055 * H], f: 'lacquerRed' },
    { bone: 'upperArmL', c: [X, 0.705 * H, 0], s: [0.052 * H, 0.17 * H, 0.052 * H], f: 'clothRed' },
    { bone: 'upperArmR', c: [-X, 0.705 * H, 0], s: [0.052 * H, 0.17 * H, 0.052 * H], f: 'clothRed' },
    { bone: 'forearmL', c: [X, 0.545 * H, 0], s: [0.045 * H, 0.15 * H, 0.045 * H], f: 'leather' },
    { bone: 'forearmR', c: [-X, 0.545 * H, 0], s: [0.045 * H, 0.15 * H, 0.045 * H], f: 'leather' },
    { bone: 'handL', c: [X, 0.44 * H, 0], s: [0.045 * H, 0.06 * H, 0.05 * H], f: 'skin' },
    { bone: 'handR', c: [-X, 0.44 * H, 0], s: [0.045 * H, 0.06 * H, 0.05 * H], f: 'skin' },
    { bone: 'thighL', c: [HX, 0.38 * H, 0], s: [0.07 * H, 0.24 * H, 0.07 * H], f: 'clothRed' },
    { bone: 'thighR', c: [-HX, 0.38 * H, 0], s: [0.07 * H, 0.24 * H, 0.07 * H], f: 'clothRed' },
    { bone: 'shinL', c: [HX, 0.15 * H, 0], s: [0.055 * H, 0.22 * H, 0.055 * H], f: 'leather' },
    { bone: 'shinR', c: [-HX, 0.15 * H, 0], s: [0.055 * H, 0.22 * H, 0.055 * H], f: 'leather' },
    { bone: 'footL', c: [HX, 0.025 * H, 0.03 * H], s: [0.06 * H, 0.05 * H, 0.13 * H], f: 'leather' },
    { bone: 'footR', c: [-HX, 0.025 * H, 0.03 * H], s: [0.06 * H, 0.05 * H, 0.13 * H], f: 'leather' },
    // spear on the prop bone — shaft + head
    { bone: 'prop', c: [-X, 0.6 * H, 0.015 * H], s: [0.022 * H, 0.9 * H, 0.022 * H], f: 'timber' },
    { bone: 'prop', c: [-X, 1.08 * H, 0.015 * H], s: [0.032 * H, 0.1 * H, 0.032 * H], f: 'gold' },
  ];
  const rig = buildRig(joints, segs, 'humanoid');
  rig.humanoid = { height: H, legLen: 0.46 * H };
  return rig;
}

// ---------------------------------------------------------------------------
// quadrupeds
// ---------------------------------------------------------------------------

function quadJoints(S: number, BL: number, elephant: boolean): Joint[] {
  const lx = elephant ? 0.14 * S : 0.11 * S;
  const bx = elephant ? 0.15 * S : 0.12 * S;
  const legY1 = 0.7 * S;
  const legY2 = 0.38 * S;
  const legY3 = 0.12 * S;
  const fz = 0.3 * BL;
  const bz = -0.3 * BL;
  const joints: Joint[] = [
    ['qRoot', null, [0, 0, 0]],
    ['qChest', 'qRoot', [0, 0.72 * S, 0.25 * BL]],
    ['qNeck', 'qChest', [0, 0.8 * S, 0.42 * BL]],
    ['qHead', 'qNeck', [0, elephant ? 0.95 * S : 1.05 * S, 0.56 * BL]],
    ['legFL1', 'qChest', [lx, legY1, fz]],
    ['legFL2', 'legFL1', [lx, legY2, fz]],
    ['legFL3', 'legFL2', [lx, legY3, fz]],
    ['legFR1', 'qChest', [-lx, legY1, fz]],
    ['legFR2', 'legFR1', [-lx, legY2, fz]],
    ['legFR3', 'legFR2', [-lx, legY3, fz]],
    ['legBL1', 'qRoot', [bx, legY1 + 0.02 * S, bz]],
    ['legBL2', 'legBL1', [bx, legY2, bz]],
    ['legBL3', 'legBL2', [bx, legY3, bz]],
    ['legBR1', 'qRoot', [-bx, legY1 + 0.02 * S, bz]],
    ['legBR2', 'legBR1', [-bx, legY2, bz]],
    ['legBR3', 'legBR2', [-bx, legY3, bz]],
    ['tail1', 'qRoot', [0, 0.76 * S, -0.42 * BL]],
    ['tail2', 'tail1', [0, 0.7 * S, -0.54 * BL]],
  ];
  if (elephant) {
    joints.push(
      ['trunk1', 'qHead', [0, 0.86 * S, 0.68 * BL]],
      ['trunk2', 'trunk1', [0, 0.62 * S, 0.72 * BL]],
      ['trunk3', 'trunk2', [0, 0.4 * S, 0.72 * BL]],
      ['earL', 'qHead', [0.1 * S, 0.95 * S, 0.55 * BL]],
      ['earR', 'qHead', [-0.1 * S, 0.95 * S, 0.55 * BL]],
      ['tuskL', 'qHead', [0.06 * S, 0.78 * S, 0.66 * BL]],
      ['tuskR', 'qHead', [-0.06 * S, 0.78 * S, 0.66 * BL]],
    );
  }
  return joints;
}

function legSegs(S: number, thick: number, hide: MaterialFamily): Seg[] {
  const out: Seg[] = [];
  for (const [leg, x, z] of [
    ['legFL', 1, 1],
    ['legFR', -1, 1],
    ['legBL', 1, -1],
    ['legBR', -1, -1],
  ] as [string, number, number][]) {
    const lx = (leg.startsWith('legB') ? 0.12 : 0.11) * S * x;
    void z; // z column offset applied by the caller (front/back * 0.3 BL)
    out.push(
      { bone: `${leg}1`, c: [lx, 0.54 * S, 0], s: [thick, 0.34 * S, thick * 1.15], f: hide },
      { bone: `${leg}2`, c: [lx, 0.25 * S, 0], s: [thick * 0.8, 0.28 * S, thick * 0.9], f: hide },
      { bone: `${leg}3`, c: [lx, 0.06 * S, 0.01 * S], s: [thick * 0.9, 0.12 * S, thick * 1.1], f: 'leather' },
    );
  }
  return out;
}

export function buildDebugQuadruped(kind: 'horse' | 'elephant'): DebugRig {
  const elephant = kind === 'elephant';
  const S = elephant ? 1.0 : 0.78;
  const BL = elephant ? 1.25 * S : 1.15 * S;
  const hide: MaterialFamily = elephant ? 'elephantHide' : 'horsePale';
  const joints = quadJoints(S, BL, elephant);

  // leg boxes must sit at the leg z positions — legSegs gives centers in
  // leg-local x/y; fix z per column here
  const thick = elephant ? 0.13 * S : 0.1 * S;
  const rawLegs = legSegs(S, thick, hide);
  for (const seg of rawLegs) {
    const front = seg.bone.startsWith('legF');
    seg.c[2] += (front ? 0.3 : -0.3) * BL;
  }

  const segs: Seg[] = [
    // barrel split: rear→qRoot, front→qChest so chest pitch reads
    { bone: 'qRoot', c: [0, 0.7 * S, -0.14 * BL], s: [(elephant ? 0.5 : 0.34) * S, 0.42 * S, 0.5 * BL], f: hide },
    { bone: 'qChest', c: [0, 0.72 * S, 0.22 * BL], s: [(elephant ? 0.52 : 0.37) * S, 0.46 * S, 0.34 * BL], f: hide },
    { bone: 'qNeck', c: [0, elephant ? 0.86 * S : 0.95 * S, 0.46 * BL], s: [0.17 * S, elephant ? 0.24 * S : 0.34 * S, 0.2 * BL], f: hide },
    {
      bone: 'qHead',
      c: [0, elephant ? 0.97 * S : 1.1 * S, 0.63 * BL],
      s: elephant ? [0.3 * S, 0.26 * S, 0.24 * BL] : [0.13 * S, 0.17 * S, 0.26 * BL],
      f: hide,
    },
    { bone: 'tail1', c: [0, 0.73 * S, -0.48 * BL], s: [0.05 * S, 0.06 * S, 0.14 * BL], f: hide },
    { bone: 'tail2', c: [0, 0.67 * S, -0.6 * BL], s: [0.04 * S, 0.05 * S, 0.12 * BL], f: hide },
    // caparison strip over the back — reads sway/bob against the hide
    { bone: elephant ? 'qChest' : 'qRoot', c: [0, 0.93 * S, 0.04 * BL], s: [0.4 * S, 0.05 * S, 0.42 * BL], f: 'clothGreen' },
    ...rawLegs,
  ];
  if (elephant) {
    segs.push(
      { bone: 'trunk1', c: [0, 0.76 * S, 0.7 * BL], s: [0.1 * S, 0.24 * S, 0.1 * S], f: hide },
      { bone: 'trunk2', c: [0, 0.52 * S, 0.72 * BL], s: [0.085 * S, 0.22 * S, 0.085 * S], f: hide },
      { bone: 'trunk3', c: [0, 0.31 * S, 0.72 * BL], s: [0.07 * S, 0.2 * S, 0.07 * S], f: hide },
      { bone: 'earL', c: [0.2 * S, 0.93 * S, 0.53 * BL], s: [0.2 * S, 0.24 * S, 0.045 * S], f: hide },
      { bone: 'earR', c: [-0.2 * S, 0.93 * S, 0.53 * BL], s: [0.2 * S, 0.24 * S, 0.045 * S], f: hide },
      { bone: 'tuskL', c: [0.06 * S, 0.72 * S, 0.72 * BL], s: [0.045 * S, 0.05 * S, 0.16 * S], f: 'ivory' },
      { bone: 'tuskR', c: [-0.06 * S, 0.72 * S, 0.72 * BL], s: [0.045 * S, 0.05 * S, 0.16 * S], f: 'ivory' },
    );
  }
  const rig = buildRig(joints, segs, kind);
  rig.quad = { shoulderH: 0.72 * S, legLen: 0.58 * S };
  return rig;
}
