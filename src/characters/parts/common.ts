/**
 * Shared procedural-geometry helpers for the character parts library.
 *
 * Construction verbs: faceted lathes, beveled extrusions, swept/lofted
 * tubes, stacked section rings and hand-authored BufferGeometry — no raw
 * spheres/boxes. Everything is returned NON-INDEXED with no uv, so
 * per-family merging is attribute-consistent.
 *
 * SHADING (工笔 骨法用笔 vs 分染). Geometry carries face normals by
 * default — armor plates, weapons, helmets, timber and stone must keep
 * crisp facet breaks. Surfaces that are flesh, cloth or animal hide take
 * `applySmoothShading`, which welds positions (1e-4) and writes the
 * area-weighted average into the `normal` attribute, so the quantized
 * pigment bands sweep around the form as continuous contours instead of
 * stopping at every facet. The choice is made centrally per material
 * family by `UnitAssembler.rigid/organic` — parts code never decides it
 * except to override a genuine plate authored in a soft family.
 *
 * `computeSmoothNormals` writes the same welded normals into the separate
 * `aNormalSmooth` attribute required by the outline hull system.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// attribute discipline
// ---------------------------------------------------------------------------

/** Normalize a geometry to the merge contract: non-indexed, flat normals, no uv. */
export function prep(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = geo;
  if (g.index) g = g.toNonIndexed();
  g.deleteAttribute('uv');
  g.deleteAttribute('uv1');
  g.deleteAttribute('uv2');
  g.computeVertexNormals(); // non-indexed → hard facet normals
  return g;
}

export interface XForm {
  /** translation */
  p?: [number, number, number];
  /** euler XYZ radians */
  r?: [number, number, number];
  /** uniform or per-axis scale */
  s?: number | [number, number, number];
}

/** Bake scale→rotation→translation into the geometry. Returns the same geometry. */
export function xf(geo: THREE.BufferGeometry, t: XForm): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const sc = t.s === undefined ? [1, 1, 1] : typeof t.s === 'number' ? [t.s, t.s, t.s] : t.s;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(t.r ?? [0, 0, 0])));
  m.compose(
    new THREE.Vector3(...(t.p ?? [0, 0, 0])),
    q,
    new THREE.Vector3(sc[0], sc[1], sc[2]),
  );
  geo.applyMatrix4(m);
  return geo;
}

/** Merge many prepped geometries (they must share the attribute set). */
export function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geos.length === 1) return geos[0];
  const merged = mergeGeometries(geos, false);
  if (!merged) throw new Error('mergeGeos: attribute mismatch');
  for (const g of geos) g.dispose();
  return merged;
}

// ---------------------------------------------------------------------------
// aNormalSmooth — welded, area-weighted smooth normals for the outline hull
// ---------------------------------------------------------------------------

/**
 * Welded (1e-4 grid), area-weighted smooth normals for a non-indexed
 * geometry, as a bare Float32Array. One implementation feeds both the
 * outline hull attribute and the smooth-shading policy.
 */
export function weldedNormals(geo: THREE.BufferGeometry): Float32Array {
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const key = (i: number): string =>
    `${Math.round(pos.getX(i) / 1e-4)},${Math.round(pos.getY(i) / 1e-4)},${Math.round(pos.getZ(i) / 1e-4)}`;
  const acc = new Map<string, THREE.Vector3>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
  // non-indexed: every 3 vertices is a face; cross-product length = 2·area
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos as THREE.BufferAttribute, i);
    b.fromBufferAttribute(pos as THREE.BufferAttribute, i + 1);
    c.fromBufferAttribute(pos as THREE.BufferAttribute, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    fn.crossVectors(ab, ac); // area-weighted (unnormalized)
    for (const vi of [i, i + 1, i + 2]) {
      const k = key(vi);
      const v = acc.get(k);
      if (v) v.add(fn);
      else acc.set(k, fn.clone());
    }
  }
  const out = new Float32Array(n * 3);
  const tmp = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const v = acc.get(key(i));
    if (v && v.lengthSq() > 1e-20) tmp.copy(v).normalize();
    else tmp.set(0, 1, 0);
    out[i * 3] = tmp.x;
    out[i * 3 + 1] = tmp.y;
    out[i * 3 + 2] = tmp.z;
  }
  return out;
}

