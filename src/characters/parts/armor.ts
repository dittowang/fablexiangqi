/**
 * Armor + garments — lamellar cuirasses (terracotta-army construction:
 * rows of overlapping beveled scale plates), shoulder guards, armored
 * skirts, advisor robes, general cloaks, belts.
 * Han plates: rectangular, square language. Chu plates: tapered rounded
 * scales with stronger flare.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { HumanoidRig } from '../rig';
import { bevelExtrude, facetedLathe, lamellarRow, mergeGeos, ring, slab, xf } from './common';

/** Lamellar cuirass: chest band + 2 scale rows; rigid to spine bones. */
export function addCuirass(asm: UnitAssembler, rig: HumanoidRig, army: Army, opts: { broad?: number } = {}): void {
  const { p, m } = rig;
  const broad = opts.broad ?? 1;
  const R = p.shoulderWidth * 0.5 * broad;
  const taper = army.square ? 0.98 : 0.8;
  const flare = army.square ? 0.1 : 0.2;
  // chest band (solid lacquer breastplate ring)
  const band = facetedLathe(
    [
      [R * 0.96, m.chestY - 0.03 * p.height],
      [R * 1.04, m.chestY + 0.01 * p.height],
      [R * 1.0, m.shoulderY - 0.01 * p.height],
      [R * 0.78, m.shoulderY + 0.02 * p.height],
    ],
    8,
    Math.PI / 8,
  );
  xf(band, { s: [1, 1, 0.8] });
  xf(band, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(army.lacquer, band, rig.bones.spine2);
  // scale rows chest → waist (plates wide enough to overlap)
  const rows = 2;
  for (let i = 0; i < rows; i++) {
    const y = m.chestY - 0.018 * p.height - i * 0.048 * p.height;
    const rad = R * (1.0 - i * 0.02);
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: (2 * Math.PI * rad * 1.1) / 9,
      plateH: 0.07 * p.height,
      plateT: 0.011 * p.height,
      count: 9,
      flare,
      taper,
    });
    xf(row, { s: [1, 1, 0.82] });
    xf(row, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
    asm.rigid(army.lacquer, row, i === 0 ? rig.bones.spine2 : rig.bones.spine1);
  }
}

/** Armored skirt: 1–2 flared scale rows from the hips. */
export function addArmorSkirt(asm: UnitAssembler, rig: HumanoidRig, army: Army, rows = 2): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.42;
  const taper = army.square ? 0.96 : 0.8;
  for (let i = 0; i < rows; i++) {
    const y = m.hipY + 0.02 * p.height - i * 0.058 * p.height;
    const rad = R + i * 0.024 * p.height;
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: (2 * Math.PI * rad * 1.12) / 8,
      plateH: 0.095 * p.height,
      plateT: 0.011 * p.height,
      count: 8,
      flare: 0.28 + i * 0.1,
      taper,
    });
    xf(row, { s: [1, 1, 0.85] });
    xf(row, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
    asm.rigid(army.cloth, row, rig.bones.pelvis);
  }
}

/** Shoulder guards: fitted pauldron dome + lame hugging each shoulder. */
export function addShoulderGuards(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p } = rig;
  const seg = army.square ? 6 : 8;
  for (const s of [1, -1] as const) {
    const suffix = s === 1 ? 'L' : 'R';
    const sh = rig.pos(`upperArm${suffix}`);
    const R = 0.062 * p.height;
    const geos: THREE.BufferGeometry[] = [];
    // dome cap over the deltoid
    geos.push(
      facetedLathe(
        [
          [R * 1.05, -0.03 * p.height],
          [R * 1.08, -0.005 * p.height],
          [R * 0.85, 0.022 * p.height],
          [R * 0.4, 0.038 * p.height],
          [0, 0.042 * p.height],
        ],
        seg,
      ),
    );
    // one lame below (slightly wider, shorter arc of the same lathe)
    const lame = facetedLathe(
      [
        [R * 1.1, -0.028 * p.height],
        [R * 1.14, -0.008 * p.height],
        [R * 1.02, 0.004 * p.height],
      ],
      seg,
    );
    xf(lame, { p: [0, -0.026 * p.height, 0] });
    geos.push(lame);
    const guard = mergeGeos(geos);
    xf(guard, { r: [0, 0, s * 0.42] }); // tilt outward down the arm
    xf(guard, { p: [sh.x - s * 0.006 * p.height, sh.y - 0.024 * p.height, sh.z] });
    asm.rigid(army.lacquer, guard, rig.bones[`upperArm${suffix}`]);
  }
}

/** Belt with gold buckle plate. */
export function addBelt(asm: UnitAssembler, rig: HumanoidRig): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.41;
  const belt = ring(R, 0.012 * p.height, 8);
  xf(belt, { s: [1, 1, 0.82] });
  xf(belt, { p: [rig.origin.x, rig.origin.y + m.waistY + 0.01 * p.height, rig.origin.z] });
  asm.rigid('leather', belt, rig.bones.spine1);
  const buckle = slab(0.035 * p.height, 0.03 * p.height, 0.012 * p.height);
  xf(buckle, { p: [rig.origin.x, rig.origin.y + m.waistY + 0.01 * p.height, rig.origin.z + R * 0.85] });
  asm.rigid('gold', buckle, rig.bones.spine1);
}

