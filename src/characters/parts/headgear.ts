/**
 * Headgear library — the strongest silhouette differentiator.
 *  Han soldier:  rounded 兜鍪 dome + neck guard + cheek flaps + crest knob
 *  Chu soldier:  taller swept-back bird-crest 凤翅 point
 *  Han advisor:  进贤冠 stepped rectangular scholar crown
 *  Chu advisor:  curved phoenix-tail plume crown
 *  Generals:     taller crested war-crowns per army language
 * All rigid to the head bone; sized from rig head length.
 */
import * as THREE from 'three';
import type { UnitAssembler } from '../assembler';
import type { HumanoidRig } from '../rig';
import { bevelExtrude, chamferRect, facetedLathe, mergeGeos, ring, slab, sweepTube, xf } from './common';

function headTop(rig: HumanoidRig): THREE.Vector3 {
  const p = rig.pos('head');
  p.y += rig.m.headLen;
  return p;
}

/** Han 兜鍪 — dome, brim, neck guard arc, cheek flaps, small crest knob. */
export function addHanHelmet(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  c.y += hl * 0.52;
  const R = hl * 0.46;
  const dome = facetedLathe(
    [
      [R * 1.04, 0],
      [R * 1.08, hl * 0.1],
      [R * 0.96, hl * 0.32],
      [R * 0.62, hl * 0.52],
      [0, hl * 0.6],
    ],
    8,
    Math.PI / 8,
  );
  xf(dome, { p: [c.x, c.y, c.z] });
  asm.rigid('lacquerRed', dome, rig.bones.head);
  // brim ring
  const brim = ring(R * 1.06, hl * 0.035, 8);
  xf(brim, { p: [c.x, c.y + hl * 0.02, c.z] });
  asm.rigid('gold', brim, rig.bones.head);
  // crest knob
  const knob = facetedLathe(
    [[0, 0], [hl * 0.06, hl * 0.02], [hl * 0.075, hl * 0.09], [hl * 0.03, hl * 0.15], [hl * 0.05, hl * 0.2], [0, hl * 0.24]],
    6,
  );
  xf(knob, { p: [c.x, c.y + hl * 0.58, c.z] });
  asm.rigid('gold', knob, rig.bones.head);
  // neck guard — rear partial lathe skirt
  const guard = facetedLathe(
    [
      [R * 1.5, -hl * 0.42],
      [R * 1.3, -hl * 0.18],
      [R * 1.05, 0],
    ],
    8,
    Math.PI * 0.6, // arc centered on -Z (rear)
    Math.PI * 0.8,
  );
  xf(guard, { p: [c.x, c.y + hl * 0.02, c.z] });
  asm.rigid('lacquerRed', guard, rig.bones.head);
  // cheek flaps — beveled tapered plates hanging at ±X
  for (const s of [1, -1]) {
    const flap = bevelExtrude(chamferRect(hl * 0.3, hl * 0.42, hl * 0.08), hl * 0.05, hl * 0.02);
    xf(flap, { r: [0, s * (Math.PI / 2), 0] });
    xf(flap, { p: [c.x + s * R * 0.98, c.y - hl * 0.28, c.z - hl * 0.02] });
    asm.rigid('lacquerRed', flap, rig.bones.head);
  }
}

