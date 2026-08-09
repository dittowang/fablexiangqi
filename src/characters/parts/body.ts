/**
 * Humanoid body — sculpted head, torso and CONTINUOUS limbs.
 *
 * 汉代陶俑 construction. Flesh and cloth are modelled surfaces built from
 * stacked section rings and lofted tubes, so a limb flows through elbow and
 * knee as one skin with a muscle profile instead of two cones butted at a
 * joint. The head is a stack of super-elliptic sections whose exponent
 * flattens the face front into planes — brow ridge, cheekbone, jaw — while
 * the skull stays round; the nose is displaced INTO that surface so it has
 * a bridge rather than being a wedge stuck to a facet.
 *
 * Faces are 墨线勾面: brows, lids and lips are thin ink ribbons laid on the
 * modelled surface (family `ink` — no outline hull, hidden in silhouette
 * mode), never texture, never cartoon features. Terracotta restraint: the
 * expression is calm and inward.
 *
 * Shading is NOT decided here — the assembler's per-family policy gives
 * skin/cloth/leather welded smooth normals and keeps plates hard. Only
 * genuine shells (the boot) override it.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { HumanoidRig } from '../rig';
import {
  authored,
  foldedTube,
  loftTube,
  mirrorX,
  ribbon,
  sectionRing,
  stitchRings,
  xf,
  type RibbonPt,
} from './common';

// ---------------------------------------------------------------------------
// head — super-elliptic section stack with a modelled nose
// ---------------------------------------------------------------------------

/** One horizontal section of the skull. All values are fractions of headLen. */
interface HeadBand {
  y: number;
  /** half-width (±X) */
  w: number;
  /** depth in front of the head axis */
  front: number;
  /** depth behind it */
  back: number;
  /** front corner exponent: <1 flattens the face into planes */
  k: number;
}

/**
 * chin → crown. The pinch at the jaw, the widest point at the cheekbone
 * and the shelf at the brow are what make the head read as carved.
 */
const HEAD_BANDS: HeadBand[] = [
  { y: -0.155, w: 0.082, front: 0.170, back: 0.115, k: 0.86 }, // chin block
  { y: -0.075, w: 0.190, front: 0.278, back: 0.220, k: 0.80 },
  { y: 0.075, w: 0.278, front: 0.312, back: 0.302, k: 0.74 }, // jaw corner
  { y: 0.190, w: 0.318, front: 0.328, back: 0.342, k: 0.72 }, // mouth
  { y: 0.290, w: 0.352, front: 0.336, back: 0.366, k: 0.68 }, // nose base
  { y: 0.375, w: 0.382, front: 0.342, back: 0.386, k: 0.64 }, // cheekbone
  { y: 0.440, w: 0.382, front: 0.328, back: 0.394, k: 0.64 },
  { y: 0.492, w: 0.376, front: 0.316, back: 0.400, k: 0.64 }, // eye socket
  { y: 0.548, w: 0.372, front: 0.330, back: 0.402, k: 0.66 },
  { y: 0.600, w: 0.368, front: 0.358, back: 0.402, k: 0.70 }, // brow shelf
  { y: 0.690, w: 0.356, front: 0.320, back: 0.394, k: 0.80 },
  { y: 0.845, w: 0.310, front: 0.290, back: 0.352, k: 0.92 },
  { y: 0.948, w: 0.210, front: 0.196, back: 0.234, k: 0.98 },
  { y: 1.010, w: 0.055, front: 0.052, back: 0.062, k: 1.00 },
];

const NOSE = { base: 0.270, top: 0.612, depth: 0.140, halfAngle: 0.40 };

/**
 * Extra depth (+Z, fraction of headLen) from the modelled nose. The lateral
 * falloff is a TENT, not a cosine: a crease at the ridge survives the smooth
 * normal averaging, where a rounded bump just washes into the cheek.
 */
