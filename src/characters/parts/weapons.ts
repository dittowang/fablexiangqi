/**
 * Weapons + shields + standards. Heads are hand-authored BufferGeometry
 * (leaf blades, crescents) on faceted hex hafts. All rigid to prop bones
 * (or forearm for strapped shields).
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { RigidSink } from '../assembler';
import type { HumanoidRig } from '../rig';
import { crescentBlade } from './armor';
import {
  bevelExtrude,
  chamferRect,
  facetedLathe,
  leafBlade,
  mergeGeos,
  ring,
  shaft,
  slab,
  xf,
} from './common';

/**
 * 矛 short spear standing vertically: butt at (x, yBase, z), total length L.
 * Returns geometries via asm; haft timber, head + collar gold-adjacent.
 */
export function addSpear(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  const r = L * 0.011;
  const haft = shaft(r, L * 0.9, 6);
  xf(haft, { p: [at.x, at.y + L * 0.45, at.z] });
  asm.rigid('timber', haft, bone);
  const head = leafBlade(L * 0.13, L * 0.042, L * 0.018);
  xf(head, { p: [at.x, at.y + L * 0.885, at.z] });
  asm.rigid('ivory', head, bone);
  const collar = ring(r * 1.35, r * 0.5, 6);
  xf(collar, { p: [at.x, at.y + L * 0.875, at.z] });
  asm.rigid('gold', collar, bone);
  const butt = facetedLathe([[r * 1.3, 0], [r * 1.1, L * 0.02], [0, L * 0.028]], 6);
  xf(butt, { p: [at.x, at.y, at.z] });
  asm.rigid('gold', butt, bone);
}

/** 戟 ji halberd: spear point + crescent side blade. Vertical at `at`. */
export function addJi(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  addSpear(asm, rig, at, L, bone);
  // crescent 戈 blade mounted sideways just under the point
  const cres = crescentBlade(L * 0.1, L * 0.028, L * 0.012);
  xf(cres, { r: [0, 0, Math.PI / 2] }); // blade extends +? — lay horizontal
  xf(cres, { p: [at.x, at.y + L * 0.83, at.z] });
  asm.rigid('ivory', cres, bone);
  const lash = ring(L * 0.015, L * 0.006, 6);
  xf(lash, { p: [at.x, at.y + L * 0.82, at.z] });
  asm.rigid('leather', lash, bone);
}

/** Long-hafted glaive (Chu riders): big crescent on a hex haft. */
export function addGlaive(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  const r = L * 0.012;
  const haft = shaft(r, L * 0.82, 6);
  xf(haft, { p: [at.x, at.y + L * 0.41, at.z] });
  asm.rigid('timber', haft, bone);
  // crescent stays in the XY plane so the curve reads in silhouette
  const blade = crescentBlade(L * 0.2, L * 0.05, L * 0.016);
  xf(blade, { p: [at.x - L * 0.02, at.y + L * 0.8, at.z] });
  asm.rigid('ivory', blade, bone);
  const collar = ring(r * 1.4, r * 0.5, 6);
  xf(collar, { p: [at.x, at.y + L * 0.8, at.z] });
  asm.rigid('gold', collar, bone);
  const butt = facetedLathe([[r * 1.3, 0], [r * 1.05, L * 0.02], [0, L * 0.026]], 6);
  xf(butt, { p: [at.x, at.y, at.z] });
  asm.rigid('gold', butt, bone);
}

/** 剑 jian held point-down in a hand (generals). `at` = grip center. */
export function addJianDown(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  const blade = leafBlade(L * 0.72, L * 0.085, L * 0.03, 0.12);
  xf(blade, { r: [Math.PI, 0, 0] }); // point down
  xf(blade, { p: [at.x, at.y - L * 0.06, at.z] });
  asm.rigid('ivory', blade, bone);
  const guard = slab(L * 0.14, L * 0.035, L * 0.05);
  xf(guard, { p: [at.x, at.y - L * 0.05, at.z] });
  asm.rigid('gold', guard, bone);
  const grip = shaft(L * 0.022, L * 0.14, 6, 1);
  xf(grip, { p: [at.x, at.y + L * 0.02, at.z] });
  asm.rigid('leather', grip, bone);
  const pommel = facetedLathe([[0, 0], [L * 0.03, L * 0.012], [L * 0.03, L * 0.03], [0, L * 0.04]], 6);
  xf(pommel, { p: [at.x, at.y + L * 0.09, at.z] });
  asm.rigid('gold', pommel, bone);
}

