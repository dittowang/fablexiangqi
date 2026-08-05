/**
 * Skinning weights.
 *
 * `bindOrganic` — capsule-distance-field weights for organic meshes: each
 * listed bone defines a capsule (rest segment bone→first child, or a short
 * stub for leaf bones) with a given radius. Per vertex we take the two
 * nearest capsules, blend with a smooth falloff so joints bend without
 * candy-wrapper pinch, and normalize.
 *
 * `rigidBind` — armor plates / helmets / props: every vertex weighted 1.0
 * to a single bone, so plates stay crisp under animation.
 *
 * Both write `skinIndex` / `skinWeight` (4 components, unused slots 0) so
 * geometries can be merged and used by THREE.SkinnedMesh.
 */
import * as THREE from 'three';

export interface BoneCapsule {
  /** index into the unit skeleton bone list */
  index: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
}

/** Distance from point to segment ab. */
function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-12 ? (apx * abx + apy * aby + apz * abz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Build capsules from a bone list + rest positions. Segment = bone rest →
 * first Bone child rest (leaf bones get a small downward stub).
 */
export function capsulesFor(
  boneList: THREE.Bone[],
  radii: Record<string, number>,
  canonical: (b: THREE.Bone) => string,
): BoneCapsule[] {
  const out: BoneCapsule[] = [];
  for (let i = 0; i < boneList.length; i++) {
    const b = boneList[i];
    const key = canonical(b);
    const r = radii[key];
    if (r === undefined) continue;
    const a = (b.userData.rest as THREE.Vector3).clone();
    let end: THREE.Vector3 | null = null;
    for (const c of b.children) {
      if ((c as THREE.Bone).isBone && c.userData.rest) {
        end = (c.userData.rest as THREE.Vector3).clone();
        break;
      }
    }
    if (!end || end.distanceToSquared(a) < 1e-8) {
      end = a.clone().add(new THREE.Vector3(0, -r * 0.8, 0));
    }
    out.push({ index: i, a, b: end, r });
  }
  return out;
}

/**
 * Capsule-field organic binding. `geo` must be authored in unit rest space.
 */
export function bindOrganic(geo: THREE.BufferGeometry, capsules: BoneCapsule[]): void {
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos as THREE.BufferAttribute, i);
    let b0 = -1, b1 = -1, d0 = Infinity, d1 = Infinity;
    for (const c of capsules) {
      const d = Math.max(1e-4, segDist(p, c.a, c.b) - c.r * 0.35);
      if (d < d0) {
        d1 = d0; b1 = b0;
        d0 = d; b0 = c.index;
      } else if (d < d1) {
        d1 = d; b1 = c.index;
      }
    }
    if (b0 < 0) {
      idx[i * 4] = 0;
      wgt[i * 4] = 1;
      continue;
    }
    // inverse-square falloff on surface distance, then sharpen: beyond a
    // ratio the far bone stops contributing (keeps mid-limb rigid, joints soft)
    let w0 = 1 / (d0 * d0);
    let w1 = b1 >= 0 ? 1 / (d1 * d1) : 0;
    if (w1 / w0 < 0.18) w1 = 0;
    const s = w0 + w1;
    w0 /= s;
    w1 /= s;
    idx[i * 4] = b0;
    idx[i * 4 + 1] = Math.max(0, b1);
    wgt[i * 4] = w0;
    wgt[i * 4 + 1] = w1;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4));
}

/** Rigid binding: whole geometry follows one bone. */
export function rigidBind(geo: THREE.BufferGeometry, boneIndex: number): void {
  const n = geo.getAttribute('position').count;
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    idx[i * 4] = boneIndex;
    wgt[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wgt, 4));
}
