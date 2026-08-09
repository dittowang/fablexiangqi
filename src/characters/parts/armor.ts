/**
 * Armour + garments — lamellar cuirasses, shoulder guards, armoured
 * skirts, robes, cloaks, belts, sashes and low-relief motif bands.
 *
 * The loudest army difference lives here. Han 甲: SQUARE plates laced in
 * level courses, shallow flare, tight short war-skirt, 回纹 meander band.
 * Chu 甲: smaller pointed SCALES rolled into a diagonal overlap with
 * staggered courses, deeper flare, long sash with rear streamers, 卷云纹
 * scrollwork. Both are struck-edge surfaces: plates keep hard normals even
 * when the family is a cloth ramp (`shade: 'hard'`).
 *
 * ONE PLATE SIZE PER ARMY, EVERYWHERE. Cuirass, war-skirt, pauldron lames
 * and helmet neck guard all call `course()` to get their plate count from
 * their own radius, so nothing on the figure can drift to a coarser scale
 * than the chest. That was the previous build's loudest remaining blocky
 * cue: fine scales above a skirt of hip-wide tongues.
 */
import * as THREE from 'three';
import type { Army, ArmyPlate } from '../army';
import type { UnitAssembler } from '../assembler';
import type { MaterialFamily } from '../../core/palette';
import type { HumanoidRig } from '../rig';
import {
  bevelExtrude,
  chamferRect,
  facetedLathe,
  lamellarRow,
  loftTube,
  mergeGeos,
  ring,
  slab,
  wrapBandY,
  wrapDiscZ,
  xf,
} from './common';

/** Legacy plate spec — what every unit built before the sculpt round used. */
const LEGACY_PLATE: Record<'square' | 'curve', ArmyPlate> = {
  square: {
    count: 9, width: 0, height: 0.07, overlap: 1.1,
    taper: 0.98, chamfer: 0.22, flare: 0.1, roll: 0, stagger: 0, tip: false,
  },
  curve: {
    count: 9, width: 0, height: 0.07, overlap: 1.1,
    taper: 0.8, chamfer: 0.22, flare: 0.2, roll: 0, stagger: 0, tip: false,
  },
};

function plateOf(army: Army, opts?: { plate?: ArmyPlate }): ArmyPlate {
  return opts?.plate ?? LEGACY_PLATE[army.square ? 'square' : 'curve'];
}

/**
 * THE PLATE-MODULE RULE. A course wraps `radius` with plates of the army's
 * fixed width, so the plate SIZE is identical on the cuirass, the war-skirt,
 * a pauldron lame and a helmet neck guard, and only the COUNT changes with
 * the radius. This is what stops a fine-scaled chest sitting above a skirt
 * of big tongues. Returns the count and the width to hand `lamellarRow`.
 */
export function course(pl: ArmyPlate, radius: number, height: number, arc = Math.PI * 2): {
  count: number;
  plateW: number;
} {
  const w = pl.width * height;
  const count = Math.max(3, Math.round((arc * radius * pl.overlap) / w));
  return { count, plateW: (arc * radius * pl.overlap) / count };
}

export interface CuirassOpts {
  broad?: number;
  /** opt into the army's rebuilt lamellar language */
  plate?: ArmyPlate;
}