/**
 * Advisor robe: A-line faceted panels chest→ground, organic across
 * spine/pelvis/thighs so steps read. Han: straight square panels;
 * Chu: swept curved hem.
 */
export function addRobe(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.5;
  const hemR = R * (army.square ? 1.9 : 2.1);
  const hemY = 0.015 * p.height;
  const prof: [number, number][] = [
    [hemR, hemY],
    [hemR * 0.94, hemY + 0.01 * p.height],
    [R * 1.28, m.hipY - 0.1 * p.height],
    [R * 1.02, m.hipY + 0.02 * p.height],
    [R * 0.94, m.waistY],
    [R * 1.0, m.chestY],
    [R * 0.9, m.shoulderY],
    [R * 0.56, m.neckY + 0.012 * p.height],
    [0, m.neckY + 0.02 * p.height],
  ];
  const robe = facetedLathe(prof, army.square ? 4 : 8, army.square ? Math.PI / 4 : Math.PI / 8);
  xf(robe, { s: [1, 1, 0.82] });
  xf(robe, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.cloth, robe, rig.bones as unknown as Record<string, THREE.Bone>, {
    pelvis: R * 0.6,
    spine1: R * 0.6,
    spine2: R * 0.6,
    thighL: R * 0.5,
    thighR: R * 0.5,
  });
  // collar — crossed v-band (ivory)
  const collar = facetedLathe(
    [
      [R * 0.95, m.shoulderY - 0.02 * p.height],
      [R * 0.62, m.neckY],
      [R * 0.38, m.neckY + 0.026 * p.height],
      [R * 0.3, m.neckY + 0.022 * p.height],
      [R * 0.52, m.neckY - 0.012 * p.height],
      [R * 0.88, m.shoulderY - 0.028 * p.height],
    ],
    8,
    Math.PI / 8,
  );
  xf(collar, { s: [1, 1, 0.85] });
  xf(collar, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid('ivory', collar, rig.bones.spine2);
  // waist sash
  const sash = ring(R * 0.97, 0.014 * p.height, 8);
  xf(sash, { s: [1, 1, 0.84] });
  xf(sash, { p: [rig.origin.x, rig.origin.y + m.waistY + 0.005 * p.height, rig.origin.z] });
  asm.rigid(army.clothAlt === army.cloth ? 'gold' : army.clothAlt, sash, rig.bones.spine1);
}

/** General cloak: beveled panel arc hanging from the shoulders down the back. */
export function addCloak(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.62;
  const topY = m.shoulderY + 0.01 * p.height;
  const hemY = 0.03 * p.height;
  // partial lathe wrapping the back (arc opens at +Z front). Hem flare and
  // arc are kept inside the plinth/dais silhouette: the old wide low hem
  // (R*1.78 over a 0.9-1.05π arc) pushed its open-arc corners out past the
  // general's dais, where they floated in empty space as orphaned slivers
  // from front cameras. Hem now drops nearly to the dais floor and the
  // side corners are pulled in, so the drape reads grounded from every
  // azimuth.
  const prof: [number, number][] = [
    [R * 1.45, hemY],
    [R * 1.42, hemY + 0.012 * p.height],
    [R * 1.12, m.waistY],
    [R * 0.98, m.chestY],
    [R * 0.84, topY],
    [R * 0.7, topY + 0.018 * p.height],
  ];
  const arc = army.square ? Math.PI * 0.78 : Math.PI * 0.82;
  const cloak = facetedLathe(prof, army.square ? 5 : 7, Math.PI - arc / 2, arc);
  xf(cloak, { s: [0.92, 1, 0.9] });
  xf(cloak, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.clothAlt, cloak, rig.bones as unknown as Record<string, THREE.Bone>, {
    spine2: R * 0.7,
    spine1: R * 0.7,
    pelvis: R * 0.8,
  });
  // shoulder clasp cords
  const clasp = slab(0.05 * p.height, 0.02 * p.height, 0.015 * p.height);
  xf(clasp, { p: [rig.origin.x, rig.origin.y + m.neckY, rig.origin.z - R * 0.55] });
  asm.rigid('gold', clasp, rig.bones.spine2);
}

/** Pointed rain-collar over the cuirass — also seats the head visually. */
export function addNeckCloth(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.34;
  const collar = facetedLathe(
    [
      [R * 1.45, m.shoulderY - 0.012 * p.height],
      [R * 1.5, m.shoulderY],
      [R * 0.85, m.neckY + 0.015 * p.height],
      [R * 0.62, m.neckY + 0.042 * p.height],
      [R * 0.5, m.neckY + 0.04 * p.height],
    ],
    army.square ? 4 : 8,
    army.square ? Math.PI / 4 : Math.PI / 8,
  );
  xf(collar, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(army.cloth, collar, rig.bones.neck);
}

/** Curved crescent blade shape (dao / glaive heads) shared by weapons. */
export function crescentShape(len: number, depth: number, backCurve = 0.35): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(depth * 0.4, len * 0.45, depth * backCurve, len);
  s.lineTo(depth * (backCurve + 0.5), len * 0.94);
  s.quadraticCurveTo(depth * 1.05, len * 0.42, depth, 0);
  s.closePath();
  return s;
}

/** Convenience: crescent blade geometry standing along +Y, edge at -X. */
export function crescentBlade(len: number, depth: number, t: number): THREE.BufferGeometry {
  return bevelExtrude(crescentShape(len, depth), t, t * 0.35, 4);
}
