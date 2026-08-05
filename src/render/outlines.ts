/**
 * Inverted-hull line system — the outer silhouette layer of the line law:
 * "inverted hull owns the outer silhouette (deep ink; dark gold on
 * armor/weapon structural edges); screen-space Sobel owns interior normal
 * breaks; where they'd double, Sobel yields."
 *
 * attachOutlines(group) walks meshes and adds a BackSide hull per mesh,
 * sharing the source geometry (and skeleton for SkinnedMesh, instance
 * matrices for InstancedMesh). The hull vertex shader displaces along a
 * smooth normal by
 *
 *     widthPx · viewZ · 2·tan(fov/2) / viewportHeightPx
 *
 * so stroke weight is CONSTANT in screen pixels near and far. Vertices use
 * the `aNormalSmooth` attribute when the geometry authors one; otherwise
 * we weld positions and average face normals into a generated
 * `aNormalSmooth` (hard-edged geometry would crack open without it).
 *
 * Per-source color rule: meshes whose gongbi family is lacquerRed /
 * lacquerBlack / gold, or tagged `userData.weapon`, take OUTLINE_GOLD
 * (泥金 structural line, thinner); everything else takes OUTLINE_INK
 * (deep ink silhouette). Hulls sit slightly behind the base mesh via
 * polygonOffset and are tagged silhouette:'hide'.
 *
 * The camera-dependent uniforms are global: call updateOutlineView(camera,
 * heightPx) once per frame (GongbiPipeline does this).
 */
import * as THREE from 'three';
import { OUTLINE_GOLD, OUTLINE_INK } from '../core/palette';

const sharedView = {
  uPxScale: { value: 2 * Math.tan((42 / 2) * (Math.PI / 180)) / 1880 },
};

/** Per-frame: bind stroke math to the live projection + viewport. */
export function updateOutlineView(camera: THREE.PerspectiveCamera, viewportHeightPx: number): void {
  sharedView.uPxScale.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, viewportHeightPx);
}

const HULL_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>

attribute vec3 aNormalSmooth;
uniform float uWidthPx;
uniform float uPxScale; // 2*tan(fov/2) / viewportHeightPx