function noseBulge(theta: number, y: number): number {
  if (y < NOSE.base - 0.05 || y > NOSE.top) return 0;
  const u = THREE.MathUtils.clamp((y - NOSE.base) / (NOSE.top - NOSE.base), -1, 1);
  // below the base the wings fall away fast; above it the ridge thins as it
  // climbs to the bridge between the brows
  const vert = u < 0
    ? Math.max(0, 1 + u / 0.16) * 0.5
    : 1 - 0.62 * Math.pow(u, 1.3);
  const half = NOSE.halfAngle * (1 - 0.40 * Math.max(0, u));
  const a = Math.min(1, Math.abs(theta) / half);
  return NOSE.depth * vert * (1 - a);
}

function lerpBand(y: number): HeadBand {
  const b = HEAD_BANDS;
  if (y <= b[0].y) return b[0];
  if (y >= b[b.length - 1].y) return b[b.length - 1];
  let i = 0;
  while (i < b.length - 2 && b[i + 1].y < y) i++;
  const t = (y - b[i].y) / (b[i + 1].y - b[i].y);
  const L = (a: number, c: number): number => a + (c - a) * t;
  return {
    y,
    w: L(b[i].w, b[i + 1].w),
    front: L(b[i].front, b[i + 1].front),
    back: L(b[i].back, b[i + 1].back),
    k: L(b[i].k, b[i + 1].k),
  };
}

/**
 * Head surface point for (theta, y) in head-local fractions of headLen.
 * theta = 0 at the face front (+Z), increasing toward the figure's RIGHT.
 */
function headPoint(theta: number, y: number, hl: number): THREE.Vector3 {
  const b = lerpBand(y);
  const s = Math.sin(theta), c = Math.cos(theta);
  const d = (c >= 0 ? b.front : b.back) + (c >= 0 ? noseBulge(theta, y) : 0);
  const x = -Math.sign(s) * Math.pow(Math.abs(s), b.k) * b.w;
  const z = Math.sign(c) * Math.pow(Math.abs(c), b.k) * d;
  return new THREE.Vector3(x * hl, y * hl, z * hl);
}

function headNormal(theta: number, y: number, hl: number): THREE.Vector3 {
  const du = headPoint(theta + 0.03, y, hl).sub(headPoint(theta - 0.03, y, hl));
  const dv = headPoint(theta, y + 0.012, hl).sub(headPoint(theta, y - 0.012, hl));
  const n = new THREE.Vector3().crossVectors(dv, du);
  if (n.lengthSq() < 1e-12) return new THREE.Vector3(0, 0, 1);
  n.normalize();
  if (n.z < 0) n.negate(); // every stroke sits on the face, never the skull
  return n;
}

export interface ShellOpts {
  /** hairline height at the face front, fraction of headLen */
  front: number;
  /** hairline height at the temples */
  side: number;
  /** hairline height at the nape */
  back: number;
  /** upper limit (default 1.04) */
  top?: number;
  /** offset off the skin along its normal (default 0.014) */
  grow?: number;
  segments?: number;
  rows?: number;
}

/**
 * A shell hugging the skull above a hairline that varies front→side→back:
 * hair masses, cloth wraps and (later) helmet bowls. Built from the SAME
 * section stack as the head, so nothing can cut across the face — the bug
 * a plain lathe cap always has, because the face front is much shallower
 * than the skull is wide.
 */
export function headShell(hl: number, o: ShellOpts): THREE.BufferGeometry {
  const n = o.segments ?? 24;
  const rows = o.rows ?? 8;
  const top = o.top ?? 1.04;
  const grow = o.grow ?? 0.014;
  const lowest = Math.min(o.front, o.side, o.back);
  const hairline = (theta: number): number => {
    const a = Math.abs(theta);
    const t = a <= Math.PI / 2 ? a / (Math.PI / 2) : (a - Math.PI / 2) / (Math.PI / 2);
    const s = t * t * (3 - 2 * t);
    return a <= Math.PI / 2 ? o.front + (o.side - o.front) * s : o.side + (o.back - o.side) * s;
  };
  const rings: THREE.Vector3[][] = [];
  for (let r = 0; r < rows; r++) {
    const yr = lowest + (top - lowest) * (r / (rows - 1));
    const ring: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      let th = (i / n) * Math.PI * 2;
      if (th > Math.PI) th -= Math.PI * 2;
      const y = Math.max(yr, hairline(th));
      const p = headPoint(th, y, hl);
      ring.push(p.addScaledVector(headNormalAny(th, y, hl), grow * hl));
    }
    rings.push(ring);
  }
  return stitchRings(rings, { capEnd: true });
}

