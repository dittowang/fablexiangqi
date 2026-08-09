/**
 * Weapons + shields + standards. Heads are hand-authored BufferGeometry
 * (leaf blades, crescents) on faceted hex hafts. All rigid to prop bones
 * (or forearm for strapped shields).
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { RigidSink } from '../assembler';
import type { HumanoidRig } from '../rig';
import { crescentBlade, motifRing, motifStrip } from './armor';
import {
  bevelExtrude,
  chamferRect,
  facetedLathe,
  leafBlade,
  loftTube,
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

/**
 * 戈 dagger-axe standing on its butt at `at`, total length L — the Chu
 * infantry weapon. A CURVED 援 blade projects forward near the top with a
 * 胡 hook dropping alongside the haft, so the head reads as a hook against
 * the Han spear's straight point while the shaft keeps the same vertical
 * silhouette mass (piece type first, army second).
 */
export function addGe(
  asm: RigidSink,
  rig: HumanoidRig,
  at: THREE.Vector3,
  L: number,
  bone = rig.bones.prop,
): void {
  const r = L * 0.011;
  const haft = shaft(r, L * 0.96, 8);
  xf(haft, { p: [at.x, at.y + L * 0.48, at.z] });
  asm.rigid('timber', haft, bone);
  // 援 — slender forward blade, curving up to the point
  const blade = new THREE.Shape();
  blade.moveTo(0, -0.008 * L);
  blade.quadraticCurveTo(0.07 * L, 0.000 * L, 0.145 * L, 0.024 * L);
  blade.lineTo(0.138 * L, 0.040 * L);
  blade.quadraticCurveTo(0.065 * L, 0.026 * L, 0.004 * L, 0.030 * L);
  blade.closePath();
  const bg = bevelExtrude(blade, L * 0.010, L * 0.003, 5);
  xf(bg, { r: [0, -Math.PI / 2, 0] }); // shape +X → world +Z (forward)
  xf(bg, { p: [at.x, at.y + L * 0.905, at.z + r * 0.6] });
  asm.rigid('ivory', bg, bone);
  // 胡 — the hook dropping down the front of the haft
  const hu = new THREE.Shape();
  hu.moveTo(0.014 * L, 0);
  hu.quadraticCurveTo(0.026 * L, -0.032 * L, 0.014 * L, -0.068 * L);
  hu.lineTo(-0.002 * L, -0.062 * L);
  hu.quadraticCurveTo(0.008 * L, -0.032 * L, -0.002 * L, 0);
  hu.closePath();
  const hg = bevelExtrude(hu, L * 0.009, L * 0.003, 5);
  xf(hg, { r: [0, -Math.PI / 2, 0] });
  xf(hg, { p: [at.x, at.y + L * 0.905, at.z + r * 1.1] });
  asm.rigid('ivory', hg, bone);
  // binding lashes + butt ferrule
  for (const dy of [0.868, 0.925]) {
    const lash = ring(r * 1.4, r * 0.42, 8);
    xf(lash, { p: [at.x, at.y + L * dy, at.z] });
    asm.rigid('gold', lash, bone);
  }
  const butt = facetedLathe([[r * 1.3, 0], [r * 1.1, L * 0.02], [0, L * 0.03]], 8);
  xf(butt, { p: [at.x, at.y, at.z] });
  asm.rigid('gold', butt, bone);
  // tassel under the head — Chu curled termination
  const tassel = loftTube(
    [
      new THREE.Vector3(at.x, at.y + L * 0.845, at.z),
      new THREE.Vector3(at.x + r * 1.3, at.y + L * 0.805, at.z + r * 0.7),
      new THREE.Vector3(at.x + r * 2.1, at.y + L * 0.775, at.z + r * 0.3),
    ],
    [r * 0.85, r * 0.75, r * 0.18],
    6,
    { smooth: 1 },
  );
  asm.rigid('clothGreen', tassel, bone);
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

/**
 * Han square tower shield strapped on the left forearm — right angles,
 * level ribs, a 回纹 meander across the middle register.
 */
export function addTowerShield(asm: RigidSink, rig: HumanoidRig, army?: Army): void {
  const p = rig.p;
  const el = rig.pos('forearmL');
  const wr = rig.pos('handL');
  const mid = el.clone().add(wr).multiplyScalar(0.5);
  const w = 0.24 * p.height, h = 0.46 * p.height;
  const at: [number, number, number] = [
    mid.x + 0.04 * p.height,
    mid.y + 0.02 * p.height,
    mid.z + 0.035 * p.height,
  ];
  const geos: THREE.BufferGeometry[] = [];
  const board = bevelExtrude(chamferRect(w, h, w * 0.12), 0.014 * p.height, 0.008 * p.height);
  geos.push(board);
  for (const dy of [-h * 0.30, h * 0.30]) {
    const rib = slab(w * 0.92, h * 0.05, 0.02 * p.height, 0.004 * p.height);
    xf(rib, { p: [0, dy, 0.012 * p.height] });
    geos.push(rib);
  }
  const g = mergeGeos(geos);
  xf(g, { r: [0, 0.14, 0] });
  xf(g, { p: at });
  asm.rigid('lacquerRed', g, rig.bones.forearmL);
  if (army) {
    const strip = motifStrip(army, w * 0.9, h * 0.13, 0.008 * p.height, 6);
    xf(strip, { p: [0, 0, 0.012 * p.height] });
    xf(strip, { r: [0, 0.14, 0] });
    xf(strip, { p: at });
    asm.rigid('gold', strip, rig.bones.forearmL);
  }
  const boss = facetedLathe([[0.035 * p.height, 0], [0.028 * p.height, 0.014 * p.height], [0, 0.02 * p.height]], 4, Math.PI / 4);
  xf(boss, { r: [Math.PI / 2, 0.14, 0] });
  xf(boss, { p: [at[0], at[1] + h * 0.30, at[2] + 0.013 * p.height] });
  asm.rigid('gold', boss, rig.bones.forearmL);
}

/**
 * Chu round shield strapped on the left forearm — a 漆盾: malachite
 * lacquered field inside an ink rim, a 卷云纹 scroll ring and a gold boss.
 *
 * Everything is authored in the shield's OWN frame (disc axis = +Y, face
 * toward +Y) and placed by ONE transform chain applied to all parts, so
 * ornament can never drift off the board the way separately-placed pieces
 * did.
 *
 * TWO THINGS THIS FIXES, and both generalize.
 * VALUE: an ink-lacquer board hung on an ink-lacquer cuirass has nothing to
 * separate it — the shield dissolved into a muddy patch on the torso. The
 * field is now 石绿, a full value step lighter, and only the RIM stays ink;
 * the dark ring is what reads as the shield's edge. (石绿 is already this
 * figure's accent — collar, feather, tassel — so it costs no new pigment.)
 * ORNAMENT: the scroll ring is instanced with `motifRing`, not wrapped with
 * `wrapDiscZ`. Wrapping maps band height onto radius, which shears every
 * scroll — outer coil stretched, inner crushed — and leaves sparse hooks
 * instead of a rolling cloud.
 */
export function addRoundShield(asm: RigidSink, rig: HumanoidRig, army?: Army): void {
  const p = rig.p;
  const el = rig.pos('forearmL');
  const wr = rig.pos('handL');
  const mid = el.clone().add(wr).multiplyScalar(0.5);
  const R = 0.19 * p.height;
  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    xf(g, { r: [Math.PI / 2 + 0.12, 0, 0.1] });
    xf(g, { r: [0, 0, -Math.PI / 2] });
    return xf(g, {
      p: [mid.x + 0.04 * p.height, mid.y + 0.02 * p.height, mid.z + 0.01 * p.height],
    });
  };
  // painted field — a plate authored in a cloth ramp, so it stays struck
  const disc = facetedLathe(
    [
      [0, 0],
      [R * 0.55, 0.006 * p.height],
      [R * 0.92, 0.014 * p.height],
      [R * 0.97, 0.024 * p.height],
      [R * 0.88, 0.031 * p.height],
      [R * 0.5, 0.022 * p.height],
      [0, 0.018 * p.height],
    ],
    18,
  );
  asm.rigid('clothGreen', place(disc), rig.bones.forearmL, { shade: 'hard' });
  // ink rim — the dark ring that draws the shield's edge against the field
  const rim = facetedLathe(
    [
      [R * 0.90, 0.012 * p.height],
      [R * 1.00, 0.022 * p.height],
      [R * 0.995, 0.036 * p.height],
      [R * 0.88, 0.034 * p.height],
      [R * 0.90, 0.012 * p.height],
    ],
    18,
  );
  asm.rigid('lacquerBlack', place(rim), rig.bones.forearmL);
  if (army) {
    // 卷云纹 ring: one scroll authored at true proportions, instanced round
    const scrolls = motifRing(army, {
      radius: R * 0.70,
      height: R * 0.24,
      relief: 0.011 * p.height,
      repeats: 9,
    });
    xf(scrolls, { r: [-Math.PI / 2, 0, 0] }); // ring in XZ, relief +Y (disc face)
    xf(scrolls, { p: [0, 0.025 * p.height, 0] });
    asm.rigid('gold', place(scrolls), rig.bones.forearmL);
  }
  const boss = facetedLathe(
    [
      [0.048 * p.height, 0.020 * p.height],
      [0.038 * p.height, 0.038 * p.height],
      [0.014 * p.height, 0.048 * p.height],
      [0, 0.050 * p.height],
    ],
    12,
  );
  asm.rigid('gold', place(boss), rig.bones.forearmL);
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
