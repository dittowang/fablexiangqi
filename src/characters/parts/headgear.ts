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
  shaft,
  slab,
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
export function addHanWarHelmet(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { neckRows?: number } = {},
): void {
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
  for (let i = 0; i < (opts.neckRows ?? 2); i++) {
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

/**
 * Chu 凤翅兜鍪 — the Chu counterpart of `addHanWarHelmet`, and what every
 * armoured Chu figure in the rollout wears.
 *
 * Same five-part construction, same shading split (smooth spun bowl, hard
 * struck furniture, lamellar in the army's own plate module) — and a
 * deliberately OPPOSITE silhouette, because piece type is read from the
 * head first and army second:
 *
 *   Han:  WIDE, level, square cheek plates, a stub finial.
 *   Chu:  NARROW, the bowl sheared back to a rising point, and 凤翅
 *         bird-wing cheek guards that sweep UP and BACK past the skull.
 *
 * With materials stripped the two must never be confused, which is why the
 * Chu bowl is 0.46·headLen against Han's 0.52 and the wings rise instead of
 * hanging: width vs. sweep, not red vs. black.
 */
export function addChuWarHelmet(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  const put = (g: THREE.BufferGeometry): THREE.BufferGeometry => xf(g, { p: [c.x, c.y, c.z] });
  const RIM = 0.646 * hl;
  const R = 0.462 * hl;

  // dark under-cap so no skin shows through the rim on any azimuth
  const liner = headShell(hl, { front: 0.664, side: 0.500, back: 0.250, grow: 0.010, segments: 16, rows: 4 });
  asm.rigid('lacquerBlack', put(liner), rig.bones.head);

  // 1. the bowl — spun shell, folded under at the rim, then SHEARED back
  //    above the brow so its peak leans over the nape
  const bowl = facetedLathe(
    [
      [R * 0.86, RIM + 0.026 * hl],
      [R * 1.02, RIM],
      [R * 1.03, RIM + 0.075 * hl],
      [R * 1.00, RIM + 0.200 * hl],
      [R * 0.92, RIM + 0.330 * hl],
      [R * 0.76, RIM + 0.460 * hl],
      [R * 0.52, RIM + 0.570 * hl],
      [R * 0.24, RIM + 0.650 * hl],
      [0, RIM + 0.700 * hl],
    ],
    20,
  );
  {
    const pos = bowl.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(0, y - (RIM + 0.10 * hl));
      if (t > 0) pos.setZ(i, pos.getZ(i) - t * 0.46);
    }
    bowl.computeVertexNormals();
  }
  asm.rigid(army.lacquer, put(bowl), rig.bones.head, { shade: 'smooth' });

  // 2. gold brow band + a raised centre point 眉庇 over the eyes
  const band = ring(R * 1.045, 0.026 * hl, 20, 0.056 * hl);
  xf(band, { p: [c.x, c.y + RIM + 0.024 * hl, c.z] });
  asm.rigid('gold', band, rig.bones.head);
  const peak = new THREE.Shape();
  peak.moveTo(-0.20 * hl, 0);
  peak.quadraticCurveTo(-0.06 * hl, 0.14 * hl, 0, 0.19 * hl);
  peak.quadraticCurveTo(0.06 * hl, 0.14 * hl, 0.20 * hl, 0);
  peak.closePath();
  const brow = bevelExtrude(peak, 0.048 * hl, 0.012 * hl, 4);
  xf(brow, { r: [-0.30, 0, 0] });
  xf(brow, { p: [c.x, c.y + RIM + 0.012 * hl, c.z + R * 0.90] });
  asm.rigid('gold', brow, rig.bones.head);

  // 3. 凤翅 — bird-wing cheek guards, rising back off the jaw. These are
  //    what make the Chu head read as swept where the Han head reads wide.
  for (const s of [1, -1]) {
    // The wing RISES. Hung straight down beside the jaw (the obvious
    // reading of "cheek guard") it is a pair of black ear-cups on a
    // helmet — the exact silhouette the Han helmet already owns. It covers
    // the cheek for a third of its length and then sweeps back and up
    // past the bowl rim, which is what 凤翅 means and what keeps the Chu
    // head reading as swept against Han's level block.
    const wing = new THREE.Shape();
    wing.moveTo(0, 0);
    wing.quadraticCurveTo(0.12 * hl, -0.22 * hl, 0.10 * hl, -0.36 * hl);
    wing.quadraticCurveTo(0.34 * hl, -0.24 * hl, 0.52 * hl, 0.10 * hl);
    wing.quadraticCurveTo(0.60 * hl, 0.34 * hl, 0.54 * hl, 0.50 * hl);
    wing.quadraticCurveTo(0.34 * hl, 0.24 * hl, 0.14 * hl, 0.10 * hl);
    wing.closePath();
    const g = bevelExtrude(wing, 0.040 * hl, 0.010 * hl, 4);
    xf(g, { r: [0, s * (Math.PI / 2), 0] });
    xf(g, { r: [0, 0, -s * 0.14] });
    xf(g, { p: [c.x + s * 0.384 * hl, c.y + 0.430 * hl, c.z - 0.020 * hl] });
    asm.rigid(army.lacquer, g, rig.bones.head);
    const stud = facetedLathe([[0.044 * hl, 0], [0.034 * hl, 0.018 * hl], [0, 0.026 * hl]], 6);
    xf(stud, { r: [0, 0, -s * (Math.PI / 2)] });
    xf(stud, { p: [c.x + s * R * 1.05, c.y + RIM - 0.010 * hl, c.z - 0.040 * hl] });
    asm.rigid('gold', stud, rig.bones.head);
  }

  // 4. lamellar neck guard 顿项 in the army's own scale module
  const pl = army.plate;
  for (let i = 0; i < 2; i++) {
    const rad = R * (1.06 + i * 0.11);
    const arc = Math.PI * 0.70;
    const cs = course(pl, rad, rig.p.height, arc);
    const row = lamellarRow({
      radius: rad,
      y: c.y + RIM - 0.030 * hl - i * 0.150 * hl,
      plateW: cs.plateW,
      plateH: 0.255 * hl,
      plateT: 0.026 * hl,
      count: cs.count,
      phiStart: Math.PI - arc / 2,
      phiLength: arc,
      flare: 0.18 + i * 0.14,
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: pl.roll * 0.5,
      stagger: 0,
      bevel: false,
      tip: pl.tip,
    });
    xf(row, { p: [c.x, 0, c.z] });
    asm.rigid(army.lacquer, row, rig.bones.head);
  }

  // 5. plume socket + a 楚 green feather trailing off the peak
  const socket = facetedLathe(
    [[0, 0], [0.078 * hl, 0.020 * hl], [0.060 * hl, 0.058 * hl], [0, 0.070 * hl]],
    8,
  );
  xf(socket, { r: [0.5, 0, 0] });
  xf(socket, { p: [c.x, c.y + RIM + 0.640 * hl, c.z - 0.300 * hl] });
  asm.rigid('gold', socket, rig.bones.head);
  const feather = new THREE.Shape();
  feather.moveTo(0, 0);
  feather.quadraticCurveTo(0.15 * hl, 0.30 * hl, 0.08 * hl, 0.70 * hl);
  feather.quadraticCurveTo(0.01 * hl, 0.34 * hl, -0.03 * hl, 0.02 * hl);
  feather.closePath();
  const fg = bevelExtrude(feather, 0.012 * hl, 0.004 * hl, 4);
  xf(fg, { r: [1.28, 0, -0.16] });
  xf(fg, { p: [c.x, c.y + RIM + 0.680 * hl, c.z - 0.330 * hl] });
  asm.rigid('clothGreen', fg, rig.bones.head);
}

/**
 * 进贤冠 — the Han civil official's crown, worn OVER the 帻 headwrap.
 *
 * Not a helmet and not a general's crown: a soft cloth 帻 closes round the
 * head, and on top of it sits a stiff lacquer 展筩 — a wedge whose ridge
 * RISES FROM FRONT TO BACK — carrying gold 梁 ribs over the crown. The
 * rising wedge is the silhouette: a wedge that grows backwards can be
 * confused with nothing else on the board, where the old two stacked slabs
 * read as a floating red box.
 */
export function addHanScholarCap(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  addHanHeadwrap(asm, rig);
  const t = headTop(rig);
  // 展筩 — a low wedge whose ridge RISES FROM FRONT TO BACK. Authored as a
  // side profile in XY (x = forward) and rotated −π/2 about Y, which is the
  // rotation that carries the shape's +X to world +Z: the other sign points
  // the wedge backwards and it reads as a red box balanced on the head.
  const wedge = new THREE.Shape();
  wedge.moveTo(0.40 * hl, -0.05 * hl); // front lip, low over the brow
  wedge.lineTo(0.42 * hl, 0.07 * hl);
  wedge.lineTo(-0.10 * hl, 0.46 * hl); // ridge peak, over the nape
  wedge.lineTo(-0.36 * hl, 0.40 * hl);
  wedge.lineTo(-0.38 * hl, -0.10 * hl); // back skirt
  wedge.lineTo(0.14 * hl, -0.14 * hl);
  wedge.closePath();
  const board = bevelExtrude(wedge, 0.50 * hl, 0.026 * hl, 3);
  xf(board, { r: [0, -Math.PI / 2, 0] });
  xf(board, { p: [c.x, t.y - 0.06 * hl, c.z - 0.02 * hl] });
  asm.rigid(army.lacquer, board, rig.bones.head);
  // 梁 — gold ribs running front→back over the ridge
  for (const dx of [-0.15, 0.15]) {
    const rib = new THREE.Shape();
    rib.moveTo(0.42 * hl, 0.02 * hl);
    rib.lineTo(-0.10 * hl, 0.50 * hl);
    rib.lineTo(-0.20 * hl, 0.47 * hl);
    rib.lineTo(0.38 * hl, -0.05 * hl);
    rib.closePath();
    const g = bevelExtrude(rib, 0.070 * hl, 0.012 * hl, 2);
    xf(g, { r: [0, -Math.PI / 2, 0] });
    xf(g, { p: [c.x + dx * hl, t.y - 0.06 * hl, c.z - 0.02 * hl] });
    asm.rigid('gold', g, rig.bones.head);
  }
  // 缨 chin cords hanging from the wrap band beside the ears
  for (const s of [1, -1]) {
    const cord = loftTube(
      [
        new THREE.Vector3(c.x + s * 0.34 * hl, c.y + 0.70 * hl, c.z + 0.06 * hl),
        new THREE.Vector3(c.x + s * 0.36 * hl, c.y + 0.40 * hl, c.z + 0.12 * hl),
        new THREE.Vector3(c.x + s * 0.30 * hl, c.y + 0.10 * hl, c.z + 0.14 * hl),
      ],
      [0.020 * hl, 0.016 * hl, 0.006 * hl],
      6,
      { smooth: 1 },
    );
    asm.rigid('gold', cord, rig.bones.head);
  }
}

/**
 * Chu 士 — the phoenix-plume crown: hair drawn up under a low ink cap
 * bound with gold, three gold plumes sweeping back like a 凤 tail, and a
 * 楚 green ribbon trailing from the binding. All curve, no right angle.
 */
export function addChuPlumeCrown(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  // hair to the wrap line, so the crown sits on a head and not on a scalp
  const hair = headShell(hl, {
    front: 0.700, side: 0.560, back: 0.220, grow: 0.016, top: 1.03, segments: 18, rows: 6,
  });
  xf(hair, { p: [c.x, c.y, c.z] });
  asm.rigid('lacquerBlack', hair, rig.bones.head);
  const t = headTop(rig);
  // low cap over the crown of the head — a shell, never a floating dome
  const cap = headShell(hl, { front: 0.760, side: 0.740, back: 0.700, grow: 0.052, top: 1.10, rows: 6 });
  xf(cap, { p: [c.x, c.y, c.z] });
  asm.rigid(army.lacquer, cap, rig.bones.head, { shade: 'smooth' });
  const band = ring(0.40 * hl, 0.030 * hl, 14, 0.060 * hl);
  xf(band, { r: [-0.06, 0, 0] });
  xf(band, { p: [c.x, c.y + 0.780 * hl, c.z] });
  asm.rigid('gold', band, rig.bones.head);
  // Three plumes sweeping back like a 凤 tail — the tallest on the centre
  // line. They have to carry the whole crown: this figure has no helmet
  // bowl and no cheek plates, so the plume spread IS the silhouette, and a
  // small gold tuft on a dark cap reads as nothing at all past codex zoom.
  const plumes: THREE.BufferGeometry[] = [];
  for (const [k, scale] of [[0, 1], [0.62, 0.84], [-0.62, 0.84]] as [number, number][]) {
    const pl = loftTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(k * hl * 0.16, hl * 0.60 * scale, -hl * 0.22 * scale),
        new THREE.Vector3(k * hl * 0.36, hl * 0.92 * scale, -hl * 0.66 * scale),
        new THREE.Vector3(k * hl * 0.48, hl * 0.82 * scale, -hl * 1.14 * scale),
      ],
      [hl * 0.070, hl * 0.062, hl * 0.038, hl * 0.005],
      6,
      { section: [0.42, 1], smooth: 1 },
    );
    xf(pl, { p: [t.x, t.y - 0.10 * hl, t.z - 0.04 * hl] });
    plumes.push(pl);
  }
  asm.rigid('gold', mergeGeos(plumes), rig.bones.head);
  // 楚 green ribbon off the binding, falling behind the ear
  for (const s of [1, -1]) {
    const rib = loftTube(
      [
        new THREE.Vector3(c.x + s * 0.30 * hl, c.y + 0.76 * hl, c.z - 0.16 * hl),
        new THREE.Vector3(c.x + s * 0.36 * hl, c.y + 0.42 * hl, c.z - 0.22 * hl),
        new THREE.Vector3(c.x + s * 0.30 * hl, c.y + 0.08 * hl, c.z - 0.18 * hl),
      ],
      [0.020 * hl, 0.026 * hl, 0.008 * hl],
      6,
      { section: [1, 0.34], smooth: 1 },
    );
    asm.rigid('clothGreen', rib, rig.bones.head);
  }
}

