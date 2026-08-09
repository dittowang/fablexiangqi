/**
 * Headgear library — the strongest silhouette differentiator.
 *  Han soldier:  兜鍪 war helmet — smooth bowl, hard cheek plates + brow
 *                band, lamellar neck guard (`addHanWarHelmet`)
 *  Chu soldier:  bound topknot + feather (`addChuTopknot`)
 *  Chu rider:    taller swept-back bird-crest 凤翅 point
 *  Han advisor:  进贤冠 stepped rectangular scholar crown
 *  Chu advisor:  curved phoenix-tail plume crown
 *  Generals:     taller crested war-crowns per army language
 * All rigid to the head bone; sized from rig head length.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { HumanoidRig } from '../rig';
import { course } from './armor';
import { headShell } from './body';
import {
  bevelExtrude,
  chamferRect,
  facetedLathe,
  lamellarRow,
  loftTube,
  mergeGeos,
  ring,
  slab,
  sweepTube,
  xf,
} from './common';

function headTop(rig: HumanoidRig): THREE.Vector3 {
  const p = rig.pos('head');
  p.y += rig.m.headLen;
  return p;
}

/**
 * Han 帻 — a cloth headwrap over the skull closed with a SQUARE knot at the
 * front, hair gathered into a bun at the back.
 *
 * NOT worn by 兵: at the gameplay camera a cloth wrap reads as a small bald
 * ball and the figure loses its head mass entirely, which is why the
 * soldier wears `addHanWarHelmet`. Kept — and kept correct — for the Han
 * 仕 civil official, whose whole point is that he is NOT armoured.
 */
export function addHanHeadwrap(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  const put = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
    xf(g, { p: [c.x, c.y, c.z] });
  // hair below the wrap — a shell on the skull, so it can never cross the face
  const hair = headShell(hl, { front: 0.700, side: 0.560, back: 0.235, grow: 0.012, top: 1.02 });
  asm.rigid('lacquerBlack', put(hair), rig.bones.head);
  // the wrap: cloth over the crown, cut level and square at the brow
  const cap = headShell(hl, { front: 0.700, side: 0.660, back: 0.430, grow: 0.036, top: 1.05, rows: 7 });
  asm.rigid('clothRed', put(cap), rig.bones.head);
  // brow band — a shallow shell, level all the way round
  const band = headShell(hl, { front: 0.690, side: 0.690, back: 0.690, grow: 0.058, top: 0.800, rows: 4 });
  asm.rigid('clothRed', put(band), rig.bones.head, { shade: 'hard' });
  // square knot on the band, front centre, with two clipped tails
  const knotA = slab(0.14 * hl, 0.085 * hl, 0.055 * hl, 0.015 * hl);
  xf(knotA, { p: [c.x, c.y + 0.745 * hl, c.z + 0.345 * hl] });
  asm.rigid('clothRed', knotA, rig.bones.head, { shade: 'hard' });
  const knotB = slab(0.062 * hl, 0.115 * hl, 0.05 * hl, 0.012 * hl);
  xf(knotB, { p: [c.x, c.y + 0.745 * hl, c.z + 0.358 * hl] });
  asm.rigid('clothRed', knotB, rig.bones.head, { shade: 'hard' });
  for (const s of [1, -1]) {
    const tail = slab(0.05 * hl, 0.15 * hl, 0.026 * hl, 0.009 * hl);
    xf(tail, { r: [0, 0, s * 0.34] });
    xf(tail, { p: [c.x + s * 0.095 * hl, c.y + 0.845 * hl, c.z + 0.318 * hl] });
    asm.rigid('clothRed', tail, rig.bones.head, { shade: 'hard' });
  }
  // hair bun at the back of the crown
  const bun = facetedLathe(
    [[0, 0], [0.10 * hl, 0.03 * hl], [0.115 * hl, 0.10 * hl], [0.07 * hl, 0.16 * hl], [0, 0.185 * hl]],
    12,
  );
  xf(bun, { r: [0.55, 0, 0] });
  xf(bun, { p: [c.x, c.y + 0.965 * hl, c.z - 0.24 * hl] });
  asm.rigid('lacquerBlack', bun, rig.bones.head);
}

/**
 * Chu 卒 — hair drawn up into a tall topknot bound with a gold ring, one
 * feather curving back from it. Nothing square anywhere: the head reads as
 * a rising S against Han's level block.
 */