export function computeSmoothNormals(geo: THREE.BufferGeometry): void {
  geo.setAttribute('aNormalSmooth', new THREE.BufferAttribute(weldedNormals(geo), 3));
}

/**
 * 分染 shading: replace the face normals with the welded smooth normals so
 * the gongbi bands curve continuously around the form. Merge contract is
 * untouched (still non-indexed, no uv, same vertex count) — only the values
 * in `normal` change, so merging with hard-shaded parts still works.
 */
export function applySmoothShading(geo: THREE.BufferGeometry): void {
  geo.setAttribute('normal', new THREE.BufferAttribute(weldedNormals(geo), 3));
}

// ---------------------------------------------------------------------------
// primitives (all faceted / beveled — the only allowed construction verbs)
// ---------------------------------------------------------------------------

/**
 * [radius, y] pairs → lathe around Y.
 *
 * The cap is 32, not 12: a curved form (skull, calf, dome, plinth barrel)
 * needs 12–20 segments before smooth shading has enough silhouette to work
 * with, and a hexagonal prism reads as a hexagonal prism no matter how it
 * is shaded. Keep low counts only where the form is genuinely angular
 * (4-gon scholar-cap base, 6-gon weapon haft).
 */
export function facetedLathe(
  profile: [number, number][],
  segments = 8,
  phiStart = 0,
  phiLength = Math.PI * 2,
): THREE.BufferGeometry {
  const seg = Math.min(32, segments);
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  return prep(new THREE.LatheGeometry(pts, seg, phiStart, phiLength));
}

/**
 * Beveled extrusion of a Shape along +Z, centered on z=0.
 * curveSegments kept low for facets.
 */
export function bevelExtrude(
  shape: THREE.Shape | THREE.Shape[],
  depth: number,
  bevel = depth * 0.25,
  curveSegments = 4,
): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    steps: 1,
    curveSegments,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  g.translate(0, 0, -depth / 2);
  return prep(g);
}

/** Rounded/chamfered rectangle Shape helper (chamfer = hard 45° corners). */
export function chamferRect(w: number, h: number, ch: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + ch, -y);
  s.lineTo(x - ch, -y);
  s.lineTo(x, -y + ch);
  s.lineTo(x, y - ch);
  s.lineTo(x - ch, y);
  s.lineTo(-x + ch, y);
  s.lineTo(-x, y - ch);
  s.lineTo(-x, -y + ch);
  s.closePath();
  return s;
}

/** A designed beveled slab (never a raw Box): chamfered rect extruded. */
export function slab(w: number, h: number, d: number, ch?: number): THREE.BufferGeometry {
  const c = ch ?? Math.min(w, h, d) * 0.18;
  const bev = Math.min(d * 0.3, c);
  return bevelExtrude(chamferRect(w, h, c), Math.max(0.001, d - bev * 2), bev);
}

/**
 * Faceted shaft: hexagonal (or n-gonal) prism with tapered end caps —
 * weapon hafts, poles, frame timbers. Axis = Y, centered lengthwise.
 */
export function shaft(r: number, len: number, sides = 6, taper = 0.85): THREE.BufferGeometry {
  const g = facetedLathe(
    [
      [0, -len / 2],
      [r * taper, -len / 2 + r * 0.9],
      [r, -len * 0.28],
      [r, len * 0.28],
      [r * taper, len / 2 - r * 0.9],
      [0, len / 2],
    ],
    sides,
  );
  return g;
}