/** Outward normal without the face-front sign fix (valid all the way round). */
function headNormalAny(theta: number, y: number, hl: number): THREE.Vector3 {
  const du = headPoint(theta + 0.03, y, hl).sub(headPoint(theta - 0.03, y, hl));
  const dv = headPoint(theta, y + 0.012, hl).sub(headPoint(theta, y - 0.012, hl));
  const n = new THREE.Vector3().crossVectors(dv, du);
  if (n.lengthSq() < 1e-12) return new THREE.Vector3(0, 1, 0);
  n.normalize();
  const radial = new THREE.Vector3(-Math.sin(theta), 0, Math.cos(theta));
  if (n.dot(radial) < 0) n.negate();
  return n;
}

/** Surface point on the head, in head-bone-local space. Fractions of headLen. */
export function headSurface(theta: number, y: number, hl: number): THREE.Vector3 {
  return headPoint(theta, y, hl);
}

/** [theta, y, halfWidth] samples, all in headLen fractions (theta radians). */
type Stroke = [number, number, number][];

function inkStroke(s: Stroke, hl: number): THREE.BufferGeometry {
  const pts: RibbonPt[] = [];
  for (let i = 0; i < s.length; i++) {
    const [th, y, w] = s[i];
    const p = headPoint(th, y, hl);
    const n = headNormal(th, y, hl);
    const prev = s[Math.max(0, i - 1)], next = s[Math.min(s.length - 1, i + 1)];
    const dir = headPoint(next[0], next[1], hl).sub(headPoint(prev[0], prev[1], hl));
    if (dir.lengthSq() < 1e-12) dir.set(0, 1, 0);
    // side = dir × n (NOT n × dir): with the ribbon winding in common.ts this
    // is what puts the stroke's front face along +n. The other order renders
    // the whole face line work backwards and it vanishes to back-face culling.
    const side = new THREE.Vector3().crossVectors(dir.normalize(), n).normalize();
    pts.push({ p, n, side, w: w * hl });
  }
  return ribbon(pts, 0.012 * hl);
}

/** Mirror a stroke across the face centre line (theta → −theta). */
function mirrorStroke(s: Stroke): Stroke {
  return s.map(([th, y, w]) => [-th, y, w] as [number, number, number]);
}

export interface HeadOpts {
  /** army design language — drives the facial-hair register only */
  army?: Army;
  /** radial resolution of the skull (default 24) */
  segments?: number;
}

