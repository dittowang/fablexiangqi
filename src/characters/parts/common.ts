/**
 * Shared procedural-geometry helpers for the character parts library.
 *
 * Design language enforcement lives here: every visible element passes
 * through faceted lathes (≤12 radial segments, flat-shaded), beveled
 * extrusions, or hand-authored BufferGeometry — no raw spheres/boxes.
 * Everything is returned NON-INDEXED with flat face normals and no uv,
 * so per-family merging is attribute-consistent.
 *
 * `computeSmoothNormals` writes the `aNormalSmooth` attribute required by
 * the outline hull system: positions welded within 1e-4, area-weighted
 * average of face normals.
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

export function computeSmoothNormals(geo: THREE.BufferGeometry): void {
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
    if (v) tmp.copy(v).normalize();
    else tmp.set(0, 1, 0);
    out[i * 3] = tmp.x;
    out[i * 3 + 1] = tmp.y;
    out[i * 3 + 2] = tmp.z;
  }
  geo.setAttribute('aNormalSmooth', new THREE.BufferAttribute(out, 3));
}

// ---------------------------------------------------------------------------
// primitives (all faceted / beveled — the only allowed construction verbs)
// ---------------------------------------------------------------------------

/** [radius, y] pairs → faceted lathe around Y. segments ≤ 12 enforced. */
export function facetedLathe(
  profile: [number, number][],
  segments = 8,
  phiStart = 0,
  phiLength = Math.PI * 2,
): THREE.BufferGeometry {
  const seg = Math.min(12, segments);
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  return prep(new THREE.LatheGeometry(pts, seg, phiStart, phiLength));
}

/**
 * Beveled extrusion of a Shape along +Z, centered on z=0.
 * curveSegments kept low for facets.
 */
export function bevelExtrude(
  shape: THREE.Shape,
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
}

export function lamellarRow(o: LamellarOpts): THREE.BufferGeometry {
  const phiLen = o.phiLength ?? Math.PI * 2;
  const phi0 = o.phiStart ?? 0;
  const flare = o.flare ?? 0.22;
  const taper = o.taper ?? 0.92;
  const geos: THREE.BufferGeometry[] = [];
  // single plate: chamfered trapezoid, rounded bottom corners, slight curve
  const w = o.plateW, h = o.plateH;
  const shape = new THREE.Shape();
  const bw = (w * taper) / 2;
  const ch = Math.min(w, h) * 0.22;
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(bw, -h + ch);
  shape.lineTo(bw - ch, -h);
  shape.lineTo(-bw + ch, -h);
  shape.lineTo(-bw, -h + ch);
  shape.closePath();
  const plate = bevelExtrude(shape, o.plateT, o.plateT * 0.4);
  const closed = Math.abs(phiLen - Math.PI * 2) < 1e-3;
  for (let i = 0; i < o.count; i++) {
    const f = o.count === 1 ? 0.5 : i / (closed ? o.count : o.count - 1);
    const phi = phi0 + f * phiLen;
    const g = plate.clone();
    xf(g, { r: [-flare, 0, 0] }); // tilt bottom outward (plate faces +Z)
    xf(g, {
      p: [Math.sin(phi) * o.radius, o.y, Math.cos(phi) * o.radius],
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
    const binom = new THREE.Vector3().crossVectors(tans[i], normal).normalize();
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
        push(center); push(rings[ri][s2]); push(rings[ri][s]);
      } else {
        push(center); push(rings[ri][s]); push(rings[ri][s2]);
      }
    }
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
