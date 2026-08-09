/**
 * Procedural-geometry guard — WINDING.
 *
 * `sweepTube` shipped with its ring frames built from `tangent × normal`
 * instead of `normal × tangent` from the project's first commit. Every tube
 * it produced was inside-out. Nothing caught it, because the verb was only
 * used on thin decorations (tusks, plumes, cords) where a backfacing surface
 * still reads as a dark sliver — until the sculpt round put a LIMB through
 * the same code path and the arm vanished into an ink blot.
 *
 * A winding bug is invisible in code review and nearly invisible in a
 * frame, so it gets an arithmetic test instead. For a closed surface the
 * divergence theorem gives
 *
 *     6·V = Σ_faces  v0 · (v1 × v2)
 *
 * which is POSITIVE exactly when the faces are wound counter-clockwise seen
 * from outside — i.e. when the surface faces out. The mesh has to be closed
 * for that to mean anything, so every case checks closure first (each
 * directed edge used exactly once, each undirected edge exactly twice) and
 * then checks that the normals three.js computed from that winding actually
 * point away from the interior.
 *
 * Any new closed-surface verb in parts/common.ts belongs in here.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  foldedTube,
  loftTube,
  sectionRing,
  stitchRings,
  sweepTube,
} from '../src/characters/parts/common';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const GRID = 1e-5;
const key = (v: THREE.Vector3): string =>
  `${Math.round(v.x / GRID)},${Math.round(v.y / GRID)},${Math.round(v.z / GRID)}`;

function faces(geo: THREE.BufferGeometry): [THREE.Vector3, THREE.Vector3, THREE.Vector3][] {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  expect(geo.index, 'these verbs return non-indexed geometry').toBeNull();
  const out: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  for (let i = 0; i < pos.count; i += 3) {
    out.push([
      new THREE.Vector3().fromBufferAttribute(pos, i),
      new THREE.Vector3().fromBufferAttribute(pos, i + 1),
      new THREE.Vector3().fromBufferAttribute(pos, i + 2),
    ]);
  }
  return out;
}

/** 6·V by the divergence theorem. Positive ⟺ outward winding. */
function signedVolume6(geo: THREE.BufferGeometry): number {
  let acc = 0;
  const cross = new THREE.Vector3();
  for (const [a, b, c] of faces(geo)) {
    cross.crossVectors(b, c);
    acc += a.dot(cross);
  }
  return acc;
}

/** A characteristic length, so volume can be compared against something. */
function scaleOf(geo: THREE.BufferGeometry): number {
  geo.computeBoundingBox();
  const s = new THREE.Vector3();
  geo.boundingBox!.getSize(s);
  return Math.max(s.x, s.y, s.z);
}

/**
 * Watertight check. Degenerate (zero-area) triangles are skipped: fan caps
 * legitimately produce them when a ring's radius tapers to nothing.
 */
function closureReport(geo: THREE.BufferGeometry): { unpaired: number; duplicated: number } {
  const dir = new Map<string, number>();
  for (const [a, b, c] of faces(geo)) {
    if (new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).lengthSq() < 1e-24) {
      continue;
    }
    for (const [p, q] of [[a, b], [b, c], [c, a]] as [THREE.Vector3, THREE.Vector3][]) {
      const k = `${key(p)}|${key(q)}`;
      dir.set(k, (dir.get(k) ?? 0) + 1);
    }
  }
  let unpaired = 0;
  let duplicated = 0;
  for (const [k, n] of dir) {
    if (n > 1) duplicated++; // same directed edge twice ⇒ two faces wound alike
    const [p, q] = k.split('|');
    if (!dir.has(`${q}|${p}`)) unpaired++; // no neighbour walking the other way
  }
  return { unpaired, duplicated };
}

/**
 * Every stored `normal` must agree with the sign its own triangle's winding
 * implies. Closure + positive volume prove the winding faces out; this
 * proves the shipped normal attribute — what the ramp shader and the
 * inverted-hull outline pass actually read — was not flipped afterwards.
 */