/** Sculpted head + ink line work + neck column. Face front = +Z. */
export function addHead(asm: UnitAssembler, rig: HumanoidRig, opts: HeadOpts = {}): void {
  const { m, bones } = rig;
  const hl = m.headLen;
  const headPos = rig.pos('head');
  const n = opts.segments ?? 24;
  const place = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
    xf(g, { p: [headPos.x, headPos.y, headPos.z] });

  // skull: stacked super-elliptic sections, nose displaced into the surface
  const rings: THREE.Vector3[][] = [];
  for (const band of HEAD_BANDS) {
    const ring = sectionRing(band.y * hl, {
      halfW: band.w * hl,
      front: band.front * hl,
      back: band.back * hl,
      kFront: band.k,
      kBack: band.k,
    }, n);
    for (let i = 0; i < ring.length; i++) {
      const th = (i / n) * Math.PI * 2;
      const wrapped = th > Math.PI ? th - Math.PI * 2 : th;
      if (Math.cos(th) > 0) ring[i].z += noseBulge(wrapped, band.y) * hl;
    }
    rings.push(ring);
  }
  const skull = stitchRings(rings, { capStart: true, capEnd: true });
  asm.rigid('skin', place(skull), bones.head);

  // ---- 墨线勾面 -----------------------------------------------------------
  // Brow: rises as it travels outward, heaviest a third of the way along.
  const brow: Stroke = [
    [0.13, 0.582, 0.000],
    [0.24, 0.596, 0.020],
    [0.38, 0.606, 0.016],
    [0.52, 0.612, 0.009],
    [0.63, 0.608, 0.000],
  ];
  // Upper lid — the heavy line; lower lid a hair, together an almond.
  const lidUpper: Stroke = [
    [0.12, 0.488, 0.000],
    [0.22, 0.502, 0.015],
    [0.34, 0.505, 0.014],
    [0.46, 0.496, 0.006],
    [0.53, 0.490, 0.000],
  ];
  const lidLower: Stroke = [
    [0.14, 0.480, 0.000],
    [0.28, 0.473, 0.008],
    [0.42, 0.477, 0.006],
    [0.53, 0.488, 0.000],
  ];
  const strokes: Stroke[] = [];
  for (const s of [brow, lidUpper, lidLower]) {
    strokes.push(s, mirrorStroke(s));
  }
  // Lips: one firm line with a slight downturn at the corners.
  strokes.push([
    [-0.30, 0.232, 0.000],
    [-0.18, 0.240, 0.010],
    [0.00, 0.244, 0.013],
    [0.18, 0.240, 0.010],
    [0.30, 0.232, 0.000],
  ]);
  // Han rank-and-file wear the squared 陶俑 moustache; Chu reads younger and
  // clean-shaven — a cheap, period-true register difference on the face.
  if (opts.army?.facialHair === 'moustache') {
    const tache: Stroke = [
      [0.045, 0.312, 0.000],
      [0.100, 0.308, 0.015],
      [0.190, 0.300, 0.013],
      [0.262, 0.286, 0.000],
    ];
    strokes.push(tache, mirrorStroke(tache));
  }
  for (const s of strokes) asm.rigid('ink', place(inkStroke(s, hl)), bones.head);

  // neck column — lofted, thick enough to carry chin and collar
  const neckTop = headPos.clone().add(new THREE.Vector3(0, -0.02 * hl, 0.01 * hl));
  const neckBase = rig.pos('neck').add(new THREE.Vector3(0, -0.045 * rig.p.height, 0));
  const neck = loftTube(
    [neckBase, neckBase.clone().lerp(neckTop, 0.5), neckTop],
    [0.30 * hl, 0.235 * hl, 0.225 * hl],
    12,
    { section: [1, 0.94], smooth: 1 },
  );
  asm.rigid('skin', neck, bones.neck);
}

// ---------------------------------------------------------------------------
// torso
// ---------------------------------------------------------------------------

/**
 * Torso underlayer — chest → waist → hip as a real curve, not a drum.
 * Han carries a square section and a level shoulder shelf; Chu a rounder
 * section and sloped shoulders. Organic across pelvis/spine1/spine2.
 */
export function addTorso(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { broad?: number } = {},
): void {
  const { p, m, bones } = rig;
  const broad = opts.broad ?? 1;
  const sw = p.shoulderWidth;
  const R = (k: number): number => sw * 0.5 * k * broad;
  const kF = army.planeK;
  // [y, widthK, depthK, cornerK]
  const bands: [number, number, number, number][] = [
    [m.hipY - 0.075 * p.height, 0.66, 0.70, kF + 0.14],
    [m.hipY - 0.02 * p.height, 0.84, 0.72, kF + 0.10],
    [m.waistY, 0.755, 0.72, kF + 0.06],
    [m.waistY + (m.chestY - m.waistY) * 0.55, 0.885, 0.73, kF],
    [m.chestY, 0.955, 0.74, kF],
    [m.shoulderY - 0.012 * p.height, 0.995, 0.70, kF + 0.04],
    [m.shoulderY + 0.014 * p.height, 0.90, 0.66, kF + 0.10],
    [m.neckY + 0.016 * p.height, 0.46, 0.80, 0.95],
    [m.neckY + 0.030 * p.height, 0.13, 0.90, 1.0],
  ];
  const slope = army.shoulderSlope * p.height;
  const rings = bands.map(([y, wk, dk, k], i) => {
    const halfW = R(wk);
    const ring = sectionRing(y, {
      halfW,
      front: halfW * dk,
      back: halfW * dk * 0.94,
      kFront: k,
      kBack: Math.min(1, k + 0.16),
    }, 16);
    // sloped shoulders (Chu): the shelf falls away toward the arm
    if (slope > 0 && i >= 5 && i <= 6) {
      for (const v of ring) v.y -= slope * Math.pow(Math.abs(v.x) / halfW, 1.4);
    }
    return ring;
  });
  const torso = stitchRings(rings, { capStart: true, capEnd: true });
  xf(torso, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.cloth, torso, bones as unknown as Record<string, THREE.Bone>, {
    pelvis: R(0.5),
    spine1: R(0.5),
    spine2: R(0.55),
  });
}