/** Lamellar cuirass: chest band + scale courses; rigid to the spine bones. */
export function addCuirass(asm: UnitAssembler, rig: HumanoidRig, army: Army, opts: CuirassOpts = {}): void {
  const { p, m } = rig;
  const broad = opts.broad ?? 1;
  const R = p.shoulderWidth * 0.5 * broad;
  const pl = plateOf(army, opts);
  const custom = !!opts.plate;
  // chest band (solid lacquer breastplate ring)
  const band = facetedLathe(
    [
      [R * 0.96, m.chestY - 0.03 * p.height],
      [R * 1.04, m.chestY + 0.01 * p.height],
      [R * 1.0, m.shoulderY - 0.01 * p.height],
      [R * 0.78, m.shoulderY + 0.02 * p.height],
    ],
    custom ? (army.line === 'square' ? 12 : 16) : 8,
    Math.PI / 8,
  );
  xf(band, { s: [1, 1, 0.8] });
  xf(band, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(army.lacquer, band, rig.bones.spine2);
  // Scale courses chest → hip. The course COUNT is derived from the span so
  // the plates lace all the way to where the skirt starts instead of
  // stopping two courses short and leaving a bare cloth waist.
  const pitch = custom ? pl.height * 0.62 : 0.048;
  const topY = m.chestY - 0.018 * p.height;
  const rows = custom
    ? Math.max(2, Math.round((topY - (m.hipY + 0.03 * p.height)) / (pitch * p.height)))
    : 2;
  for (let i = 0; i < rows; i++) {
    const y = topY - i * pitch * p.height;
    const rad = R * (1.0 - i * 0.014);
    const c = custom
      ? course(pl, rad, p.height)
      : { count: pl.count, plateW: (2 * Math.PI * rad * 1.1) / pl.count };
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: c.plateW,
      plateH: pl.height * p.height,
      plateT: (custom ? 0.008 : 0.011) * p.height,
      count: c.count,
      flare: pl.flare,
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: pl.roll,
      stagger: pl.stagger * pl.height * p.height,
      bevel: !custom,
      tip: custom && pl.tip,
    });
    xf(row, { s: [1, 1, 0.82] });
    xf(row, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
    asm.rigid(army.lacquer, row, i === 0 ? rig.bones.spine2 : rig.bones.spine1);
  }
}

export interface SkirtOpts {
  rows?: number;
  plate?: ArmyPlate;
  /** hem drop multiplier — Han rides short and tight, Chu hangs longer */
  length?: number;
}

/**
 * Armoured skirt: flared scale courses from the hips.
 *
 * The rebuilt language runs the SAME plate module as the cuirass down the
 * skirt — the count grows with the flaring radius, the plate never does —
 * so the armour reads as one fabric of plates from collarbone to knee. The
 * old two courses of hip-wide tongues were the loudest blocky cue left on
 * the figure once the body stopped being blocky.
 */
export function addArmorSkirt(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: SkirtOpts | number = {},
): void {
  const o: SkirtOpts = typeof opts === 'number' ? { rows: opts } : opts;
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.42;
  const pl = plateOf(army, o);
  const custom = !!o.plate;
  const len = o.length ?? 1;
  // rebuilt: courses at the plate pitch, run to the same hem as before
  const plateH = custom ? pl.height * p.height * 1.02 : 0.095 * len * p.height;
  const pitch = custom ? plateH * 0.60 : 0.058 * len * p.height;
  const rows = o.rows ?? (custom
    ? Math.max(2, Math.round((m.hipY + 0.02 * p.height - plateH - (m.hipY - 0.113 * len * p.height)) / pitch) + 1)
    : 2);
  for (let i = 0; i < rows; i++) {
    const y = m.hipY + 0.02 * p.height - i * pitch;
    const rad = R + i * (custom ? 0.016 : 0.024) * p.height;
    const c = custom
      ? course(pl, rad, p.height)
      : { count: 8, plateW: (2 * Math.PI * rad * 1.12) / 8 };
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: c.plateW,
      plateH,
      plateT: (custom ? 0.008 : 0.011) * p.height,
      count: c.count,
      flare: (custom ? pl.flare + 0.10 : 0.28) + i * (custom ? 0.05 : 0.1),
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: custom ? pl.roll : 0,
      stagger: custom ? pl.stagger * pl.height * p.height : 0,
      bevel: !custom,
      tip: custom && pl.tip,
    });
    xf(row, { s: [1, 1, 0.85] });
    xf(row, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
    // plates authored in a cloth ramp are still plates — keep them struck
    asm.rigid(army.cloth, row, rig.bones.pelvis, { shade: 'hard' });
  }
}