/** Chu 凤翅 — taller ink dome swept back to a rear point, bird-wing cheeks. */
export function addChuHelmet(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  c.y += hl * 0.5;
  const R = hl * 0.47;
  const dome = facetedLathe(
    [
      [R * 1.02, 0],
      [R * 1.05, hl * 0.12],
      [R * 0.9, hl * 0.42],
      [R * 0.52, hl * 0.72],
      [R * 0.2, hl * 0.95],
      [0, hl * 1.05],
    ],
    8,
    Math.PI / 8,
  );
  // sweep the peak backwards — shear top vertices toward -Z
  {
    const pos = dome.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > hl * 0.3) pos.setZ(i, pos.getZ(i) - (y - hl * 0.3) * 0.55);
    }
    dome.computeVertexNormals();
  }
  xf(dome, { p: [c.x, c.y, c.z] });
  asm.rigid('lacquerBlack', dome, rig.bones.head);
  // gold brow band
  const band = ring(R * 1.04, hl * 0.035, 8);
  xf(band, { p: [c.x, c.y + hl * 0.03, c.z] });
  asm.rigid('gold', band, rig.bones.head);
  // rear point tail — swept spike
  const tail = sweepTube(
    [
      new THREE.Vector3(c.x, c.y + hl * 0.9, c.z - hl * 0.35),
      new THREE.Vector3(c.x, c.y + hl * 0.98, c.z - hl * 0.62),
      new THREE.Vector3(c.x, c.y + hl * 0.9, c.z - hl * 0.88),
    ],
    [hl * 0.07, hl * 0.045, hl * 0.005],
    5,
  );
  asm.rigid('gold', tail, rig.bones.head);
  // bird-wing cheek guards — curved blade shapes sweeping back
  for (const s of [1, -1]) {
    const wing = new THREE.Shape();
    wing.moveTo(0, 0);
    wing.quadraticCurveTo(hl * 0.3, hl * 0.1, hl * 0.52, hl * 0.42);
    wing.quadraticCurveTo(hl * 0.28, hl * 0.18, hl * 0.06, hl * 0.34);
    wing.closePath();
    const g = bevelExtrude(wing, hl * 0.04, hl * 0.015, 3);
    xf(g, { r: [0, s * (Math.PI / 2), Math.PI] }); // hang down, flat against cheek
    xf(g, { p: [c.x + s * R * 0.95, c.y + hl * 0.05, c.z + hl * 0.1] });
    asm.rigid('lacquerBlack', g, rig.bones.head);
  }
}

/** Han advisor 进贤冠 — stepped rectangular scholar crown + chin ribbon. */
export function addHanScholarCap(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const t = headTop(rig);
  // headband
  const band = ring(hl * 0.44, hl * 0.035, 8);
  xf(band, { p: [t.x, t.y - hl * 0.22, t.z] });
  asm.rigid('lacquerRed', band, rig.bones.head);
  // two rising steps (rectangular, angular Han language) — tall enough to
  // read as the scholar-crown silhouette
  const steps: [number, number, number, number][] = [
    // w, h, zOffset, yOffset
    [hl * 0.72, hl * 0.42, -hl * 0.04, hl * 0.12],
    [hl * 0.54, hl * 0.4, -hl * 0.26, hl * 0.5],
  ];
  const geos: THREE.BufferGeometry[] = [];
  for (const [w, h, zo, yo] of steps) {
    const s = slab(w, h, hl * 0.55, hl * 0.05);
    xf(s, { r: [-0.35, 0, 0] }); // lean back
    xf(s, { p: [t.x, t.y + yo, t.z + zo] });
    geos.push(s);
  }
  asm.rigid('lacquerRed', mergeGeos(geos), rig.bones.head);
  // gold front bar (梁)
  const bar = slab(hl * 0.1, hl * 0.66, hl * 0.66, hl * 0.02);
  xf(bar, { r: [-0.35, 0, 0] });
  xf(bar, { p: [t.x, t.y + hl * 0.3, t.z + hl * 0.02] });
  asm.rigid('gold', bar, rig.bones.head);
}