/** Faceted ring (lathe of a small chamfered profile at radius R). */
export function ring(R: number, rSection: number, seg = 10, height = 0): THREE.BufferGeometry {
  const h = height > 0 ? height : rSection * 1.6;
  return facetedLathe(
    [
      [R - rSection, -h / 2],
      [R + rSection, -h / 2],
      [R + rSection, h / 2],
      [R - rSection, h / 2],
      [R - rSection, -h / 2],
    ],
    seg,
  );
}

/**
 * Hand-authored BufferGeometry from vertex + face lists (triangles or
 * quads; quads split). Positions in unit space.
 */
export function authored(verts: [number, number, number][], faces: number[][]): THREE.BufferGeometry {
  const tris: number[] = [];
  for (const f of faces) {
    if (f.length === 3) tris.push(f[0], f[1], f[2]);
    else if (f.length === 4) tris.push(f[0], f[1], f[2], f[0], f[2], f[3]);
    else throw new Error('authored: faces must be tris or quads');
  }
  const posArr = new Float32Array(tris.length * 3);
  for (let i = 0; i < tris.length; i++) {
    const v = verts[tris[i]];
    posArr[i * 3] = v[0];
    posArr[i * 3 + 1] = v[1];
    posArr[i * 3 + 2] = v[2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  g.computeVertexNormals();
  return g;
}

/** Mirror a geometry across X (winding fixed). */
export function mirrorX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.clone();
  g.scale(-1, 1, 1);
  // flip winding
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const x1 = pos.getX(i + 1), y1 = pos.getY(i + 1), z1 = pos.getZ(i + 1);
    pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    pos.setXYZ(i + 2, x1, y1, z1);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A leaf/diamond-section blade (spearheads, sword blades): elongated
 * bipyramid with a midrib. Hand-authored. Base at y=0, tip at y=len.
 */
export function leafBlade(len: number, w: number, t: number, waist = 0.3): THREE.BufferGeometry {
  const wy = len * waist;
  return authored(
    [
      [0, len, 0], // 0 tip
      [w / 2, wy, 0], // 1 right edge
      [0, wy, t / 2], // 2 front rib
      [-w / 2, wy, 0], // 3 left edge
      [0, wy, -t / 2], // 4 back rib
      [0, 0, 0], // 5 base
    ],
    [
      [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
      [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4],
    ],
  );
}

/**
 * lamellarRow — a run of overlapping beveled scale plates along a circular
 * arc around the Y axis (armor rows, skirts). Plates tilt outward at the
 * bottom (flare) and overlap horizontally.
 */
export interface LamellarOpts {
  /** arc radius at plate top */
  radius: number;
  /** y of plate top row */
  y: number;
  plateW: number;
  plateH: number;
  plateT: number;
  count: number;
  /** radians, arc center direction = +Z when phi=0 */
  phiStart?: number;
  phiLength?: number;
  /** outward tilt of plate bottoms, radians */
  flare?: number;
  /** plate bottom-width taper 0..1 */
  taper?: number;
  /** extra radius at bottom (cone spread) */
  spread?: number;
  /** corner chamfer fraction of min(w,h) — 0.22 square-ish, 0.42 scale-like */
  chamfer?: number;
  /** per-plate rotation about its own outward normal (Chu diagonal scales) */
  roll?: number;
  /** alternating y offset between neighbours (staggered scale courses) */
  stagger?: number;
  /**
   * Bevel the plate rim (default true = legacy). A bevelled plate costs
   * ~44 triangles against ~20 for a plain one, and once plate density is
   * where it should be, an army wears 100–150 of them. The bevel highlight
   * is sub-pixel at the gameplay camera and barely a hairline at codex
   * zoom, so the rebuilt language turns it OFF and spends the triangles on
   * MORE PLATES instead — which is the read that actually changed.
   */
  bevel?: boolean;
  /**
   * Draw the plate to a single point at the bottom (5-gon 甲片 scale)
   * instead of a chamfered flat hem (6-gon square plate). Saves 4 tris a
   * plate and is the correct Chu form: a scale hangs to a rounded tip.
   */
  tip?: boolean;
}

export function lamellarRow(o: LamellarOpts): THREE.BufferGeometry {
  const phiLen = o.phiLength ?? Math.PI * 2;
  const phi0 = o.phiStart ?? 0;
  const flare = o.flare ?? 0.22;
  const taper = o.taper ?? 0.92;
  const roll = o.roll ?? 0;
  const stagger = o.stagger ?? 0;
  const geos: THREE.BufferGeometry[] = [];
  // single plate: chamfered trapezoid, rounded bottom corners, slight curve
  const w = o.plateW, h = o.plateH;
  const shape = new THREE.Shape();
  const bw = (w * taper) / 2;
  const ch = Math.min(w, h) * (o.chamfer ?? 0.22);
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(bw, -h + ch);
  if (o.tip) {
    shape.lineTo(0, -h);
  } else {
    shape.lineTo(bw - ch, -h);
    shape.lineTo(-bw + ch, -h);
  }
  shape.lineTo(-bw, -h + ch);
  shape.closePath();
  const plate = bevelExtrude(shape, o.plateT, (o.bevel ?? true) ? o.plateT * 0.4 : 0);
  const closed = Math.abs(phiLen - Math.PI * 2) < 1e-3;
  for (let i = 0; i < o.count; i++) {
    const f = o.count === 1 ? 0.5 : i / (closed ? o.count : o.count - 1);
    const phi = phi0 + f * phiLen;
    const g = plate.clone();
    if (roll) xf(g, { r: [0, 0, i % 2 === 0 ? roll : -roll * 0.35] });
    xf(g, { r: [-flare, 0, 0] }); // tilt bottom outward (plate faces +Z)
    xf(g, {
      p: [Math.sin(phi) * o.radius, o.y + (i % 2 === 0 ? 0 : stagger), Math.cos(phi) * o.radius],
      r: [0, phi, 0],
    });
    geos.push(g);
  }
  plate.dispose();
  return mergeGeos(geos);
}

/**
 * Faceted limb/segment tube from a to b, radii r0→r1 with a slight mid
 * bulge. Faceted lathe oriented along the segment.
 */
export function tube(
  a: THREE.Vector3,
  b: THREE.Vector3,
  r0: number,
  r1: number,
  sides = 7,
  bulge = 1.05,
): THREE.BufferGeometry {
  const L = a.distanceTo(b);
  const rm = ((r0 + r1) / 2) * bulge;
  const g = facetedLathe(
    [
      [0, 0],
      [r0, Math.min(r0 * 0.45, L * 0.12)],
      [rm, L * 0.5],
      [r1, L - Math.min(r1 * 0.45, L * 0.12)],
      [0, L],
    ],
    sides,
  );
  const dir = b.clone().sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

/**
 * Hand-authored segmented tube swept through a point path (tusks, trunks,
 * tails, ropes). Ring frames via simple parallel transport; end caps fanned.
 */
export function sweepTube(
  pts: THREE.Vector3[],
  radii: number[] | number,
  sides = 6,
): THREE.BufferGeometry {
  const n = pts.length;
  if (n < 2) throw new Error('sweepTube: need ≥2 points');
  const rad = (i: number): number =>
    typeof radii === 'number' ? radii : radii[Math.min(i, radii.length - 1)];
  // tangents
  const tans: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(pts[1], pts[0]);
    else if (i === n - 1) t.subVectors(pts[n - 1], pts[n - 2]);
    else t.subVectors(pts[i + 1], pts[i - 1]);
    tans.push(t.normalize());
  }
  // initial frame
  let normal = new THREE.Vector3(1, 0, 0);
  if (Math.abs(tans[0].dot(normal)) > 0.9) normal = new THREE.Vector3(0, 0, 1);
  normal.crossVectors(tans[0], normal).cross(tans[0]).normalize();
  const rings: THREE.Vector3[][] = [];
  const q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      q.setFromUnitVectors(tans[i - 1], tans[i]);
      normal.applyQuaternion(q).normalize();
    }
    // see loftTube: normal × tangent, or the sweep comes out inside-out
    const binom = new THREE.Vector3().crossVectors(normal, tans[i]).normalize();
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < sides; s++) {
      const phi = (s / sides) * Math.PI * 2;
      ring.push(
        pts[i]
          .clone()
          .addScaledVector(normal, Math.cos(phi) * rad(i))
          .addScaledVector(binom, Math.sin(phi) * rad(i)),
      );
    }
    rings.push(ring);
  }
  const tris: number[] = [];
  const push = (v: THREE.Vector3): void => {
    tris.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < n - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      push(rings[i][s]); push(rings[i + 1][s]); push(rings[i + 1][s2]);
      push(rings[i][s]); push(rings[i + 1][s2]); push(rings[i][s2]);
    }
  }
  // caps
  for (const [ri, flip] of [[0, true], [n - 1, false]] as [number, boolean][]) {
    const center = pts[ri];
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      if (flip) {
        push(center); push(rings[ri][s]); push(rings[ri][s2]);
      } else {
        push(center); push(rings[ri][s2]); push(rings[ri][s]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// lofted surfaces — continuous limbs, sculpted torsos and heads
// ---------------------------------------------------------------------------

/** Catmull-Rom on 4 scalars, uniform parameterization. */
function crs(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}
function crsV(
  p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number,
): THREE.Vector3 {
  return new THREE.Vector3(
    crs(p0.x, p1.x, p2.x, p3.x, t),
    crs(p0.y, p1.y, p2.y, p3.y, t),
    crs(p0.z, p1.z, p2.z, p3.z, t),
  );
}

export interface LoftOpts {
  /**
   * Per-station section scale `[side, front]` (one pair applies to all).
   * side ≈ world ±X and front ≈ world ±Z for a vertical spine, so
   * `[1, 0.8]` gives a limb flattened front-to-back.
   */
  section?: [number, number] | [number, number][];
  /**
   * Catmull-Rom subdivisions inserted between stations (default 1). One is
   * enough when the spine already carries 5–7 stations: the joint still
   * curves, and the ring count stays inside the frame budget.
   */
  smooth?: number;
  /** fan-cap the two ends (default true; skipped where the radius is ~0) */
  caps?: boolean;
}

function loftStations(
  spine: THREE.Vector3[],
  radii: number[],
  sections: [number, number][],
  sub: number,
): { pts: THREE.Vector3[]; rad: number[]; sec: [number, number][] } {
  if (sub <= 0 || spine.length < 3) return { pts: spine, rad: radii, sec: sections };
  const n = spine.length;
  const at = (i: number): number => Math.max(0, Math.min(n - 1, i));
  const pts: THREE.Vector3[] = [];
  const rad: number[] = [];
  const sec: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const i0 = at(i - 1), i1 = i, i2 = at(i + 1), i3 = at(i + 2);
    for (let j = 0; j < sub + 1; j++) {
      const t = j / (sub + 1);
      pts.push(crsV(spine[i0], spine[i1], spine[i2], spine[i3], t));
      rad.push(Math.max(0, crs(radii[i0], radii[i1], radii[i2], radii[i3], t)));
      sec.push([
        Math.max(0, crs(sections[i0][0], sections[i1][0], sections[i2][0], sections[i3][0], t)),
        Math.max(0, crs(sections[i0][1], sections[i1][1], sections[i2][1], sections[i3][1], t)),
      ]);
    }
  }
  pts.push(spine[n - 1].clone());
  rad.push(radii[n - 1]);
  sec.push(sections[n - 1]);
  return { pts, rad, sec };
}

/**
 * The ring stack `loftTube` would build, WITHOUT stitching it.
 *
 * Exposed because some cloth surfaces are not simple tubes: a sleeve mouth
 * folds back inside itself, a collar rolls over its own hem. Those want the
 * loft's spine/radius/section machinery and then a hand-spliced ring order,
 * which `stitchRings` closes into one watertight shell. Returns the spine
 * points alongside, because the caller needs them for the end caps.
 */
export function loftRings(
  spine: THREE.Vector3[],
  radii: number[],
  segments = 12,
  opts: LoftOpts = {},
): { rings: THREE.Vector3[][]; pts: THREE.Vector3[]; rad: number[] } {
  if (spine.length < 2) throw new Error('loftRings: need ≥2 spine points');
  if (radii.length !== spine.length) throw new Error('loftRings: radii/spine length mismatch');
  const sides = Math.max(3, Math.min(32, segments));
  const secIn: [number, number][] = Array.isArray(opts.section?.[0])
    ? (opts.section as [number, number][])
    : spine.map(() => (opts.section as [number, number] | undefined) ?? [1, 1]);
  const { pts, rad, sec } = loftStations(spine, radii, secIn, opts.smooth ?? 1);

  const n = pts.length;
  const tans: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = new THREE.Vector3();
    if (i === 0) t.subVectors(pts[1], pts[0]);
    else if (i === n - 1) t.subVectors(pts[n - 1], pts[n - 2]);
    else t.subVectors(pts[i + 1], pts[i - 1]);
    if (t.lengthSq() < 1e-12) t.copy(tans[i - 1] ?? new THREE.Vector3(0, 1, 0));
    tans.push(t.normalize());
  }
  let normal = new THREE.Vector3(1, 0, 0);
  if (Math.abs(tans[0].dot(normal)) > 0.9) normal = new THREE.Vector3(0, 0, 1);
  normal.crossVectors(tans[0], normal).cross(tans[0]).normalize();
  const rings: THREE.Vector3[][] = [];
  const q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      q.setFromUnitVectors(tans[i - 1], tans[i]);
      normal.applyQuaternion(q).normalize();
    }
    // binormal = normal × tangent (NOT tangent × normal): the other order
    // winds every ring the wrong way round, which leaves the whole tube
    // inside-out — invisible on a thin decorative sweep, but on a limb it
    // culls the surface and the inverted-hull outline floods it with ink.
    const binom = new THREE.Vector3().crossVectors(normal, tans[i]).normalize();
    const ring: THREE.Vector3[] = [];
    for (let s = 0; s < sides; s++) {
      const phi = (s / sides) * Math.PI * 2;
      ring.push(
        pts[i].clone()
          .addScaledVector(normal, Math.cos(phi) * rad[i] * sec[i][0])
          .addScaledVector(binom, Math.sin(phi) * rad[i] * sec[i][1]),
      );
    }
    rings.push(ring);
  }
  return { rings, pts, rad };
}