/**
 * Shoulder guards.
 *
 * The rebuilt language (`language: true`) is a PAULDRON, not a tab:
 * a closed shell whose profile follows the deltoid — tucked at the shoulder
 * seam, swelling to ~1.6× the sleeve radius over the muscle belly, then
 * drawn back in as it turns down the arm — and under it LAMES CUT FROM THE
 * ARMY'S OWN PLATE MODULE on an outward-facing arc, so the shoulder wears
 * the same plates as the chest (three square ones for Han, four rolled
 * scales for Chu) instead of inventing a shape of its own.
 * Its axis is laid along the rig's own upper-arm direction, so armour
 * caps the shoulder instead of hovering beside it.
 *
 * The legacy path (no `language`) is byte-identical to the pre-rebuild
 * guard and is what the other twelve units still wear.
 */
export function addShoulderGuards(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { language?: boolean } = {},
): void {
  const { p } = rig;
  const lang = !!opts.language;
  if (lang) {
    addPauldron(asm, rig, army);
    return;
  }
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
    xf(guard, { r: [0, 0, s * 0.42] });
    xf(guard, { p: [sh.x - s * 0.006 * p.height, sh.y - 0.024 * p.height, sh.z] });
    asm.rigid(army.lacquer, guard, rig.bones[`upperArm${suffix}`]);
  }
}

/** The rebuilt pauldron — see `addShoulderGuards`. */
function addPauldron(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p } = rig;
  const H = p.height;
  const square = army.line === 'square';
  const seg = square ? 8 : 10;
  // arm axis: shoulder → elbow, so the cap sits ON the deltoid
  for (const s of [1, -1] as const) {
    const suffix = s === 1 ? 'L' : 'R';
    const sh = rig.pos(`upperArm${suffix}`);
    const el = rig.pos(`forearm${suffix}`);
    const lean = Math.atan2(Math.abs(el.x - sh.x), Math.abs(sh.y - el.y));
    const geos: THREE.BufferGeometry[] = [];
    // cap shell over the deltoid — closed profile, so it has an underside
    const cap: [number, number][] = square
      ? [
        [0.030 * H, -0.052 * H], // inner hem (tucked under the arm)
        [0.079 * H, -0.048 * H], // outer hem
        [0.083 * H, -0.018 * H], // widest, over the muscle belly
        [0.076 * H, 0.014 * H],
        [0.055 * H, 0.040 * H],
        [0.026 * H, 0.054 * H],
        [0, 0.058 * H],
      ]
      : [
        // Chu sits FLATTER: a round cap on a shoulder reads as a bun, and
        // this army's armour is scales, not a smooth dome
        [0.028 * H, -0.046 * H],
        [0.070 * H, -0.042 * H],
        [0.075 * H, -0.014 * H],
        [0.066 * H, 0.010 * H],
        [0.046 * H, 0.030 * H],
        [0.021 * H, 0.042 * H],
        [0, 0.046 * H],
      ];
    geos.push(facetedLathe(cap, seg, square ? Math.PI / 8 : 0));
    // lames from the army plate module, on an arc facing outboard
    const pl = army.plate;
    const outward = s * (Math.PI / 2);
    const arc = Math.PI * (square ? 1.02 : 1.18);
    const lameN = square ? 2 : 3;
    for (let i = 0; i < lameN; i++) {
      const rad = (square ? 0.074 : 0.068) * H + i * 0.006 * H;
      const cs = course(pl, rad, H, arc);
      const row = lamellarRow({
        radius: rad,
        y: -(0.030 + i * 0.026) * H,
        plateW: cs.plateW,
        plateH: pl.height * H * 0.62,
        plateT: 0.008 * H,
        count: cs.count,
        phiStart: outward - arc / 2,
        phiLength: arc,
        flare: 0.10 + i * 0.14,
        taper: pl.taper,
        chamfer: pl.chamfer,
        roll: square ? 0 : pl.roll * 0.6,
        stagger: 0,
        bevel: false,
        tip: pl.tip,
      });
      geos.push(row);
    }
    const guard = mergeGeos(geos);
    xf(guard, { r: [0, 0, s * lean] });
    xf(guard, { p: [sh.x + s * 0.004 * H, sh.y - 0.014 * H, sh.z - 0.002 * H] });
    asm.rigid(army.lacquer, guard, rig.bones[`upperArm${suffix}`]);
  }
}