export function addChuTopknot(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  // swept hair mass gathered upward — same skull shell, lower at the nape.
  // 18×6 rather than the default 24×8: the hair is a smooth-shaded black
  // mass with no interior detail, so the extra rings only cost triangles.
  const hair = headShell(hl, {
    front: 0.688, side: 0.520, back: 0.180, grow: 0.020, top: 1.03, segments: 18, rows: 6,
  });
  xf(hair, { p: [c.x, c.y, c.z] });
  asm.rigid('lacquerBlack', hair, rig.bones.head);
  // topknot column, leaning back
  const knot = loftTube(
    [
      new THREE.Vector3(c.x, c.y + 1.02 * hl, c.z - 0.04 * hl),
      new THREE.Vector3(c.x, c.y + 1.20 * hl, c.z - 0.09 * hl),
      new THREE.Vector3(c.x, c.y + 1.34 * hl, c.z - 0.16 * hl),
      new THREE.Vector3(c.x, c.y + 1.40 * hl, c.z - 0.25 * hl),
    ],
    [0.13 * hl, 0.085 * hl, 0.075 * hl, 0.02 * hl],
    8,
    { smooth: 1 },
  );
  asm.rigid('lacquerBlack', knot, rig.bones.head);
  // gold binding ring
  const band = ring(0.105 * hl, 0.022 * hl, 12);
  xf(band, { r: [-0.32, 0, 0] });
  xf(band, { p: [c.x, c.y + 1.16 * hl, c.z - 0.075 * hl] });
  asm.rigid('gold', band, rig.bones.head);
  // feather: a thin blade curving up and back from the binding
  const feather = new THREE.Shape();
  feather.moveTo(0, 0);
  feather.quadraticCurveTo(0.16 * hl, 0.34 * hl, 0.10 * hl, 0.78 * hl);
  feather.quadraticCurveTo(0.02 * hl, 0.40 * hl, -0.03 * hl, 0.02 * hl);
  feather.closePath();
  const fg = bevelExtrude(feather, 0.014 * hl, 0.004 * hl, 4);
  xf(fg, { r: [0.62, 0, -0.22] });
  xf(fg, { p: [c.x + 0.03 * hl, c.y + 1.14 * hl, c.z - 0.10 * hl] });
  asm.rigid('clothGreen', fg, rig.bones.head);
  // temple locks falling in front of the ears
  for (const s of [1, -1]) {
    const cord = loftTube(
      [
        new THREE.Vector3(c.x + s * 0.345 * hl, c.y + 0.66 * hl, c.z + 0.02 * hl),
        new THREE.Vector3(c.x + s * 0.375 * hl, c.y + 0.52 * hl, c.z + 0.05 * hl),
        new THREE.Vector3(c.x + s * 0.355 * hl, c.y + 0.36 * hl, c.z + 0.04 * hl),
      ],
      [0.026 * hl, 0.030 * hl, 0.010 * hl],
      6,
      { smooth: 1 },
    );
    asm.rigid('lacquerBlack', cord, rig.bones.head);
  }
}

/**
 * Han 兜鍪 — THE REBUILT WAR HELMET, and the pattern every Han armoured
 * unit adopts in the rollout.
 *
 * Five parts, and the shading split is the whole point:
 *  1. a beaten SMOOTH bowl (24-segment lathe, `shade:'smooth'`) — the one
 *     place armour takes 分染, because a spun helmet bowl is a continuous
 *     surface and faceting it at this size just reads as a polygon count;
 *  2. a HARD gold brow band closing its rim, level all the way round;
 *  3. HARD square cheek plates 顿项 hanging past the jaw — these, not the
 *     bowl, are what makes the head read WIDE at the gameplay camera;
 *  4. a lamellar neck guard in the army's own plate module, so the helmet
 *     speaks the same armour language as the cuirass;
 *  5. a small gold finial.
 *
 * Silhouette contract vs Chu: Han is a WIDE level block with a stub on top;
 * Chu (`addChuTopknot`) is a narrow skull with a tall backward-leaning
 * topknot and feather. They must never be confused with materials stripped.
 *
 * The bowl is a lathe, not a `headShell`: at radius 0.52·headLen it clears
 * the widest part of the skull (0.382) everywhere, so it cannot graze the
 * face the way a fitted shell can, and its rim stays a true circle for the
 * band and the cheek hinges to sit on.
 */