// ---------------------------------------------------------------------------
// arms + hands
// ---------------------------------------------------------------------------

/**
 * Mesh density tier for the lofted limb surfaces.
 *
 * THE ROLLOUT RULE: a unit that stands on the board ONCE (將/帥, 車, 炮,
 * 馬, 象, 仕) is `hero`; 兵/卒 are `crowd`, because five of them per side
 * pay the cost ten times over and they are never the unit the player zooms
 * on in the codex first. `crowd` drops each limb loft by two sides and
 * trims the Chu forearm cording from three cords to two — differences that
 * are invisible past a hand's breadth and worth ~800 triangles a figure.
 *
 * `hero` is the default so every unit not yet rebuilt stays byte-identical.
 */
export type BodyLod = 'hero' | 'crowd';

interface LodRes {
  sleeve: number;
  leg: number;
  greave: number;
  wraps: number;
  wrapSides: number;
}

const LOD: Record<BodyLod, LodRes> = {
  hero: { sleeve: 14, leg: 12, greave: 10, wraps: 3, wrapSides: 10 },
  crowd: { sleeve: 12, leg: 10, greave: 8, wraps: 2, wrapSides: 8 },
};

export interface ArmOpts {
  sleeveR?: number;
  bracer?: boolean;
  wideSleeve?: boolean;
  lod?: BodyLod;
}

/**
 * Arms: ONE lofted sleeve per side running shoulder → wrist, organically
 * bound across upperArm/forearm/hand so the surface flows through the
 * elbow. Radii carry the muscle profile: deltoid swell, elbow pinch,
 * forearm belly, narrow wrist.
 */