/** Belt with gold buckle plate. Straps stay struck-edged, not wrapped. */
export function addBelt(asm: UnitAssembler, rig: HumanoidRig): void {
  const { p, m } = rig;
  const R = p.shoulderWidth * 0.41;
  const belt = ring(R, 0.012 * p.height, 10);
  xf(belt, { s: [1, 1, 0.82] });
  xf(belt, { p: [rig.origin.x, rig.origin.y + m.waistY + 0.01 * p.height, rig.origin.z] });
  asm.rigid('leather', belt, rig.bones.spine1, { shade: 'hard' });
  const buckle = slab(0.035 * p.height, 0.03 * p.height, 0.012 * p.height);
  xf(buckle, { p: [rig.origin.x, rig.origin.y + m.waistY + 0.01 * p.height, rig.origin.z + R * 0.85] });
  asm.rigid('gold', buckle, rig.bones.spine1);
}

// ---------------------------------------------------------------------------
// low-relief motif bands — 回纹 (Han) vs 卷云纹 (Chu)
// ---------------------------------------------------------------------------

/** One 回纹 key-fret repeat as four bars, in a band-local XY frame. */
function huiRepeat(x0: number, u: number, h: number): THREE.Shape[] {
  const bar = (a: number, b: number, c: number, d: number): THREE.Shape => {
    const s = new THREE.Shape();
    s.moveTo(x0 + a * u, c * h);
    s.lineTo(x0 + b * u, c * h);
    s.lineTo(x0 + b * u, d * h);
    s.lineTo(x0 + a * u, d * h);
    s.closePath();
    return s;
  };
  // a CONNECTED key fret: the bottom rail runs the full repeat so the line
  // is continuous around the band, then spirals inward
  return [
    bar(0.00, 1.00, 0.08, 0.24), // bottom rail (joins the next repeat)
    bar(0.74, 0.90, 0.08, 0.90), // right upright
    bar(0.22, 0.90, 0.74, 0.90), // top rail
    bar(0.22, 0.38, 0.40, 0.90), // inner upright
    bar(0.22, 0.60, 0.40, 0.56), // inner rail
  ];
}

/**
 * One 卷云纹 scroll: ONE simple polygon — a straight tail running into a
 * ribbon that spirals inward, so consecutive repeats read as a continuous
 * rolling cloud. It must stay a simple (non-self-intersecting) outline:
 * the earlier two-piece version fed a degenerate polygon to the extruder
 * and triangulated into scattered gold slivers.
 */
function cloudRepeat(x0: number, u: number, h: number, _flip: number): THREE.Shape[] {
  const r0 = Math.min(h * 0.33, u * 0.30), tw = Math.min(h * 0.15, u * 0.12);
  // The coil sits at the END of the repeat and the tail runs the WHOLE way
  // back to (just past) its start, so consecutive repeats butt into one
  // another and the band reads as ONE rolling cloud. Authored with the coil
  // centred mid-repeat, the tail stopped ~40% short and the ring rendered as
  // a scatter of disconnected gold hooks — which is exactly what the shield
  // was doing.
  const cx = x0 + u - r0 * 1.15, cy = h * 0.52;
  // N is the spiral's step count and it is a TRIANGLE DIAL: each step costs
  // 2 cap tris + 2 wall tris across the extrusion, and a Chu figure wears
  // ~17 repeats between its waist band and its shield. Ten reads as a
  // smooth coil at codex zoom and is invisible at the gameplay camera.
  const N = 10, sweep = Math.PI * 1.62, a0 = Math.PI;
  const x1 = x0 - u * 0.03; // lap into the previous repeat
  const outer: THREE.Vector2[] = [new THREE.Vector2(x1, cy + tw * 0.8)];
  const inner: THREE.Vector2[] = [new THREE.Vector2(x1, cy - tw * 0.8)];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = a0 + t * sweep;
    const r = r0 * (1 - 0.58 * t);
    const w = tw * (1 - 0.5 * t);
    outer.push(new THREE.Vector2(cx + Math.cos(a) * (r + w), cy + Math.sin(a) * (r + w)));
    inner.push(new THREE.Vector2(cx + Math.cos(a) * (r - w), cy + Math.sin(a) * (r - w)));
  }
  const s = new THREE.Shape();
  s.moveTo(outer[0].x, outer[0].y);
  for (let i = 1; i < outer.length; i++) s.lineTo(outer[i].x, outer[i].y);
  for (let i = inner.length - 1; i >= 0; i--) s.lineTo(inner[i].x, inner[i].y);
  s.closePath();
  return [s];
}

