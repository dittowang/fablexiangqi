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
  ribbon,
  ring,
  sectionRing,
  slab,
  stitchRings,
  wrapBandY,
  wrapDiscZ,
  xf,
  type RibbonPt,
} from './common';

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
  /** override the army plate module (unused today; the module is the rule) */
  plate?: ArmyPlate;
  /** 护心镜 mirror boss at the centre of the chest — rank furniture */
  mirror?: boolean;
}

/** Lamellar cuirass: chest band + scale courses; rigid to the spine bones. */
export function addCuirass(asm: UnitAssembler, rig: HumanoidRig, army: Army, opts: CuirassOpts = {}): void {
  const { p, m } = rig;
  const broad = opts.broad ?? 1;
  const R = p.shoulderWidth * 0.5 * broad;
  const pl = opts.plate ?? army.plate;
  // chest band (solid lacquer breastplate ring)
  const band = facetedLathe(
    [
      [R * 0.96, m.chestY - 0.03 * p.height],
      [R * 1.04, m.chestY + 0.01 * p.height],
      [R * 1.0, m.shoulderY - 0.01 * p.height],
      [R * 0.78, m.shoulderY + 0.02 * p.height],
    ],
    army.line === 'square' ? 12 : 16,
    Math.PI / 8,
  );
  xf(band, { s: [1, 1, 0.8] });
  xf(band, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(army.lacquer, band, rig.bones.spine2);
  // Scale courses chest → hip. The course COUNT is derived from the span so
  // the plates lace all the way to where the skirt starts instead of
  // stopping two courses short and leaving a bare cloth waist.
  const pitch = pl.height * 0.62;
  const topY = m.chestY - 0.018 * p.height;
  const rows = Math.max(2, Math.round((topY - (m.hipY + 0.03 * p.height)) / (pitch * p.height)));
  for (let i = 0; i < rows; i++) {
    const y = topY - i * pitch * p.height;
    const rad = R * (1.0 - i * 0.014);
    const c = course(pl, rad, p.height);
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: c.plateW,
      plateH: pl.height * p.height,
      plateT: 0.008 * p.height,
      count: c.count,
      flare: pl.flare,
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: pl.roll,
      stagger: pl.stagger * pl.height * p.height,
      bevel: false,
      tip: pl.tip,
    });
    xf(row, { s: [1, 1, 0.82] });
    xf(row, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
    asm.rigid(army.lacquer, row, i === 0 ? rig.bones.spine2 : rig.bones.spine1);
  }
  if (opts.mirror) {
    // 护心镜 — a gold heart-guard disc laced over the plates. The one piece
    // of armour furniture the rank and file never wear, so it is a rank
    // signal that survives to the gameplay camera as a bright accent.
    const rr = 0.050 * p.height;
    const mir = facetedLathe(
      [
        [0, 0],
        [rr * 0.72, 0.004 * p.height],
        [rr * 0.96, 0.012 * p.height],
        [rr, 0.020 * p.height],
        [rr * 0.86, 0.026 * p.height],
        [rr * 0.40, 0.030 * p.height],
        [0, 0.026 * p.height],
      ],
      army.line === 'square' ? 8 : 14,
      army.line === 'square' ? Math.PI / 8 : 0,
    );
    xf(mir, { r: [Math.PI / 2, 0, 0] });
    xf(mir, {
      p: [rig.origin.x, rig.origin.y + m.chestY - 0.030 * p.height, rig.origin.z + R * 0.80],
    });
    asm.rigid('gold', mir, rig.bones.spine2);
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
  const pl = o.plate ?? army.plate;
  const len = o.length ?? 1;
  const plateH = pl.height * p.height * 1.02;
  const pitch = plateH * 0.60;
  const rows = o.rows
    ?? Math.max(2, Math.round((m.hipY + 0.02 * p.height - plateH - (m.hipY - 0.113 * len * p.height)) / pitch) + 1);
  for (let i = 0; i < rows; i++) {
    const y = m.hipY + 0.02 * p.height - i * pitch;
    const rad = R + i * 0.016 * p.height;
    const c = course(pl, rad, p.height);
    const row = lamellarRow({
      radius: rad,
      y,
      plateW: c.plateW,
      plateH,
      plateT: 0.008 * p.height,
      count: c.count,
      flare: pl.flare + 0.10 + i * 0.05,
      taper: pl.taper,
      chamfer: pl.chamfer,
      roll: pl.roll,
      stagger: pl.stagger * pl.height * p.height,
      bevel: false,
      tip: pl.tip,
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
 * A PAULDRON, not a tab: a closed shell whose profile follows the deltoid —
 * tucked at the shoulder seam, swelling to ~1.6× the sleeve radius over the
 * muscle belly, then drawn back in as it turns down the arm — and under it
 * LAMES CUT FROM THE ARMY'S OWN PLATE MODULE on an outward-facing arc, so
 * the shoulder wears the same plates as the chest instead of inventing a
 * shape of its own. Its axis is laid along the rig's own upper-arm
 * direction, so armour caps the shoulder instead of hovering beside it.
 */
export function addShoulderGuards(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { lames?: number } = {},
): void {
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
    // lames from the army plate module, on an arc facing outboard. The COUNT
    // is rank: a general's pauldron runs a course further down the arm than
    // a soldier's, which is a difference you can still see in silhouette.
    const pl = army.plate;
    const outward = s * (Math.PI / 2);
    const arc = Math.PI * (square ? 1.02 : 1.18);
    const lameN = opts.lames ?? (square ? 2 : 3);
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

// ---------------------------------------------------------------------------
// garments — collar roll, official's robe, general's cloak
// ---------------------------------------------------------------------------

/**
 * A ROLLED cloth collar: rings that lap the shoulder line, climb the neck
 * and turn OUT again at the throat as a folded lip.
 *
 * This replaces a 4-segment lathe cone, which is the same construction a
 * paper party hat has — and read as exactly that: on the Han soldier, in
 * undyed ivory, it was a hard white BOX sitting on the chest, the loudest
 * defect on the portrait. Three things fix it and all three matter: enough
 * segments that the collar is a rolled tube rather than a prism, an
 * out-turned lip so the top edge is a fold and not a cut, and — because
 * this is cloth, whatever ramp it is painted in — smooth 分染 shading, so
 * the pigment band sweeps round the roll instead of stopping at four
 * plane breaks.
 */
function collarStack(o: {
  R: number;
  hem: number;
  neck: number;
  kF: number;
  seg: number;
  squashZ: number;
}): THREE.BufferGeometry {
  // [y, widthK, cornerK] — hem lap, roll belly, throat, out-turned lip
  const bands: [number, number, number][] = [
    [o.hem, 0.94, o.kF + 0.10],
    [o.hem + (o.neck - o.hem) * 0.22, 1.03, o.kF + 0.06],
    [o.hem + (o.neck - o.hem) * 0.58, 0.86, o.kF + 0.14],
    [o.neck, 0.66, o.kF + 0.22],
    [o.neck + (o.neck - o.hem) * 0.34, 0.61, o.kF + 0.26],
    [o.neck + (o.neck - o.hem) * 0.52, 0.72, o.kF + 0.20],
    [o.neck + (o.neck - o.hem) * 0.60, 0.66, o.kF + 0.24],
  ];
  const rings = bands.map(([y, wk, k]) => {
    const halfW = o.R * wk;
    return sectionRing(y, {
      halfW,
      front: halfW * o.squashZ,
      back: halfW * o.squashZ * 0.96,
      kFront: k,
      kBack: Math.min(1, k + 0.14),
    }, o.seg);
  });
  return stitchRings(rings, { capStart: true, capEnd: true });
}

/** Pointed rain-collar over the cuirass — also seats the head visually. */
export function addNeckCloth(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { family?: MaterialFamily } = {},
): void {
  const { p, m } = rig;
  const collar = collarStack({
    R: p.shoulderWidth * 0.347,
    hem: m.shoulderY + 0.010 * p.height,
    neck: m.neckY + 0.014 * p.height,
    kF: army.planeK - 0.06,
    seg: army.line === 'square' ? 14 : 16,
    squashZ: 0.92,
  });
  xf(collar, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  // cloth, whichever ramp it is dyed in — 分染, never a struck plate
  asm.rigid(opts.family ?? army.cloth, collar, rig.bones.neck, { shade: 'smooth' });
}

export interface RobeOpts {
  /** hem flare multiplier */
  flare?: number;
}

/**
 * 深衣 — the civil official's robe.
 *
 * Was a four-segment lathe from hem to neck: a drum. A robe is not a drum.
 * The rebuild is a section stack with the three things that make cloth read
 * as a garment worn by a body: a SHOULDER FALL (the shelf the sleeve hangs
 * off, level on Han and sloped on Chu), a WAIST the sash can bite into, and
 * a HEM FLARE that opens below the knee. Over it goes the 交领右衽 crossed
 * collar — the left panel laid over the right, closing in a V at the throat
 * — which is the single feature that says "robe, not cassock" at codex
 * zoom, and it is the wearer's own body that the ink lapel edges follow.
 */
export function addRobe(asm: UnitAssembler, rig: HumanoidRig, army: Army, o: RobeOpts = {}): void {
  const { p, m } = rig;
  const H = p.height;
  const R = p.shoulderWidth * 0.5;
  const square = army.line === 'square';
  const kF = army.planeK - 0.08;
  const hemY = 0.012 * H;
  const flare = (o.flare ?? 1) * (square ? 1.92 : 2.06);
  // [y, halfWidth/R, depth/halfWidth, cornerK]
  const bands: [number, number, number, number][] = [
    [hemY, flare * 0.97, 0.80, kF + 0.20],
    [hemY + 0.016 * H, flare, 0.80, kF + 0.20],
    [m.hipY - 0.150 * H, flare * 0.78, 0.80, kF + 0.16],
    [m.hipY - 0.062 * H, 1.34, 0.80, kF + 0.12],
    [m.hipY + 0.020 * H, 1.10, 0.79, kF + 0.08],
    [m.waistY, 0.93, 0.78, kF + 0.02], // the waist the sash bites
    [m.waistY + (m.chestY - m.waistY) * 0.6, 1.00, 0.77, kF],
    [m.chestY, 1.04, 0.76, kF],
    [m.shoulderY - 0.012 * H, 1.06, 0.72, kF + 0.04],
    [m.shoulderY + 0.016 * H, 0.94, 0.68, kF + 0.12], // shoulder fall
    [m.neckY + 0.010 * H, 0.48, 0.84, 0.94],
    [m.neckY + 0.026 * H, 0.14, 0.92, 1.0],
  ];
  const slope = army.shoulderSlope * H;
  const rings = bands.map(([y, wk, dk, k], i) => {
    const halfW = R * wk;
    const ring = sectionRing(y, {
      halfW,
      front: halfW * dk,
      back: halfW * dk * 0.95,
      kFront: k,
      kBack: Math.min(1, k + 0.16),
    }, square ? 14 : 16);
    if (slope > 0 && i >= 8 && i <= 9) {
      for (const v of ring) v.y -= slope * Math.pow(Math.abs(v.x) / halfW, 1.4);
    }
    // Chu sweeps the hem: the front corners lift and the back trails, so
    // the skirt reads as moving cloth rather than a bell
    if (!square && i <= 2) {
      for (const v of ring) v.y += (v.z > 0 ? 1 : -1) * 0.012 * H * (1 - Math.abs(v.x) / halfW);
    }
    return ring;
  });
  const robe = stitchRings(rings, { capStart: true, capEnd: true });
  xf(robe, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.cloth, robe, rig.bones as unknown as Record<string, THREE.Bone>, {
    pelvis: R * 0.7,
    spine1: R * 0.6,
    spine2: R * 0.6,
    thighL: R * 0.5,
    thighR: R * 0.5,
  });

  // ---- 交领右衽 -----------------------------------------------------------
  // Surface sampler for the robe front, so the lapels lie ON the garment.
  const bandAt = (y: number): [number, number, number] => {
    let i = 0;
    while (i < bands.length - 2 && bands[i + 1][0] < y) i++;
    const t = THREE.MathUtils.clamp((y - bands[i][0]) / (bands[i + 1][0] - bands[i][0]), 0, 1);
    const L = (a: number, b: number): number => a + (b - a) * t;
    return [L(bands[i][1], bands[i + 1][1]), L(bands[i][2], bands[i + 1][2]), L(bands[i][3], bands[i + 1][3])];
  };
  const surf = (y: number, th: number): THREE.Vector3 => {
    const [wk, dk, k] = bandAt(y);
    const halfW = R * wk;
    const s = Math.sin(th), c = Math.cos(th);
    const kk = c >= 0 ? k : Math.min(1, k + 0.16);
    return new THREE.Vector3(
      -Math.sign(s) * Math.pow(Math.abs(s), kk) * halfW,
      y,
      Math.sign(c) * Math.pow(Math.abs(c), kk) * halfW * dk,
    );
  };
  const surfN = (y: number, th: number): THREE.Vector3 => {
    const a = surf(y, th + 0.05).sub(surf(y, th - 0.05));
    const b = surf(y + 0.004 * H, th).sub(surf(y - 0.004 * H, th));
    const n = new THREE.Vector3().crossVectors(b, a);
    const radial = new THREE.Vector3(-Math.sin(th), 0, Math.cos(th));
    if (n.lengthSq() < 1e-12) return radial;
    n.normalize();
    if (n.dot(radial) < 0) n.negate();
    return n;
  };
  // The outer (left-over-right) lapel: throat → across the chest → hip. A
  // LOFTED BAND, not a ribbon strip: the path swings a long way round the
  // body, and a zero-thickness strip whose `side` vector is rebuilt from a
  // swinging surface normal shatters into single-sided shards halfway down.
  // The loft's parallel-transported frame runs the band's wide axis across
  // the chest and its thin axis into it, which is what a lapel does.
  const lapel = (sgn: number, wide: number): THREE.BufferGeometry => {
    const path: [number, number][] = [
      [m.neckY + 0.004 * H, sgn * 0.30],
      [m.chestY + 0.026 * H, sgn * 0.60],
      [m.chestY - 0.024 * H, sgn * 0.94],
      [m.waistY + 0.040 * H, sgn * 1.26],
      [m.waistY - 0.014 * H, sgn * 1.54],
    ];
    const spine = path.map(([y, th]) => {
      const p = surf(y, th);
      return p.addScaledVector(surfN(y, th), 0.004 * H);
    });
    return loftTube(
      spine,
      [wide * 0.62, wide, wide * 0.96, wide * 0.86, wide * 0.42],
      8,
      { section: [1, 0.26], smooth: 1 },
    );
  };
  // ivory facing on top, the army's own accent showing beneath it
  asm.rigid('ivory', xf(lapel(1, 0.030 * H), { p: [rig.origin.x, rig.origin.y, rig.origin.z] }), rig.bones.spine2);
  asm.rigid('ivory', xf(lapel(-1, 0.023 * H), { p: [rig.origin.x, rig.origin.y, rig.origin.z] }), rig.bones.spine2);
  // collar roll closing the V at the throat
  const collar = collarStack({
    R: R * 0.62,
    hem: m.shoulderY - 0.012 * H,
    neck: m.neckY + 0.012 * H,
    kF: kF + 0.08,
    seg: square ? 14 : 16,
    squashZ: 0.94,
  });
  xf(collar, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid('ivory', collar, rig.bones.neck, { shade: 'smooth' });

  // ---- 大带 waist sash ----------------------------------------------------
  const sashFam: MaterialFamily = square ? 'leather' : army.clothAlt;
  const sy = m.waistY + 0.004 * H;
  const wrap = collarStack({
    R: R * 0.99,
    hem: sy - 0.030 * H,
    neck: sy + 0.006 * H,
    kF: kF + 0.06,
    seg: square ? 14 : 16,
    squashZ: 0.80,
  });
  xf(wrap, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.rigid(sashFam, wrap, rig.bones.spine1, { shade: 'smooth' });
  if (square) {
    // Han: the 大带 is dark leather closed by a gold 带钩 belt hook — the
    // one accessory a Han official is never without. Ivory is already
    // carrying the collar, the lapels and the cuffs; a fourth pale band
    // across the waist turned the whole front of the robe into trim.
    const hook = slab(0.070 * H, 0.030 * H, 0.014 * H, 0.006 * H);
    xf(hook, { p: [rig.origin.x, rig.origin.y + sy - 0.008 * H, rig.origin.z + R * 0.80] });
    asm.rigid('gold', hook, rig.bones.spine1);
    // 组绶 — the rank pendant hanging from the hook on a short cord
    const cord = loftTube(
      [
        new THREE.Vector3(rig.origin.x, rig.origin.y + sy - 0.020 * H, rig.origin.z + R * 0.80),
        new THREE.Vector3(rig.origin.x, rig.origin.y + sy - 0.070 * H, rig.origin.z + R * 0.80),
        new THREE.Vector3(rig.origin.x, rig.origin.y + sy - 0.105 * H, rig.origin.z + R * 0.78),
      ],
      [0.006 * H, 0.007 * H, 0.005 * H],
      6,
      { smooth: 1 },
    );
    asm.rigid('gold', cord, rig.bones.spine1);
    const jade = facetedLathe(
      [[0, 0], [0.030 * H, 0.006 * H], [0.030 * H, 0.020 * H], [0, 0.026 * H]],
      8,
    );
    xf(jade, { r: [Math.PI / 2, 0, 0] });
    xf(jade, { p: [rig.origin.x, rig.origin.y + sy - 0.122 * H, rig.origin.z + R * 0.78] });
    asm.rigid('jade', jade, rig.bones.spine1);
  } else {
    // Chu: the sash knots at the front and falls as two 楚 green streamers
    const knot = slab(0.052 * H, 0.032 * H, 0.016 * H, 0.009 * H);
    xf(knot, { r: [0, 0, 0.3] });
    xf(knot, { p: [rig.origin.x + 0.014 * H, rig.origin.y + sy - 0.004 * H, rig.origin.z + R * 0.78] });
    asm.rigid(sashFam, knot, rig.bones.spine1, { shade: 'hard' });
    for (const s of [1, -1]) {
      const top = new THREE.Vector3(
        rig.origin.x + s * R * 0.30,
        rig.origin.y + sy - 0.012 * H,
        rig.origin.z + R * 0.70,
      );
      const tail = top.clone().add(new THREE.Vector3(s * 0.030 * H, -(m.waistY - 0.05 * H), 0.006 * H));
      const streamer = loftTube(
        [top, top.clone().lerp(tail, 0.36), top.clone().lerp(tail, 0.74), tail],
        [0.019 * H, 0.021 * H, 0.017 * H, 0.008 * H],
        8,
        { section: [1, 0.30] },
      );
      asm.organic(sashFam, streamer, rig.bones as unknown as Record<string, THREE.Bone>, {
        spine1: R * 0.6,
        pelvis: R * 0.8,
      });
    }
  }
}

export interface CloakOpts {
  /** hem flare multiplier */
  flare?: number;
}

/**
 * The general's cloak 大氅.
 *
 * The legacy version was a partial lathe: a constant-thickness arc of wall
 * hanging behind the figure, with two raw open edges that read as cut paper
 * from any three-quarter camera. The rebuild is a section stack like the
 * robe — so it has a shoulder fall, a waist and a hem sweep — but OPEN AT
 * THE FRONT, built as a closed shell whose front gap is closed by a return
 * wall running back up the inside. That inner wall is what sells a cloak:
 * it is the lining you glimpse past the shoulder, and it means the garment
 * has thickness at every edge instead of being a surface.
 */
export function addCloak(asm: UnitAssembler, rig: HumanoidRig, army: Army, o: CloakOpts = {}): void {
  const { p, m } = rig;
  const H = p.height;
  const R = p.shoulderWidth * 0.62;
  const square = army.line === 'square';
  const topY = m.shoulderY + 0.018 * H;
  const hemY = 0.028 * H;
  // The cloak hangs from BEHIND the arms: the arc is centred on −Z and its
  // front edges stop just inboard of the shoulder joints, which is where a
  // shoulder-fastened 氅 actually breaks. Wider than this and the sleeves
  // spear straight through the cloth at every camera.
  const arc = Math.PI * (square ? 0.92 : 1.0);
  const seg = square ? 8 : 10;
  const thick = 0.020 * H;
  // [y, radius] hem → collar; the swell below the waist is the drape
  const prof: [number, number][] = [
    [hemY, R * 1.40],
    [hemY + 0.055 * H, R * 1.34],
    [m.hipY - 0.030 * H, R * 1.16],
    [m.waistY, R * 1.02],
    [m.chestY, R * 0.94],
    [topY, R * 0.84],
    [topY + 0.022 * H, R * 0.74],
  ];
  /**
   * One horizontal section of the garment: OUT along the back at `rad`,
   * BACK along the lining at `rad − thick`, so the section is a closed
   * curved band and the shell has real thickness at both front edges.
   * Outer runs with DECREASING phi — that is the traversal direction whose
   * signed area is positive, i.e. the one `stitchRings` turns outward when
   * the stack climbs in +Y (the same convention `sectionRing` follows).
   */
  const bandRing = (y: number, rad: number, close: number): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    const rOut = close ? rad - thick * 0.5 : rad;
    const rIn = close ? rad - thick * 0.5 : rad - thick;
    for (let i = 0; i < seg; i++) {
      const phi = Math.PI + arc / 2 - (i / (seg - 1)) * arc;
      out.push(new THREE.Vector3(Math.sin(phi) * rOut * 0.94, y, Math.cos(phi) * rOut));
    }
    for (let i = 0; i < seg; i++) {
      const phi = Math.PI - arc / 2 + (i / (seg - 1)) * arc;
      out.push(new THREE.Vector3(Math.sin(phi) * rIn * 0.94, y, Math.cos(phi) * rIn));
    }
    return out;
  };
  // zero-width closing sections seal the hem and the collar edge: a fan cap
  // would sweep a solid disc straight across the cloak's front opening
  const rings: THREE.Vector3[][] = [
    bandRing(prof[0][0] - 0.008 * H, prof[0][1] - 0.004 * H, 1),
    ...prof.map(([y, rad]) => bandRing(y, rad, 0)),
    bandRing(prof[prof.length - 1][0] + 0.006 * H, prof[prof.length - 1][1] - 0.004 * H, 1),
  ];
  const cloak = stitchRings(rings, { capStart: false, capEnd: false });
  xf(cloak, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.clothAlt, cloak, rig.bones as unknown as Record<string, THREE.Bone>, {
    spine2: R * 0.8,
    spine1: R * 0.8,
    pelvis: R * 0.9,
  });
  // shoulder clasps + the cord between them
  for (const s of [1, -1]) {
    const clasp = facetedLathe(
      [[0, 0], [0.030 * H, 0.010 * H], [0.026 * H, 0.026 * H], [0, 0.034 * H]],
      square ? 4 : 8,
      square ? Math.PI / 4 : 0,
    );
    xf(clasp, { r: [Math.PI / 2, 0, 0] });
    xf(clasp, { p: [rig.origin.x + s * R * 0.62, rig.origin.y + topY - 0.012 * H, rig.origin.z - R * 0.42] });
    asm.rigid('gold', clasp, rig.bones.spine2);
  }
  const cord = loftTube(
    [
      new THREE.Vector3(rig.origin.x + R * 0.58, rig.origin.y + topY - 0.016 * H, rig.origin.z - R * 0.40),
      new THREE.Vector3(rig.origin.x, rig.origin.y + m.neckY - 0.030 * H, rig.origin.z - R * 0.30),
      new THREE.Vector3(rig.origin.x - R * 0.58, rig.origin.y + topY - 0.016 * H, rig.origin.z - R * 0.40),
    ],
    [0.006 * H, 0.008 * H, 0.006 * H],
    6,
    { smooth: 1 },
  );
  asm.rigid('gold', cord, rig.bones.spine2);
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