/** 刀 dao held point-down (Chu general): curved single-edge. */
export function addDaoDown(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  const blade = crescentBlade(L * 0.68, L * 0.075, L * 0.022);
  xf(blade, { r: [Math.PI, 0, 0] });
  xf(blade, { p: [at.x, at.y - L * 0.06, at.z] });
  asm.rigid('ivory', blade, bone);
  const guard = facetedLathe([[L * 0.055, 0], [L * 0.06, L * 0.015], [L * 0.045, L * 0.028], [0, L * 0.032]], 8);
  xf(guard, { p: [at.x, at.y - L * 0.06, at.z] });
  asm.rigid('gold', guard, bone);
  const grip = shaft(L * 0.022, L * 0.15, 6, 1);
  xf(grip, { p: [at.x, at.y + L * 0.02, at.z] });
  asm.rigid('leather', grip, bone);
}

/** Han square tower shield strapped on the left forearm. */
export function addTowerShield(asm: RigidSink, rig: HumanoidRig): void {
  const p = rig.p;
  const el = rig.pos('forearmL');
  const wr = rig.pos('handL');
  const mid = el.clone().add(wr).multiplyScalar(0.5);
  const w = 0.24 * p.height, h = 0.46 * p.height;
  const geos: THREE.BufferGeometry[] = [];
  const board = bevelExtrude(chamferRect(w, h, w * 0.12), 0.014 * p.height, 0.008 * p.height);
  geos.push(board);
  // horizontal ribs
  for (const dy of [-h * 0.28, 0, h * 0.28]) {
    const rib = slab(w * 0.92, h * 0.05, 0.02 * p.height, 0.004 * p.height);
    xf(rib, { p: [0, dy, 0.012 * p.height] });
    geos.push(rib);
  }
  const g = mergeGeos(geos);
  xf(g, { r: [0, 0.14, 0] });
  xf(g, { p: [mid.x + 0.04 * p.height, mid.y + 0.02 * p.height, mid.z + 0.035 * p.height] });
  asm.rigid('lacquerRed', g, rig.bones.forearmL);
  const boss = facetedLathe([[0.035 * p.height, 0], [0.028 * p.height, 0.014 * p.height], [0, 0.02 * p.height]], 4, Math.PI / 4);
  xf(boss, { r: [Math.PI / 2, 0.14, 0] });
  xf(boss, { p: [mid.x + 0.04 * p.height, mid.y + 0.02 * p.height, mid.z + 0.048 * p.height] });
  asm.rigid('gold', boss, rig.bones.forearmL);
}

/** Chu round shield strapped on the left forearm. */
export function addRoundShield(asm: RigidSink, rig: HumanoidRig): void {
  const p = rig.p;
  const el = rig.pos('forearmL');
  const wr = rig.pos('handL');
  const mid = el.clone().add(wr).multiplyScalar(0.5);
  const R = 0.19 * p.height;
  const disc = facetedLathe(
    [
      [0, 0],
      [R * 0.55, 0.004 * p.height],
      [R * 0.92, 0.012 * p.height],
      [R, 0.024 * p.height],
      [R * 0.9, 0.03 * p.height],
      [R * 0.5, 0.02 * p.height],
      [0, 0.016 * p.height],
    ],
    10,
  );
  xf(disc, { r: [Math.PI / 2 + 0.12, 0, 0.1] });
  // face outward (+X side of body → rotate so disc plane ~ vertical facing +X)
  xf(disc, { r: [0, 0, -Math.PI / 2] });
  xf(disc, { p: [mid.x + 0.04 * p.height, mid.y + 0.02 * p.height, mid.z + 0.01 * p.height] });
  asm.rigid('lacquerBlack', disc, rig.bones.forearmL);
  const boss = facetedLathe([[0.04 * p.height, 0], [0.032 * p.height, 0.016 * p.height], [0.012 * p.height, 0.024 * p.height], [0, 0.026 * p.height]], 8);
  xf(boss, { r: [0, 0, -Math.PI / 2] });
  xf(boss, { p: [mid.x + 0.055 * p.height, mid.y + 0.02 * p.height, mid.z + 0.01 * p.height] });
  asm.rigid('gold', boss, rig.bones.forearmL);
}