export interface MotifBandOpts {
  /** cylinder radius the band wraps onto */
  radius: number;
  /** band centre height, unit space */
  y: number;
  /** band height */
  height: number;
  /** relief off the surface */
  relief?: number;
  /** number of repeats around the full circle */
  repeats?: number;
  /** front-to-back squash matching the body section */
  squashZ?: number;
}

/**
 * A wrapped low-relief ornament band. Geometry only — no textures exist in
 * this project — so the motif catches the light ramp at its own edges.
 */
export function motifShapes(army: Army, length: number, height: number, reps: number): THREE.Shape[] {
  const u = length / reps;
  const shapes: THREE.Shape[] = [];
  for (let i = 0; i < reps; i++) {
    if (army.motif === 'hui') shapes.push(...huiRepeat(i * u, u, height));
    else shapes.push(...cloudRepeat(i * u, u, height, i % 2 === 0 ? 1 : -1));
  }
  return shapes;
}

/**
 * Flat ornament strip in the army's motif family, centred on the origin,
 * running along +X with the relief toward +Z. For shield faces and rims.
 */
export function motifStrip(
  army: Army,
  length: number,
  height: number,
  relief: number,
  reps: number,
): THREE.BufferGeometry {
  const g = bevelExtrude(motifShapes(army, length, height, reps), relief, 0, 2);
  g.translate(-length / 2, -height / 2, relief / 2);
  return g;
}

/**
 * A motif band closed into a ring in the XY plane, relief toward +Z — for a
 * shield face or a roundel.
 *
 * TWO RULES, and breaking either is what turned the Chu shield's 卷云纹
 * into a scatter of gold walking-sticks.
 *
 * 1. CENTRE THE BAND ON THE RADIUS. `wrapDiscZ` maps the band's y onto
 *    radius, so tangential lengths scale by r/R across the band. Authored
 *    with y ∈ [0, height] the scroll's outer coil was stretched by
 *    (R+height)/R — over 50% on the shield — and the inner one crushed.
 *    Centred on the radius the stretch is ±height/2R, and the caller keeps
 *    `height ≲ 0.3·radius` so that stays under ±15%.
 * 2. REPEAT LENGTH MUST BE SHORT AGAINST THE RADIUS. Instancing one flat
 *    repeat by rotation (the obvious implementation) lays each repeat on a
 *    CHORD; at the shield's radius one sixth of the circle sagged a tenth
 *    of the disc radius inboard, so no repeat met its neighbour and the
 *    band never closed. Wrapping the whole strip removes the failure mode
 *    outright — every point lands on its true arc.
 */
export function motifRing(
  army: Army,
  o: { radius: number; height: number; relief: number; repeats: number },
): THREE.BufferGeometry {
  const circ = 2 * Math.PI * o.radius;
  const g = bevelExtrude(motifShapes(army, circ, o.height, o.repeats), o.relief, 0, 2);
  g.translate(0, -o.height / 2, o.relief / 2); // band centred on the radius
  return wrapDiscZ(g, o.radius);
}

export function motifBand(army: Army, o: MotifBandOpts): THREE.BufferGeometry {
  const reps = o.repeats ?? (army.motif === 'hui' ? 10 : 8);
  const circ = 2 * Math.PI * o.radius;
  const shapes = motifShapes(army, circ, o.height, reps);
  const g = bevelExtrude(shapes, o.relief ?? o.height * 0.24, 0, 2);
  // bevelExtrude centres the depth on 0 — push the relief outward instead
  g.translate(0, -o.height / 2, (o.relief ?? o.height * 0.24) / 2);
  wrapBandY(g, o.radius);
  xf(g, { s: [1, 1, o.squashZ ?? 1] });
  g.translate(0, o.y, 0);
  return g;
}