export function addHanWarHelmet(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  const put = (g: THREE.BufferGeometry): THREE.BufferGeometry => xf(g, { p: [c.x, c.y, c.z] });
  // The rim sits ABOVE the brow shelf (0.600) and above the brow ink stroke
  // (0.582–0.612). Seating it lower buries the brows and the face loses half
  // its 墨线 register — the eyes read as two marks with nothing over them.
  const RIM = 0.648 * hl;
  const R = 0.520 * hl;

  // dark under-cap so no skin shows through the rim on any azimuth
  const liner = headShell(hl, { front: 0.665, side: 0.500, back: 0.250, grow: 0.010, segments: 16, rows: 4 });
  asm.rigid('lacquerBlack', put(liner), rig.bones.head);

  // 1. the bowl — folded under at the rim so it is a closed shell
  const bowl = facetedLathe(
    [
      [R * 0.86, RIM + 0.026 * hl],
      [R * 1.01, RIM],
      [R * 1.02, RIM + 0.070 * hl],
      [R * 0.985, RIM + 0.175 * hl],
      [R * 0.900, RIM + 0.285 * hl],
      [R * 0.755, RIM + 0.385 * hl],
      [R * 0.530, RIM + 0.470 * hl],
      [R * 0.255, RIM + 0.525 * hl],
      [0, RIM + 0.545 * hl],
    ],
    24,
  );
  asm.rigid(army.lacquer, put(bowl), rig.bones.head, { shade: 'smooth' });

  // 2. brow band — hard gold ring on the rim, plus a squared brow plate
  const band = ring(R * 1.035, 0.028 * hl, 24, 0.060 * hl);
  xf(band, { p: [c.x, c.y + RIM + 0.026 * hl, c.z] });
  asm.rigid('gold', band, rig.bones.head);
  const brow = slab(0.44 * hl, 0.085 * hl, 0.10 * hl, 0.016 * hl);
  xf(brow, { r: [-0.24, 0, 0] });
  xf(brow, { p: [c.x, c.y + RIM + 0.024 * hl, c.z + R * 0.92] });
  asm.rigid('gold', brow, rig.bones.head);

  // 3. cheek plates — square, struck, hinged just below the band
  for (const s of [1, -1]) {
    const flap = bevelExtrude(chamferRect(0.40 * hl, 0.50 * hl, 0.050 * hl), 0.050 * hl, 0.012 * hl);
    xf(flap, { r: [0, s * (Math.PI / 2), 0] }); // face outward along ±X
    xf(flap, { r: [0, 0, -s * 0.055] }); // a touch of splay at the jaw
    xf(flap, { p: [c.x + s * 0.428 * hl, c.y + 0.378 * hl, c.z - 0.035 * hl] });
    asm.rigid(army.lacquer, flap, rig.bones.head);
    // hinge stud on the band, where the plate hangs from
    const stud = facetedLathe([[0.050 * hl, 0], [0.040 * hl, 0.020 * hl], [0, 0.028 * hl]], 6);
    xf(stud, { r: [0, 0, -s * (Math.PI / 2)] });
    xf(stud, { p: [c.x + s * R * 1.03, c.y + RIM + 0.010 * hl, c.z - 0.035 * hl] });
    asm.rigid('gold', stud, rig.bones.head);
  }

  // 4. lamellar neck guard 顿项 — the army's own plate module, on an arc
  //    centred on −Z. Two courses so it has the same density as the cuirass.
  const pl = army.plate;
  for (let i = 0; i < 2; i++) {
    // 0.72π, NOT a half-turn: an arc wide enough to reach the ±X sides puts
    // its end plates level with the face, where they read as red locks of
    // hair flanking the cheeks instead of a guard behind the neck.
    const rad = R * (1.02 + i * 0.10);
    const arc = Math.PI * 0.72;
    const cs = course(pl, rad, rig.p.height, arc);
    const row = lamellarRow({
      radius: rad,
      y: c.y + RIM - 0.020 * hl - i * 0.170 * hl,
      plateW: cs.plateW,
      plateH: 0.285 * hl,
      plateT: 0.028 * hl,
      count: cs.count,
      phiStart: Math.PI - arc / 2,
      phiLength: arc,
      flare: 0.16 + i * 0.12,
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: 0,
      stagger: 0,
      bevel: false,
      tip: pl.tip,
    });
    xf(row, { p: [c.x, 0, c.z] });
    asm.rigid(army.lacquer, row, rig.bones.head);
  }

  // 5. finial 缨座 — a low gold seat and stub, no more; the Han head reads
  //    by WIDTH, and a tall crest here would start impersonating Chu
  const finial = facetedLathe(
    [
      [0, 0],
      [0.115 * hl, 0.018 * hl],
      [0.095 * hl, 0.060 * hl],
      [0.048 * hl, 0.080 * hl],
      [0.062 * hl, 0.135 * hl],
      [0, 0.185 * hl],
    ],
    10,
  );
  xf(finial, { p: [c.x, c.y + RIM + 0.515 * hl, c.z] });
  asm.rigid('gold', finial, rig.bones.head);
}

/** Han 兜鍪 (legacy) — dome, brim, neck guard arc, cheek flaps, crest knob. */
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