/**
 * Sweep an (optionally elliptical) profile along a poly-line spine with
 * per-station radii — the limb verb. The spine is smoothed with a
 * Catmull-Rom pass so the surface flows CONTINUOUSLY through elbow and
 * knee instead of butting two cones together, and the radius list carries
 * the muscle profile (deltoid swell, elbow pinch, forearm belly, calf).
 *
 * Frames are parallel-transported from the first tangent, matching
 * `sweepTube`: for a downward spine the section's `side` axis is world +X
 * and its `front` axis is world +Z.
 */
export function loftTube(
  spine: THREE.Vector3[],
  radii: number[],
  segments = 12,
  opts: LoftOpts = {},
): THREE.BufferGeometry {
  const { rings, pts, rad } = loftRings(spine, radii, segments, opts);
  const n = pts.length;
  return stitchRings(rings, {
    capStart: (opts.caps ?? true) && rad[0] > 1e-5,
    capEnd: (opts.caps ?? true) && rad[n - 1] > 1e-5,
    startCenter: pts[0],
    endCenter: pts[n - 1],
  });
}

export interface FoldOpts extends LoftOpts {
  /** how many trailing stations the fold-back covers (default 3) */
  fold?: number;
  /** inner-wall radius at the rim, fraction of the outer radius */
  lip?: number;
  /** inner-wall radius at the deepest point */
  inner?: number;
}