/** Ornament band around the waist/hem, in the army's motif family. */
export function addMotifBand(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  o: MotifBandOpts,
  bone = rig.bones.spine1,
): void {
  const g = motifBand(army, o);
  xf(g, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid('gold', g, bone);
}

/**
 * Chu sash: a wide waist wrap knotted at the front with two streamers
 * falling behind — the cloth dynamic that reads as 楚 elasticity even in
 * silhouette.
 */
export function addSash(asm: UnitAssembler, rig: HumanoidRig, army: Army): void {
  const { p, m } = rig;
  // worn OVER the lamellar (which reaches from chest to hip on this build),
  // so the cloth actually shows instead of being buried under plate
  const R = p.shoulderWidth * 0.52;
  const y = m.waistY + 0.018 * p.height;
  const wrap = facetedLathe(
    [
      [R * 0.985, y - 0.028 * p.height],
      [R * 1.02, y - 0.014 * p.height],
      [R * 1.02, y + 0.014 * p.height],
      [R * 0.985, y + 0.028 * p.height],
    ],
    14,
  );
  xf(wrap, { s: [1, 1, 0.84] });
  xf(wrap, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(army.clothAlt, wrap, rig.bones.spine1);
  // knot — a flat tie, not a lump: it reads as cloth pulled through itself
  const knot = slab(0.045 * p.height, 0.028 * p.height, 0.013 * p.height, 0.008 * p.height);
  xf(knot, { r: [0, 0, 0.34] });
  xf(knot, { p: [rig.origin.x + 0.018 * p.height, rig.origin.y + y, rig.origin.z + R * 0.83] });
  asm.rigid(army.clothAlt, knot, rig.bones.spine1, { shade: 'hard' });
  // two rear streamers, curling outward as they fall
  for (const s of [1, -1]) {
    const top = new THREE.Vector3(
      rig.origin.x + s * R * 0.34,
      rig.origin.y + y - 0.01 * p.height,
      rig.origin.z - R * 0.76,
    );
    const tail = top.clone().add(new THREE.Vector3(s * 0.05 * p.height, -0.30 * p.height, -0.035 * p.height));
    const streamer = loftTube(
      [
        top,
        top.clone().lerp(tail, 0.34).add(new THREE.Vector3(s * 0.012 * p.height, 0, -0.012 * p.height)),
        top.clone().lerp(tail, 0.72),
        tail,
      ],
      [0.021 * p.height, 0.024 * p.height, 0.019 * p.height, 0.009 * p.height],
      8,
      { section: [1, 0.34] },
    );
    asm.organic(army.clothAlt, streamer, rig.bones as unknown as Record<string, THREE.Bone>, {
      spine1: R * 0.5,
      pelvis: R * 0.6,
    });
  }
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
export function addNeckCloth(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { language?: boolean; family?: MaterialFamily } = {},
): void {
  const { p, m } = rig;
  const lang = !!opts.language;
  const R = p.shoulderWidth * 0.34;
  const seg = lang ? (army.line === 'square' ? 4 : 12) : army.square ? 4 : 8;
  const phi = lang ? (army.line === 'square' ? Math.PI / 4 : Math.PI / 12) : army.square ? Math.PI / 4 : Math.PI / 8;
  // the collar hem sits ABOVE the cuirass shoulder line in the rebuilt
  // language: dropping it below produced a scalloped intersection curve
  // against the breastplate that read as a paper ruff
  const w = lang ? (army.line === 'square' ? 1.04 : 1.02) : 1.5;
  const hem = lang ? m.shoulderY + 0.012 * p.height : m.shoulderY - 0.012 * p.height;
  const collar = facetedLathe(
    [
      [R * (w - 0.06), hem],
      [R * w, hem + (lang ? 0.016 : 0.012) * p.height],
      [R * 0.85, m.neckY + 0.015 * p.height],
      [R * 0.62, m.neckY + 0.042 * p.height],
      [R * 0.5, m.neckY + 0.04 * p.height],
    ],
    seg,
    phi,
  );
  xf(collar, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(opts.family ?? army.cloth, collar, rig.bones.neck, { shade: 'hard' });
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