/**
 * 帥/將 — the general's crown, and the most-looked-at silhouette on the
 * board. It is the ARMY WAR HELMET plus rank furniture, never a separate
 * hat: the commander wears what his soldiers wear, then a 冠 over it. That
 * reads correctly (armour first, rank second) and it makes the piece
 * unmistakably outrank 仕, whose crown sits on a bare cloth 帻 with no
 * bowl, no cheek plates and no neck guard under it.
 *
 * Han: a tall squared gold board standing off the bowl with crossed 簪
 * pins — a level, architectural mass.
 * Chu: twin gold horns sweeping back over the nape — a rising curve.
 */
export function addGeneralCrown(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const hl = rig.m.headLen;
  const c = rig.pos('head');
  const square = army.line === 'square';
  if (square) addHanWarHelmet(asm, rig, army, { neckRows: 3 });
  else addChuWarHelmet(asm, rig, army);
  const top = c.clone();
  top.y += (square ? 1.20 : 1.36) * hl;
  if (square) {
    // seat + upright board (冠梁), leaning back a touch off vertical
    const seat = facetedLathe(
      [[0, 0], [0.20 * hl, 0.030 * hl], [0.17 * hl, 0.085 * hl], [0, 0.100 * hl]],
      8,
      Math.PI / 8,
    );
    xf(seat, { p: [top.x, top.y - 0.06 * hl, top.z] });
    asm.rigid('gold', seat, rig.bones.head);
    // 通天冠 — a STEPPED crown, not a placard. A single upright rectangle
    // above the helmet reads as a signboard (and fought the banner behind
    // it for the same silhouette); three narrowing steps read as a crown
    // from any azimuth and stay unmistakably taller than 仕's rising wedge.
    const steps: [number, number, number][] = [
      [0.76 * hl, 0.20 * hl, 0.02 * hl],
      [0.58 * hl, 0.20 * hl, 0.20 * hl],
      [0.36 * hl, 0.22 * hl, 0.38 * hl],
    ];
    const tiers: THREE.BufferGeometry[] = [];
    for (const [w, h, y] of steps) {
      const g = slab(w, h, 0.30 * hl, 0.030 * hl);
      xf(g, { r: [-0.16, 0, 0] });
      xf(g, { p: [top.x, top.y + y + h * 0.5, top.z - 0.03 * hl - y * 0.16] });
      tiers.push(g);
    }
    asm.rigid('gold', mergeGeos(tiers), rig.bones.head);
    // recessed cinnabar field on the lowest step — the rank plaque
    const field = slab(0.46 * hl, 0.11 * hl, 0.06 * hl, 0.024 * hl);
    xf(field, { r: [-0.16, 0, 0] });
    xf(field, { p: [top.x, top.y + 0.12 * hl, top.z + 0.12 * hl] });
    asm.rigid(army.lacquer, field, rig.bones.head);
    // twin upright prongs 鶡尾 flanking the steps
    for (const s of [1, -1]) {
      const prong = loftTube(
        [
          new THREE.Vector3(s * 0.34 * hl, 0.02 * hl, 0),
          new THREE.Vector3(s * 0.40 * hl, 0.30 * hl, -0.06 * hl),
          new THREE.Vector3(s * 0.42 * hl, 0.62 * hl, -0.18 * hl),
        ],
        [0.048 * hl, 0.034 * hl, 0.004 * hl],
        6,
        { section: [0.6, 1], smooth: 1 },
      );
      xf(prong, { p: [top.x, top.y, top.z] });
      asm.rigid(army.lacquer, prong, rig.bones.head);
    }
    // 簪 — the long pin crossing the crown, ends proud on both sides
    const pin = shaft(0.026 * hl, 1.06 * hl, 6, 1);
    xf(pin, { r: [0, 0, Math.PI / 2] });
    xf(pin, { r: [0, 0.16, 0] });
    xf(pin, { p: [top.x, top.y + 0.05 * hl, top.z - 0.02 * hl] });
    asm.rigid('ivory', pin, rig.bones.head);
  } else {
    // Chu: a coiled gold seat and twin horns sweeping back over the nape
    const seat = facetedLathe(
      [[0, 0], [0.17 * hl, 0.026 * hl], [0.14 * hl, 0.075 * hl], [0, 0.095 * hl]],
      10,
    );
    xf(seat, { r: [0.34, 0, 0] });
    xf(seat, { p: [top.x, top.y - 0.20 * hl, top.z - 0.20 * hl] });
    asm.rigid('gold', seat, rig.bones.head);
    for (const s of [1, -1]) {
      const horn = loftTube(
        [
          new THREE.Vector3(s * 0.12 * hl, -0.14 * hl, -0.16 * hl),
          new THREE.Vector3(s * 0.36 * hl, 0.26 * hl, -0.32 * hl),
          new THREE.Vector3(s * 0.46 * hl, 0.58 * hl, -0.66 * hl),
          new THREE.Vector3(s * 0.36 * hl, 0.70 * hl, -1.02 * hl),
        ],
        [0.062 * hl, 0.050 * hl, 0.030 * hl, 0.004 * hl],
        7,
        { section: [0.7, 1], smooth: 1 },
      );
      xf(horn, { p: [top.x, top.y, top.z] });
      asm.rigid('gold', horn, rig.bones.head);
    }
    // centre finial between the horns
    const fin = facetedLathe(
      [[0, 0], [0.070 * hl, 0.030 * hl], [0.048 * hl, 0.090 * hl], [0.062 * hl, 0.130 * hl], [0, 0.210 * hl]],
      8,
    );
    xf(fin, { p: [top.x, top.y - 0.16 * hl, top.z - 0.22 * hl] });
    asm.rigid('gold', fin, rig.bones.head);
  }
}