void main() {
  vec3 objectNormal = aNormalSmooth;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>

  vec3 transformed = vec3(position);
  #include <skinning_vertex>

  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mv = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0);
  #endif
  vec3 vn = normalMatrix * objectNormal;
  #ifdef USE_INSTANCING
    vn = normalMatrix * mat3(instanceMatrix) * objectNormal;
  #endif
  vn = normalize(vn);
  float viewZ = max(0.0, -mv.z);
  mv.xyz += vn * (uWidthPx * viewZ * uPxScale);
  gl_Position = projectionMatrix * mv;
}
`;

const HULL_FRAG = /* glsl */ `
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}
`;

export interface OutlineOpts {
  /** ink stroke width, device px (default 2.2) */
  inkWidthPx?: number;
  /** gold structural stroke width, device px (default 1.6) */
  goldWidthPx?: number;
  /** include meshes tagged silhouette 'ground' (default false) */
  includeGround?: boolean;
}

export function makeOutlineMaterial(colorHex: number, widthPx: number): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    name: 'gongbi-outline',
    vertexShader: HULL_VERT,
    fragmentShader: HULL_FRAG,
    side: THREE.BackSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uWidthPx: { value: widthPx },
      uPxScale: sharedView.uPxScale,
    },
  });
  // sit behind the base mesh so front faces always win depth fights.
  // NOTE: slope factor must stay 0 — near-grazing hull backfaces have huge
  // depth slope, and any slope-scaled offset shoves the stroke behind the
  // ground plane, deleting it on one side (verified against captures).
  m.polygonOffset = true;
  m.polygonOffsetFactor = 0;
  m.polygonOffsetUnits = 2;
  return m;
}

const GOLD_FAMILIES = new Set(['lacquerRed', 'lacquerBlack', 'gold']);

function wantsGold(mesh: THREE.Mesh): boolean {
  if (mesh.userData.weapon) return true;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const family = (mat?.userData as { family?: string } | undefined)?.family;
  return !!family && GOLD_FAMILIES.has(family);
}

/**
 * Ensure geometry has aNormalSmooth: use the authored attribute if present,
 * else weld positions (1e-4 grid) and average vertex normals so hard-edged
 * hulls stay closed. Runs once per geometry (cached in geometry userData).
 */
function ensureSmoothNormals(geo: THREE.BufferGeometry): void {
  if (geo.getAttribute('aNormalSmooth')) return;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  let nrm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!nrm) {
    geo.computeVertexNormals();
    nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  }
  const count = pos.count;
  const acc = new Map<string, [number, number, number, number[]]>();
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let i = 0; i < count; i++) {
    const k = key(i);
    let e = acc.get(k);
    if (!e) {
      e = [0, 0, 0, []];
      acc.set(k, e);
    }
    e[0] += nrm.getX(i);
    e[1] += nrm.getY(i);
    e[2] += nrm.getZ(i);
    e[3].push(i);
  }
  const out = new Float32Array(count * 3);
  for (const [, [x, y, z, idxs]] of acc) {
    const len = Math.hypot(x, y, z) || 1;
    for (const i of idxs) {
      out[i * 3] = x / len;
      out[i * 3 + 1] = y / len;
      out[i * 3 + 2] = z / len;
    }
  }
  geo.setAttribute('aNormalSmooth', new THREE.BufferAttribute(out, 3));
}

/**
 * Walk `group`, adding an inverted-hull outline to every visible mesh.
 * Returns the created hulls (already parented next to their sources).
 * Safe to call again after new meshes appear — already-hulled meshes are
 * skipped.
 */
export function attachOutlines(group: THREE.Object3D, opts: OutlineOpts = {}): THREE.Mesh[] {
  const inkW = opts.inkWidthPx ?? 2.2;
  const goldW = opts.goldWidthPx ?? 1.6;
  const created: THREE.Mesh[] = [];
  const sources: THREE.Mesh[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData.outlineHull || mesh.userData.outlined) return;
    const tag = mesh.userData.silhouette as string | undefined;
    if (tag === 'hide') return;
    if (tag === 'ground' && !opts.includeGround) return;
    sources.push(mesh);
  });
  for (const src of sources) {
    ensureSmoothNormals(src.geometry);
    const gold = wantsGold(src);
    const mat = makeOutlineMaterial(gold ? OUTLINE_GOLD : OUTLINE_INK, gold ? goldW : inkW);
    let hull: THREE.Mesh;
    if ((src as THREE.SkinnedMesh).isSkinnedMesh) {
      const s = src as THREE.SkinnedMesh;
      const h = new THREE.SkinnedMesh(s.geometry, mat);
      h.bind(s.skeleton, s.bindMatrix);
      h.bindMode = s.bindMode;
      hull = h;
    } else if ((src as THREE.InstancedMesh).isInstancedMesh) {
      const s = src as THREE.InstancedMesh;
      const h = new THREE.InstancedMesh(s.geometry, mat, s.count);
      h.instanceMatrix = s.instanceMatrix; // share the buffer — stays in sync
      hull = h;
    } else {
      hull = new THREE.Mesh(src.geometry, mat);
    }
    hull.name = `${src.name || 'mesh'}-outline`;
    hull.userData.silhouette = 'hide';
    hull.userData.outlineHull = true;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.frustumCulled = src.frustumCulled;
    // child of the source with identity transform → identical matrixWorld
    src.add(hull);
    src.userData.outlined = true;
    created.push(hull);
  }
  return created;
}

/** Remove hulls previously added under `group`. */
export function detachOutlines(group: THREE.Object3D): void {
  const hulls: THREE.Mesh[] = [];
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.userData.outlineHull) hulls.push(o as THREE.Mesh);
  });
  for (const h of hulls) {
    (h.material as THREE.Material).dispose();
    h.removeFromParent();
    if (h.parent) h.parent.userData.outlined = false;
  }
  group.traverse((o) => {
    if (o.userData.outlined) o.userData.outlined = false;
  });
}