export function addArms(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: ArmOpts = {},
): void {
  const { p, bones } = rig;
  const rr = (opts.sleeveR ?? 0.052) * p.height;
  const res = LOD[opts.lod ?? 'hero'];
  for (const s of ['L', 'R'] as const) {
    const sh = rig.pos(`upperArm${s}`);
    const el = rig.pos(`forearm${s}`);
    const wr = rig.pos(`hand${s}`);
    const upDir = el.clone().sub(sh).normalize();
    const foreDir = wr.clone().sub(el).normalize();
    const boneRec = {
      [`upperArm${s}`]: bones[`upperArm${s}`],
      [`forearm${s}`]: bones[`forearm${s}`],
      [`hand${s}`]: bones[`hand${s}`],
    } as Record<string, THREE.Bone>;
    const radii = {
      [`upperArm${s}`]: rr * 1.5,
      [`forearm${s}`]: rr * 1.2,
      [`hand${s}`]: rr * 0.8,
    };

    if (opts.wideSleeve) {
      // Hanging wide sleeve 广袖 (civil officials): snug over the deltoid,
      // then a continuous flare that opens past the wrist and FOLDS BACK
      // INSIDE at the mouth. The fold is the whole point — a capped loft is
      // a cloth bag with the hand growing out of the end of it, while a real
      // cuff opening reads as a garment the arm comes out of, and it is the
      // one silhouette cue that separates 仕 from every armoured figure at
      // the gameplay camera.
      const sleeve = foldedTube(
        [
          sh.clone().addScaledVector(upDir, -rr * 0.28),
          sh.clone().lerp(el, 0.28),
          sh.clone().lerp(el, 0.72),
          el.clone(),
          el.clone().lerp(wr, 0.55),
          wr.clone().addScaledVector(foreDir, 0.030 * p.height),
          wr.clone().addScaledVector(foreDir, 0.070 * p.height),
        ],
        [rr * 0.96, rr * 1.06, rr * 0.94, rr * 0.96, rr * 1.14, rr * 1.32, rr * 1.38],
        res.sleeve,
        { section: [1, 0.92], fold: 3, lip: 0.86, inner: 0.58 },
      );
      asm.organic(army.cloth, sleeve, boneRec, radii);
      // cuff band 袖缘 — the contrasting facing every 深衣 carries at the
      // mouth. Itself a folded band (constant-scale return wall), because an
      // open ring is a hole and a capped one would seal the sleeve shut.
      const cuff = foldedTube(
        [
          wr.clone().addScaledVector(foreDir, 0.010 * p.height),
          wr.clone().addScaledVector(foreDir, 0.032 * p.height),
          wr.clone().addScaledVector(foreDir, 0.054 * p.height),
          wr.clone().addScaledVector(foreDir, 0.072 * p.height),
        ],
        [rr * 1.10, rr * 1.25, rr * 1.38, rr * 1.44],
        res.sleeve,
        { section: [1, 0.92], smooth: 0, fold: 3, lip: 0.93, inner: 0.93 },
      );
      asm.organic('ivory', cuff, boneRec, radii, { shade: 'smooth' });
    } else {
      const sleeveEnd = el.clone().lerp(wr, army.longSleeve ? 0.82 : 0.5);
      const arm = loftTube(
        [
          sh.clone().addScaledVector(upDir, -rr * 0.3),
          sh.clone().lerp(el, 0.2),
          sh.clone().lerp(el, 0.62),
          el.clone(),
          el.clone().lerp(wr, 0.34),
          el.clone().lerp(wr, 0.74),
          wr.clone(),
        ],
        [
          rr * 0.98, rr * 1.10, rr * 0.90, rr * 0.83,
          rr * 0.88, rr * 0.72, rr * 0.56,
        ],
        res.sleeve,
        { section: [1, 0.93] },
      );
      asm.organic(army.cloth, arm, boneRec, radii);
      // sleeve mouth — the cloth ends part-way down the forearm as a lip
      const lip = loftTube(
        [
          sleeveEnd.clone().addScaledVector(foreDir, -0.018 * p.height),
          sleeveEnd.clone(),
          sleeveEnd.clone().addScaledVector(foreDir, 0.008 * p.height),
        ],
        [rr * 0.9, rr * 0.98, rr * 0.86],
        res.sleeve,
        { section: [1, 0.93], smooth: 1 },
      );
      asm.organic(army.cloth, lip, boneRec, radii);

      if (opts.bracer !== false) {
        // forearm wrap: Han a fitted plate cuff, Chu a corded wrap that
        // steps down the arm — same part, different design language
        // the wrap must stay clear of the sleeve underneath at EVERY station,
        // or the two smooth surfaces graze and shed slivers along the seam
        if (army.id === 'han') {
          const a = el.clone().lerp(wr, 0.50);
          const cuff = loftTube(
            [a.clone().lerp(el, 0.22), a, a.clone().lerp(wr, 0.55),
              wr.clone().addScaledVector(foreDir, -0.004 * p.height)],
            [rr * 0.62, rr * 0.99, rr * 0.86, rr * 0.70],
            12,
            { section: [1, 0.9], smooth: 1 },
          );
          asm.rigid('leather', cuff, bones[`forearm${s}`]);
        } else {
          const nWraps = res.wraps;
          for (let i = 0; i < nWraps; i++) {
            const t0 = 0.50 + i * (0.45 / nWraps);
            const c0 = el.clone().lerp(wr, t0);
            const c1 = el.clone().lerp(wr, t0 + 0.10);
            const wrap = loftTube(
              [c0.clone().lerp(el, 0.10), c0, c0.clone().lerp(c1, 0.5), c1,
                c1.clone().lerp(wr, 0.10)],
              [rr * 0.62, rr * 1.00 - i * rr * 0.06, rr * 1.02 - i * rr * 0.06,
                rr * 0.98 - i * rr * 0.06, rr * 0.60],
              res.wrapSides,
              { section: [1, 0.9], smooth: 1 },
            );
            asm.rigid('leather', wrap, bones[`forearm${s}`]);
          }
        }
      }
    }
    addHand(asm, rig, s, rr);
  }
}