/**
 * A tube whose far end FOLDS BACK INSIDE ITSELF — a sleeve mouth, a rolled
 * collar, a boot cuff.
 *
 * Materials in this project are single-sided, so an open tube is not an
 * opening: it is a hole in the surface that the inverted-hull outline then
 * draws a contour around. A garment mouth has to be a real fold — outer
 * wall, rim annulus, inner wall running back up, closed at the far end — and
 * that is what turns a capped cloth bag into a cuff you could put an arm
 * through. The inner rings are the OUTER rings scaled toward the spine, not
 * a second loft, so their angular phase matches exactly and the rim cannot
 * come out twisted.
 */
export function foldedTube(
  spine: THREE.Vector3[],
  radii: number[],
  segments = 12,
  opts: FoldOpts = {},
): THREE.BufferGeometry {
  const { rings, pts } = loftRings(spine, radii, segments, opts);
  const n = pts.length;
  const k = Math.max(2, Math.min(n - 1, opts.fold ?? 3));
  const lip = opts.lip ?? 0.88;
  const inner = opts.inner ?? 0.72;
  const all = [...rings];
  for (let j = 0; j < k; j++) {
    const idx = n - 1 - j;
    const t = j / (k - 1);
    const sc = lip + (inner - lip) * t;
    all.push(rings[idx].map((v) => pts[idx].clone().lerp(v, sc)));
  }
  return stitchRings(all, {
    capStart: true,
    capEnd: true,
    startCenter: pts[0],
    endCenter: pts[n - k],
  });
}

