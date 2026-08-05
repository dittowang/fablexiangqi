/**
 * UnitAssembler — collects part geometries (authored in unit rest space),
 * binds them to bones (rigid or capsule-organic), merges per material
 * family, and produces SkinnedMeshes sharing one Skeleton per unit.
 *
 * Every produced mesh: gongbi family material, aNormalSmooth attribute,
 * userData.silhouette = 'unit'.
 */
import * as THREE from 'three';
import type { MaterialFamily } from '../core/palette';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import { computeRest } from './rig';
import { bindOrganic, capsulesFor, rigidBind, type BoneCapsule } from './skin';
import { computeSmoothNormals, mergeGeos, prep } from './parts/common';

// shared material cache — one gongbi material per family for all units
const matCache = new Map<MaterialFamily, THREE.ShaderMaterial>();
export function familyMat(f: MaterialFamily): THREE.ShaderMaterial {
  let m = matCache.get(f);
  if (!m) {
    m = makeGongbiMaterial(f);
    matCache.set(f, m);
  }
  return m;
}

/** Anything that accepts rigid part geometry (UnitAssembler or a wrapper). */
export interface RigidSink {
  rigid(family: MaterialFamily, geo: THREE.BufferGeometry, bone: THREE.Bone): void;
}

export class UnitAssembler implements RigidSink {
  private byFamily = new Map<MaterialFamily, THREE.BufferGeometry[]>();
  private boneIdx = new Map<THREE.Bone, number>();
  readonly boneList: THREE.Bone[];

  constructor(boneList: THREE.Bone[]) {
    this.boneList = boneList;
    boneList.forEach((b, i) => this.boneIdx.set(b, i));
  }

  index(bone: THREE.Bone): number {
    const i = this.boneIdx.get(bone);
    if (i === undefined) throw new Error(`bone not in skeleton: ${bone.name}`);
    return i;
  }

  private push(family: MaterialFamily, geo: THREE.BufferGeometry): void {
    let arr = this.byFamily.get(family);
    if (!arr) {
      arr = [];
      this.byFamily.set(family, arr);
    }
    arr.push(geo);
  }

  /** Rigidly bind `geo` (unit rest space) to a bone. */
  rigid(family: MaterialFamily, geo: THREE.BufferGeometry, bone: THREE.Bone): void {
    const g = prep(geo);
    rigidBind(g, this.index(bone));
    this.push(family, g);
  }

  /**
   * Organically bind `geo` to capsules derived from `radii`
   * (record keyed by bone name suffix — matched against bone.name endsWith).
   */
  organic(
    family: MaterialFamily,
    geo: THREE.BufferGeometry,
    bones: Record<string, THREE.Bone>,
    radii: Record<string, number>,
  ): void {
    const g = prep(geo);
    const caps: BoneCapsule[] = [];
    for (const [name, r] of Object.entries(radii)) {
      const bone = bones[name];
      if (!bone) throw new Error(`organic: no bone ${name}`);
      const sub = capsulesFor([bone], { [name]: r }, () => name);
      if (sub.length) caps.push({ ...sub[0], index: this.index(bone) });
    }
    bindOrganic(g, caps);
    this.push(family, g);
  }

  /**
   * Finalize: creates the Skeleton (bind inverses from rest matrices, so
   * scene state never matters), one SkinnedMesh per family, adds
   * aNormalSmooth, tags silhouette, adds meshes to `root`.
   */
  build(root: THREE.Group, boneRoots: THREE.Object3D[]): { skeleton: THREE.Skeleton; meshes: THREE.SkinnedMesh[] } {
    const rest = computeRest(boneRoots);
    const inverses = this.boneList.map((b) => {
      const m = rest.get(b);
      if (!m) throw new Error(`rest matrix missing for ${b.name} — bone not under boneRoots`);
      return m.clone().invert();
    });
    const skeleton = new THREE.Skeleton(this.boneList, inverses);
    const meshes: THREE.SkinnedMesh[] = [];
    for (const [family, geos] of this.byFamily) {
      const merged = mergeGeos(geos);
      computeSmoothNormals(merged);
      merged.computeBoundingSphere();
      const mesh = new THREE.SkinnedMesh(merged, familyMat(family));
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false; // pose/anim moves verts; unit root culling is enough
      mesh.userData.silhouette = 'unit';
      mesh.name = `unit-${family}`;
      root.add(mesh);
      meshes.push(mesh);
    }
    return { skeleton, meshes };
  }
}