/** Chu advisor — curved phoenix-tail plume crown. */
export function addChuPlumeCrown(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const t = headTop(rig);
  const band = ring(hl * 0.44, hl * 0.035, 8);
  xf(band, { p: [t.x, t.y - hl * 0.22, t.z] });
  asm.rigid('lacquerBlack', band, rig.bones.head);
  // cap dome (small)
  const cap = facetedLathe(
    [[hl * 0.4, 0], [hl * 0.34, hl * 0.18], [hl * 0.16, hl * 0.3], [0, hl * 0.34]],
    8,
  );
  xf(cap, { p: [t.x, t.y - hl * 0.12, t.z] });
  asm.rigid('lacquerBlack', cap, rig.bones.head);
  // three curved plumes sweeping back like a phoenix tail
  const plumes: THREE.BufferGeometry[] = [];
  for (const [k, scale] of [[0, 1], [0.5, 0.82], [-0.5, 0.82]] as [number, number][]) {
    const pl = sweepTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(k * hl * 0.12, hl * 0.45 * scale, -hl * 0.28 * scale),
        new THREE.Vector3(k * hl * 0.26, hl * 0.62 * scale, -hl * 0.75 * scale),
        new THREE.Vector3(k * hl * 0.34, hl * 0.5 * scale, -hl * 1.1 * scale),
      ],
      [hl * 0.055, hl * 0.05, hl * 0.032, hl * 0.004],
      5,
    );
    xf(pl, { p: [t.x, t.y + hl * 0.1, t.z] });
    plumes.push(pl);
  }
  asm.rigid('gold', mergeGeos(plumes), rig.bones.head);
}

/** General crowns — tall, unmistakable. Han: square 冠 with upright board + crest. */
export function addGeneralCrown(asm: UnitAssembler, rig: HumanoidRig, han: boolean): void {
  const hl = rig.m.headLen;
  const t = headTop(rig);
  if (han) {
    // angular war-crown: dome + tall square front board + twin side prongs
    const base = facetedLathe(
      [[hl * 0.5, 0], [hl * 0.52, hl * 0.12], [hl * 0.4, hl * 0.3], [hl * 0.2, hl * 0.42], [0, hl * 0.46]],
      4,
      Math.PI / 4,
    );
    xf(base, { p: [t.x, t.y - hl * 0.16, t.z] });
    asm.rigid('lacquerRed', base, rig.bones.head);
    const board = slab(hl * 0.66, hl * 0.52, hl * 0.1, hl * 0.06);
    xf(board, { r: [-0.15, 0, 0] });
    xf(board, { p: [t.x, t.y + hl * 0.48, t.z - hl * 0.05] });
    asm.rigid('gold', board, rig.bones.head);
    const crest = facetedLathe(
      [[0, 0], [hl * 0.06, hl * 0.05], [hl * 0.05, hl * 0.28], [hl * 0.09, hl * 0.4], [0, hl * 0.55]],
      4,
      Math.PI / 4,
    );
    xf(crest, { p: [t.x, t.y + hl * 0.68, t.z - hl * 0.12] });
    asm.rigid('lacquerRed', crest, rig.bones.head);
  } else {
    // Chu: tall ink cone crown with curved twin bird-horns + gold band
    const cone = facetedLathe(
      [[hl * 0.5, 0], [hl * 0.46, hl * 0.22], [hl * 0.3, hl * 0.55], [hl * 0.12, hl * 0.82], [0, hl * 0.95]],
      8,
      Math.PI / 8,
    );
    {
      const pos = cone.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > hl * 0.2) pos.setZ(i, pos.getZ(i) - (y - hl * 0.2) * 0.35);
      }
      cone.computeVertexNormals();
    }
    xf(cone, { p: [t.x, t.y - hl * 0.14, t.z] });
    asm.rigid('lacquerBlack', cone, rig.bones.head);
    const band = ring(hl * 0.5, hl * 0.045, 8);
    xf(band, { p: [t.x, t.y - hl * 0.1, t.z] });
    asm.rigid('gold', band, rig.bones.head);
    for (const s of [1, -1]) {
      const horn = sweepTube(
        [
          new THREE.Vector3(s * hl * 0.18, 0, 0),
          new THREE.Vector3(s * hl * 0.42, hl * 0.4, -hl * 0.12),
          new THREE.Vector3(s * hl * 0.5, hl * 0.78, -hl * 0.42),
          new THREE.Vector3(s * hl * 0.4, hl * 0.95, -hl * 0.72),
        ],
        [hl * 0.06, hl * 0.05, hl * 0.03, hl * 0.004],
        5,
      );
      xf(horn, { p: [t.x, t.y + hl * 0.05, t.z] });
      asm.rigid('gold', horn, rig.bones.head);
    }
  }
}