/** Stylised hand: palm block, finger mass, opposed thumb. */
export function addHand(asm: UnitAssembler, rig: HumanoidRig, s: 'L' | 'R', rr: number): void {
  const { bones } = rig;
  const wr = rig.pos(`hand${s}`);
  const hlen = rig.m.handLen;
  const down = new THREE.Vector3(0, -1, 0.13).normalize();
  const sgn = s === 'L' ? 1 : -1;
  const bone = bones[`hand${s}`];

  // palm and finger mass are ONE loft so the hand is a single closed form,
  // narrowing at the knuckles and curling slightly toward the palm (+Z)
  const palmTop = wr.clone().addScaledVector(down, hlen * 0.02);
  const knuck = wr.clone().addScaledVector(down, hlen * 0.52);
  const fEnd = wr.clone()
    .addScaledVector(down, hlen * 1.00)
    .add(new THREE.Vector3(0, 0, hlen * 0.14));
  const hand = loftTube(
    [palmTop, palmTop.clone().lerp(knuck, 0.55), knuck, knuck.clone().lerp(fEnd, 0.5), fEnd],
    [rr * 0.48, rr * 0.56, rr * 0.54, rr * 0.44, rr * 0.26],
    8,
    { section: [0.62, 1.12], smooth: 1 },
  );
  asm.rigid('skin', hand, bone);

  // thumb: a short block laid across the front of the palm, tucked inboard
  const tA = palmTop.clone()
    .addScaledVector(down, hlen * 0.22)
    .add(new THREE.Vector3(sgn * rr * 0.20, 0, rr * 0.20));
  const tB = tA.clone().add(new THREE.Vector3(-sgn * rr * 0.06, -hlen * 0.30, rr * 0.16));
  const thumb = loftTube(
    [tA, tA.clone().lerp(tB, 0.5), tB],
    [rr * 0.22, rr * 0.21, rr * 0.12],
    6,
    { smooth: 1 },
  );
  asm.rigid('skin', thumb, bone);
}

// ---------------------------------------------------------------------------
// legs
// ---------------------------------------------------------------------------

/**
 * Legs: ONE lofted trouser per side hip → ankle, organically bound across
 * thigh/shin/foot so the knee is a bend in a surface. Calf belly sits
 * above the ankle taper; a leather greave laps over the shin.
 */
export function addLegs(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { thighR?: number; skipThighs?: boolean; lod?: BodyLod } = {},
): void {
  const { p, bones } = rig;
  const tr = (opts.thighR ?? 0.062) * p.height;
  const res = LOD[opts.lod ?? 'hero'];
  for (const s of ['L', 'R'] as const) {
    const hip = rig.pos(`thigh${s}`);
    const knee = rig.pos(`shin${s}`);
    const ankle = rig.pos(`foot${s}`);
    const boneRec = {
      [`thigh${s}`]: bones[`thigh${s}`],
      [`shin${s}`]: bones[`shin${s}`],
      [`foot${s}`]: bones[`foot${s}`],
    } as Record<string, THREE.Bone>;
    const radii = {
      [`thigh${s}`]: tr * 1.5,
      [`shin${s}`]: tr * 1.2,
      [`foot${s}`]: tr * 0.9,
    };
    // the trouser stops INSIDE the boot shaft and stays narrower than it,
    // so no cloth facet can spear out through the leather
    const ankleLow = ankle.clone().add(new THREE.Vector3(0, -0.018 * p.height, 0));
    const spine = opts.skipThighs
      ? [knee.clone().add(new THREE.Vector3(0, tr * 0.5, 0)), knee.clone(),
        knee.clone().lerp(ankleLow, 0.34), knee.clone().lerp(ankleLow, 0.72), ankleLow]
      : [hip.clone().add(new THREE.Vector3(0, tr * 0.36, 0)),
        hip.clone().lerp(knee, 0.3), hip.clone().lerp(knee, 0.72), knee.clone(),
        knee.clone().lerp(ankleLow, 0.34), knee.clone().lerp(ankleLow, 0.72), ankleLow];
    // the calf stays generous: at the gameplay camera a shin is only a few
    // pixels wide and the constant-width ink hull eats a thin one whole
    const rad = opts.skipThighs
      ? [tr * 0.80, tr * 0.78, tr * 0.80, tr * 0.62, tr * 0.46]
      : [tr * 1.00, tr * 1.04, tr * 0.86, tr * 0.78, tr * 0.80, tr * 0.62, tr * 0.46];
    const leg = loftTube(spine, rad, res.leg, { section: [1, 0.96] });
    asm.organic(army.cloth, leg, boneRec, radii);

    // greave / leg wrapping — a CAPPED sleeve that stays proud of the cloth
    // over its whole length. Letting the two surfaces graze each other
    // instead produced a ragged intersection curve that read as gashes.
    const gTop = knee.clone().lerp(ankleLow, 0.20);
    const gEnd = knee.clone().lerp(ankleLow, 0.88);
    const greave = loftTube(
      [
        knee.clone().lerp(ankleLow, 0.10), gTop,
        gTop.clone().lerp(gEnd, 0.34), gTop.clone().lerp(gEnd, 0.70), gEnd,
      ],
      // first station tucks INSIDE the trouser so the wrap emerges from the
      // cloth instead of showing a flat open rim
      [tr * 0.56, tr * 0.96, tr * 0.92, tr * 0.80, tr * 0.68],
      res.greave,
      { section: [1, 0.95] },
    );
    asm.rigid('leather', greave, bones[`shin${s}`]);
    addBoot(asm, rig, s, army);
  }
}