/**
 * Standard/banner: pole + crossbar + stiff hanging pennant with a recessed
 * square panel (seal glyph placeholder, wired at integration).
 * `base` = pole foot; `H` = pole height. Bound rigid to `bone`.
 */
export function addStandard(
  asm: RigidSink,
  bone: THREE.Bone,
  army: Army,
  base: THREE.Vector3,
  H: number,
): void {
  const r = H * 0.012;
  const pole = shaft(r, H, 6);
  xf(pole, { p: [base.x, base.y + H / 2, base.z] });
  asm.rigid('timber', pole, bone);
  const finial = army.square
    ? facetedLathe([[0, 0], [r * 2.4, r * 1.2], [r * 2.4, r * 3], [0, r * 4]], 4, Math.PI / 4)
    : facetedLathe([[0, 0], [r * 2.2, r * 2], [r * 1.2, r * 3.4], [r * 2, r * 4.4], [0, r * 6]], 6);
  xf(finial, { p: [base.x, base.y + H, base.z] });
  asm.rigid('gold', finial, bone);
  const barLen = H * 0.28;
  const bar = shaft(r * 0.8, barLen, 6);
  xf(bar, { r: [0, 0, Math.PI / 2] });
  xf(bar, { p: [base.x - barLen * 0.32, base.y + H * 0.965, base.z] });
  asm.rigid('timber', bar, bone);
  // pennant — stiff panel hanging from the bar
  const pw = H * 0.22, ph = H * 0.3;
  const px = base.x - barLen * 0.42;
  const py = base.y + H * 0.955;
  const panelShape = army.square
    ? chamferRect(pw, ph, pw * 0.06)
    : (() => {
        // Chu: swallow-tail bottom edge
        const s = new THREE.Shape();
        s.moveTo(-pw / 2, ph / 2);
        s.lineTo(pw / 2, ph / 2);
        s.lineTo(pw / 2, -ph / 2);
        s.lineTo(pw * 0.16, -ph * 0.3);
        s.lineTo(-pw * 0.16, -ph * 0.5);
        s.lineTo(-pw / 2, -ph * 0.34);
        s.closePath();
        return s;
      })();
  const pen = bevelExtrude(panelShape, H * 0.012, H * 0.005, 3);
  xf(pen, { p: [px, py - ph / 2 - H * 0.01, base.z] });
  asm.rigid(army.clothAlt, pen, bone);
  // recessed square seal panel — gold frame + sunken ivory plate
  const fw = pw * 0.56;
  const frameShape = chamferRect(fw, fw, fw * 0.08);
  frameShape.holes.push(
    new THREE.Path().setFromPoints(
      [
        new THREE.Vector2(-fw * 0.38, -fw * 0.38),
        new THREE.Vector2(fw * 0.38, -fw * 0.38),
        new THREE.Vector2(fw * 0.38, fw * 0.38),
        new THREE.Vector2(-fw * 0.38, fw * 0.38),
      ],
    ),
  );
  const frame = bevelExtrude(frameShape, H * 0.008, H * 0.003, 2);
  xf(frame, { p: [px, py - ph * 0.48 - H * 0.01, base.z + H * 0.018] });
  asm.rigid('gold', frame, bone);
  const inset = slab(fw * 0.76, fw * 0.76, H * 0.006, fw * 0.05);
  xf(inset, { p: [px, py - ph * 0.48 - H * 0.01, base.z + H * 0.0155] });
  asm.rigid('ivory', inset, bone);
}