function expectNormalsMatchWinding(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  expect(nrm, 'verbs must leave computed normals on the geometry').toBeTruthy();
  let checked = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    const fn = new THREE.Vector3()
      .subVectors(b, a)
      .cross(new THREE.Vector3().subVectors(c, a));
    if (fn.lengthSq() < 1e-24) continue; // degenerate fan sliver
    fn.normalize();
    for (let k = 0; k < 3; k++) {
      const n = new THREE.Vector3().fromBufferAttribute(nrm, i + k);
      if (n.lengthSq() < 1e-12) continue;
      expect(n.normalize().dot(fn), `face ${i / 3} normal is flipped`).toBeGreaterThan(0.99);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(0);
}

/**
 * The assertions every closed verb has to satisfy. Watertight + positive
 * volume is the winding proof; matching normals is the shading proof.
 */
function expectOutwardClosedSolid(geo: THREE.BufferGeometry): void {
  const { unpaired, duplicated } = closureReport(geo);
  expect(unpaired, 'surface is not watertight — volume sign is meaningless').toBe(0);
  expect(duplicated, 'a directed edge is shared by two faces — winding disagrees').toBe(0);
  const L = scaleOf(geo);
  // a real solid, not a fold: 6V must clear the numerical noise floor by far
  expect(signedVolume6(geo)).toBeGreaterThan(L * L * L * 1e-3);
  expectNormalsMatchWinding(geo);
}

/**
 * Direct radial check for a tube built on the Y axis: every side-wall
 * normal must point away from the axis. This is the assertion that fails
 * loudly under the exact `tangent × normal` frame bug, with no appeal to
 * volume integrals. Cap faces (normal along ±Y) are excluded.
 */
function expectSideWallsFaceOutward(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  let walls = 0;
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    const n = new THREE.Vector3().fromBufferAttribute(nrm, i);
    if (Math.abs(n.y) > 0.6) continue; // cap
    const radial = new THREE.Vector3(p.x, 0, p.z);
    if (radial.lengthSq() < 1e-10) continue;
    expect(n.dot(radial.normalize()), 'side wall faces the axis').toBeGreaterThan(0);
    walls++;
  }
  expect(walls).toBeGreaterThan(10);
}

// ---------------------------------------------------------------------------

describe('loftTube winding', () => {
  it('is an outward-facing closed solid on a straight spine', () => {
    const spine = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0.5, 0),
      new THREE.Vector3(0, 0, 0),
    ];
    const geo = loftTube(spine, [0.12, 0.16, 0.12], 12);
    expectOutwardClosedSolid(geo);
    expectSideWallsFaceOutward(geo);
  });

  it('stays outward through a bend — the limb case that exposed the bug', () => {
    // shoulder → elbow → wrist, the actual arm shape from parts/body
    const spine = [
      new THREE.Vector3(0.1, 0.45, 0),
      new THREE.Vector3(0.16, 0.3, 0.01),
      new THREE.Vector3(0.19, 0.16, 0.02),
      new THREE.Vector3(0.2, 0.05, 0.06),
    ];
    const geo = loftTube(spine, [0.05, 0.042, 0.038, 0.028], 14, { section: [1, 0.93] });
    expectOutwardClosedSolid(geo);
  });

  it('stays outward with an elliptical section and extra smoothing', () => {
    const spine = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.05, 0.2, -0.03),
      new THREE.Vector3(0.02, 0.4, -0.12),
    ];
    const geo = loftTube(spine, [0.05, 0.04, 0.02], 10, { section: [1, 0.4], smooth: 2 });
    expectOutwardClosedSolid(geo);
  });

  it('is oriented the same way whichever end the spine starts from', () => {
    const spine = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.3, 0),
      new THREE.Vector3(0, 0.6, 0),
    ];
    const up = loftTube(spine, [0.08, 0.1, 0.06], 12);
    const down = loftTube([...spine].reverse(), [0.06, 0.1, 0.08], 12);
    expect(signedVolume6(up)).toBeGreaterThan(0);
    expect(signedVolume6(down)).toBeGreaterThan(0);
  });
});