export interface StitchOpts {
  capStart?: boolean;
  capEnd?: boolean;
  /** cap apex (defaults to the ring centroid) */
  startCenter?: THREE.Vector3;
  endCenter?: THREE.Vector3;
}

function centroid(ring: THREE.Vector3[]): THREE.Vector3 {
  const c = new THREE.Vector3();
  for (const p of ring) c.add(p);
  return c.divideScalar(ring.length);
}

/**
 * Stitch an ordered stack of equal-length closed rings into a hull.
 * Ring winding convention: index 0 at +Z (front), advancing toward −X, so
 * that stacking rings in +Y yields outward-facing triangles.
 */
export function stitchRings(rings: THREE.Vector3[][], opts: StitchOpts = {}): THREE.BufferGeometry {
  const n = rings.length;
  if (n < 2) throw new Error('stitchRings: need ≥2 rings');
  const sides = rings[0].length;
  const tris: number[] = [];
  const push = (v: THREE.Vector3): void => {
    tris.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < n - 1; i++) {
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      push(rings[i][s]); push(rings[i + 1][s]); push(rings[i + 1][s2]);
      push(rings[i][s]); push(rings[i + 1][s2]); push(rings[i][s2]);
    }
  }
  if (opts.capStart) {
    const c = opts.startCenter ?? centroid(rings[0]);
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      push(c); push(rings[0][s]); push(rings[0][s2]);
    }
  }
  if (opts.capEnd) {
    const c = opts.endCenter ?? centroid(rings[n - 1]);
    for (let s = 0; s < sides; s++) {
      const s2 = (s + 1) % sides;
      push(c); push(rings[n - 1][s2]); push(rings[n - 1][s]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
  g.computeVertexNormals();
  return g;
}

export interface SectionOpts {
  /** half-width along ±X */
  halfW: number;
  /** depth in front of the axis (+Z) */
  front: number;
  /** depth behind the axis (−Z) */
  back: number;
  /** front-half corner exponent: <1 flattens into a plane, 1 = ellipse */
  kFront?: number;
  /** back-half corner exponent */
  kBack?: number;
  /** lateral shear of the section, world units per unit height (S-curve) */
  shiftX?: number;
  shiftZ?: number;
}

/**
 * One horizontal section ring: a two-half super-ellipse. The exponent lets
 * a section flatten toward a plane (the front of a face, the chest of a
 * cuirass) while its neighbours stay round — that is where the planar
 * 陶俑 read comes from once shading is smooth.
 */
export function sectionRing(y: number, o: SectionOpts, n = 16): THREE.Vector3[] {
  const kF = o.kFront ?? 1, kB = o.kBack ?? 1;
  const out: THREE.Vector3[] = [];
  const sx = o.shiftX ?? 0, sz = o.shiftZ ?? 0;
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const s = Math.sin(th), c = Math.cos(th);
    const k = c >= 0 ? kF : kB;
    const d = c >= 0 ? o.front : o.back;
    const x = -Math.sign(s) * Math.pow(Math.abs(s), k) * o.halfW;
    const z = Math.sign(c) * Math.pow(Math.abs(c), k) * d;
    out.push(new THREE.Vector3(x + sx, y, z + sz));
  }
  return out;
}

/**
 * Wrap a band authored FLAT in XY (x = arc length, y = height, z = relief
 * outward) onto a cylinder of radius R about the Y axis. Used for
 * low-relief motif bands — 回纹 meander, 卷云纹 scrollwork — so the
 * ornament is real geometry that catches the band edges, never a texture.
 */
export function wrapBandY(geo: THREE.BufferGeometry, R: number, phi0 = 0): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = phi0 + x / R;
    const r = R + z;
    pos.setXYZ(i, -Math.sin(a) * r, y, Math.cos(a) * r);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Wrap a flat band (x = arc length, y = radial offset, z = relief) into a
 * ring lying in the XY plane about the origin, relief toward +Z. Shield
 * rims and roundels.
 */
export function wrapDiscZ(geo: THREE.BufferGeometry, R: number, phi0 = 0): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const a = phi0 + x / R;
    const r = R + y;
    pos.setXYZ(i, Math.cos(a) * r, Math.sin(a) * r, z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export interface RibbonPt {
  p: THREE.Vector3;
  /** outward surface normal at p — the strip is lifted along it */
  n: THREE.Vector3;
  /** in-surface direction across the stroke */
  side: THREE.Vector3;
  /** half-width of the stroke here (0 at both ends = 起笔/收笔) */
  w: number;
}

/**
 * A brush-stroke ribbon lying on a surface: 墨线 as geometry. Front faces
 * point along `n`; the caller lifts it a hair off the surface.
 */
export function ribbon(pts: RibbonPt[], lift: number): THREE.BufferGeometry {
  const tris: number[] = [];
  const L: THREE.Vector3[] = [], R: THREE.Vector3[] = [];
  for (const s of pts) {
    const base = s.p.clone().addScaledVector(s.n, lift);
    L.push(base.clone().addScaledVector(s.side, s.w));
    R.push(base.clone().addScaledVector(s.side, -s.w));
  }
  const push = (v: THREE.Vector3): void => {
    tris.push(v.x, v.y, v.z);
  };
  for (let i = 0; i < pts.length - 1; i++) {
    push(R[i]); push(L[i]); push(L[i + 1]);
    push(R[i]); push(L[i + 1]); push(R[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris), 3));
  g.computeVertexNormals();
  return g;
}

/** Convex faceted pebble/rock (5-seg irregular lathe — designed, not a sphere). */
export function pebble(r: number, squash = 0.7, seedPhase = 0): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  const n = 5;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const wobble = 1 + 0.18 * Math.sin(t * 9 + seedPhase) * (t > 0 && t < 1 ? 1 : 0);
    prof.push([Math.sin(t * Math.PI) * r * wobble, (t - 0.5) * 2 * r * squash]);
  }
  return facetedLathe(prof, 6, seedPhase);
}