/**
 * Boot — an authored shell, deliberately HARD-shaded: a boot is stitched
 * leather over a last, and its instep/toe creases are struck edges.
 */
export function addBoot(asm: UnitAssembler, rig: HumanoidRig, s: 'L' | 'R', army?: Army): void {
  const { p, bones } = rig;
  const ankle = rig.pos(`foot${s}`);
  const w = 0.066 * p.height;
  const len = 0.142 * p.height;
  const h = rig.m.ankleY + 0.028 * p.height;
  const toeLift = army && army.id === 'chu' ? 0.86 : 0.68; // Chu curls the toe
  const x0 = -w / 2, x1 = w / 2;
  const zb = -len * 0.32, zt = len * 0.68;
  const boot = authored(
    [
      [x0, 0, zb], [x1, 0, zb], [x1, 0, zt * 0.82], [x0, 0, zt * 0.82], // sole 0-3
      [x0, h, zb + 0.01], [x1, h, zb + 0.01], // heel top 4,5
      [x1 * 0.8, h * 0.75, zt * 0.55], [x0 * 0.8, h * 0.75, zt * 0.55], // instep 6,7
      [0, h * toeLift, zt], // upturned toe tip 8
    ],
    [
      [3, 2, 1], [3, 1, 0], // sole (down)
      [0, 1, 5], [0, 5, 4], // heel back
      [4, 5, 6], [4, 6, 7], // instep top
      [7, 6, 8], // toe top
      [2, 8, 6], [2, 6, 5], [2, 5, 1], // right side
      [3, 7, 8], [3, 8, 2], [0, 4, 7], [0, 7, 3], // left side + toe
    ],
  );
  xf(boot, { p: [ankle.x, rig.origin.y, ankle.z + 0.01 * p.height] });
  asm.rigid('leather', boot, bones[`foot${s}`], { shade: 'hard' });
}

/** Small faceted ear wedges (used when no helmet covers the head sides). */
export function addEars(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const headPos = rig.pos('head');
  const ear = authored(
    [
      [0, 0, -0.05 * hl], [0, 0.16 * hl, -0.02 * hl], [0, 0.03 * hl, 0.06 * hl], [0.06 * hl, 0.06 * hl, 0],
    ],
    [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
  );
  const l = ear.clone();
  xf(l, { p: [headPos.x + 0.33 * hl, headPos.y + 0.40 * hl, headPos.z] });
  asm.rigid('skin', l, rig.bones.head, { shade: 'hard' });
  const r = mirrorX(ear);
  xf(r, { p: [headPos.x - 0.33 * hl, headPos.y + 0.40 * hl, headPos.z] });
  asm.rigid('skin', r, rig.bones.head, { shade: 'hard' });
  ear.dispose();
}