describe('foldedTube winding', () => {
  // The fold reverses the direction of travel mid-stack, which is exactly
  // the situation where a fixed ring winding could silently invert. It must
  // not: the rim annulus has to face out of the mouth, the returning inner
  // wall has to face the axis, and the whole thing has to stay one solid.
  it('is an outward-facing closed solid with a cuff at the far end', () => {
    const spine = [
      new THREE.Vector3(0, 0.6, 0),
      new THREE.Vector3(0, 0.4, 0),
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0, 0.1, 0),
      new THREE.Vector3(0, 0, 0),
    ];
    const geo = foldedTube(spine, [0.05, 0.06, 0.08, 0.1, 0.11], 12, { fold: 3 });
    expectOutwardClosedSolid(geo);
  });

  it('encloses less than the un-folded tube — the cavity is real', () => {
    const spine = [
      new THREE.Vector3(0, 0.4, 0),
      new THREE.Vector3(0, 0.2, 0),
      new THREE.Vector3(0, 0.1, 0),
      new THREE.Vector3(0, 0, 0),
    ];
    const rad = [0.05, 0.08, 0.1, 0.11];
    const solid = signedVolume6(loftTube(spine, rad, 12));
    const cuffed = signedVolume6(foldedTube(spine, rad, 12, { fold: 3 }));
    expect(cuffed).toBeGreaterThan(0);
    expect(cuffed).toBeLessThan(solid);
  });

  it('stays a closed solid through a bend', () => {
    const spine = [
      new THREE.Vector3(0.1, 0.45, 0),
      new THREE.Vector3(0.16, 0.3, 0.01),
      new THREE.Vector3(0.19, 0.16, 0.02),
      new THREE.Vector3(0.2, 0.05, 0.06),
    ];
    const geo = foldedTube(spine, [0.05, 0.05, 0.07, 0.09], 12, {
      fold: 2, lip: 0.9, inner: 0.7, section: [1, 0.95],
    });
    expectOutwardClosedSolid(geo);
  });
});

describe('sweepTube winding', () => {
  it('is an outward-facing closed solid', () => {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.25, -0.05),
      new THREE.Vector3(0, 0.45, -0.18),
    ];
    const geo = sweepTube(pts, [0.05, 0.04, 0.02], 8);
    expectOutwardClosedSolid(geo);
  });

  it('is outward for a constant-radius cord too', () => {
    const pts = [
      new THREE.Vector3(-0.2, 0.1, 0),
      new THREE.Vector3(0, 0.14, 0.05),
      new THREE.Vector3(0.2, 0.1, 0),
    ];
    const geo = sweepTube(pts, 0.02, 6);
    expectOutwardClosedSolid(geo);
  });
});

describe('stitchRings winding', () => {
  it('caps a super-elliptic section stack outward — the head/torso build', () => {
    const rings: THREE.Vector3[][] = [];
    const bands: [number, number, number][] = [
      [0, 0.05, 0.7],
      [0.1, 0.12, 0.72],
      [0.22, 0.15, 0.74],
      [0.34, 0.13, 0.8],
      [0.44, 0.06, 0.95],
    ];
    for (const [y, w, k] of bands) {
      rings.push(sectionRing(y, { halfW: w, front: w * 0.9, back: w * 0.85, kFront: k, kBack: k }, 16));
    }
    const geo = stitchRings(rings, { capStart: true, capEnd: true });
    expectOutwardClosedSolid(geo);
    expectSideWallsFaceOutward(geo);
  });

  it('keeps the ring index-0-at-+Z convention that makes stacking outward', () => {
    // sectionRing must start at +Z and advance toward −X; the reverse order
    // stacks into an inside-out hull with a perfectly plausible-looking mesh
    const r = sectionRing(0, { halfW: 1, front: 1, back: 1 }, 8);
    expect(r[0].z).toBeCloseTo(1, 6);
    expect(r[0].x).toBeCloseTo(0, 6);
    expect(r[2].x).toBeLessThan(0);
  });

  it('rejects a stack that cannot be stitched', () => {
    expect(() => stitchRings([sectionRing(0, { halfW: 1, front: 1, back: 1 }, 8)])).toThrow();
  });
});
