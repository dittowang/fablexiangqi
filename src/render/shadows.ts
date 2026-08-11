/**
 * CascadeSun — hand-rolled 2-cascade directional shadow rig.
 *
 * Two shadow-casting DirectionalLights share one logical sun direction:
 *
 *  - light1 / NEAR cascade: a tight ~7-unit ortho box that follows the
 *    camera target (clamped to the board rectangle) — crisp contact
 *    shadows where the player is looking.
 *  - light2 / FAR cascade: a fixed ~16-unit box covering the whole board.
 *
 * GongbiMaterial samples both maps through three's own shadow machinery
 * (`lights: true` + shadowmap chunks) and self-selects per fragment: near
 * cascade wherever its frustum covers the fragment, blending to the far
 * cascade across a small border band (see GongbiMaterial FRAG).
 *
 * Cascade indexing: three assigns directional shadow slots in scene
 * traversal order among shadow-casting lights (stable sort by castShadow
 * only). CascadeSun adds light1 before light2 inside its own group, so
 * slot 0 = near, slot 1 = far. Verified against captured frames.
 *
 * The rig also drives setKeyLight so band shading and shadowing always
 * agree on the sun direction.
 *
 * RENDER TIER (render/tier.ts, latched at boot). On `cascades: 1` the rig
 * collapses to a SINGLE whole-board cascade (light1 takes the far extent,
 * light2 is never created): at phone framing the board already fits inside
 * one cascade's footprint, and each extra cascade costs a full caster pass
 * over every shadow-casting mesh in the scene, every frame. GongbiMaterial
 * already compiles a single-cascade path (`NUM_DIR_LIGHT_SHADOWS > 0`).
 * `normalBias` is derived from the cascade's world texel size there, since
 * the desktop values were hand-tuned for 2048-texel maps at their own
 * extents and do not transfer to a coarser map.
 */
import * as THREE from 'three';
import { setKeyLight } from './GongbiMaterial';
import { registerRenderStats, tierProfile } from './tier';

const NEAR_EXTENT = 7; // world units, near cascade ortho box edge
const FAR_EXTENT = 20; // covers the board footprint even under a low sun
// (the 9x10 grid + margins projects up to ~13.4 diagonally; a 20°-elevation
// sun stretches receiver+caster coverage past 16 — verified by capture)
const SUN_DISTANCE = 20; // light position offset along sun dir

// board rectangle the near cascade center is clamped to
const BOARD_CLAMP_X = 4.9;
const BOARD_CLAMP_Z = 5.4;

/**
 * Module-level active-sun adapter: scene/environment.ts LightRig probes
 * this module for `setSunDirection` so phase changes drive the cascades
 * without a hard dependency. main.ts registers the live instance.
 */
let activeSun: CascadeSun | null = null;
export function registerActiveSun(sun: CascadeSun): void {
  activeSun = sun;
}
export function setSunDirection(d: THREE.Vector3): void {
  activeSun?.setDirection(d);
}

/**
 * Verification hook: turn on cast/receive for every mesh under `root` on the
 * ACTIVE sun. Returns false if no sun is registered.
 *
 * NOTE for whoever owns main.ts: the shipped game never calls `attach()` at
 * all, so no mesh in the play scene has `castShadow` — the cascades render
 * empty maps every frame while every gongbi fragment still pays the shadow
 * lookups. This hook exists so the cascade rig can be verified by capture
 * (`__fx.debug.render.attachShadows()`) independently of that gap.
 */
export function attachActiveSun(root: THREE.Object3D): boolean {
  if (!activeSun) return false;
  activeSun.attach(root);
  return true;
}

export class CascadeSun {
  readonly group = new THREE.Group();
  /** near cascade — or, on a single-cascade tier, the ONE whole-board map */
  readonly light1: THREE.DirectionalLight;
  /** far cascade; null on a single-cascade tier */
  readonly light2: THREE.DirectionalLight | null;
  private readonly dir = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
  private readonly mapSize: number;
  private readonly nearExtent: number;

  constructor(renderer?: THREE.WebGLRenderer) {
    this.group.name = 'cascadeSun';
    const profile = tierProfile();
    this.mapSize = profile.shadowMapSize;
    const single = profile.cascades < 2;
    this.nearExtent = single ? FAR_EXTENT : NEAR_EXTENT;

    const makeLight = (extent: number, mapSize: number, bias: number, normalBias: number) => {
      const l = new THREE.DirectionalLight(0xffffff, 1);
      l.castShadow = true;
      const cam = l.shadow.camera;
      cam.left = -extent / 2;
      cam.right = extent / 2;
      cam.top = extent / 2;
      cam.bottom = -extent / 2;
      cam.near = 0.5;
      cam.far = SUN_DISTANCE * 2.2;
      l.shadow.mapSize.set(mapSize, mapSize);
      l.shadow.bias = bias;
      l.shadow.normalBias = normalBias;
      l.shadow.radius = 1.2; // slight PCF softening — wash edge, not razor
      return l;
    };

    // bias tuned against captures: faceted lathe geometry must show zero
    // acne, and plinth contact shadows must stay attached (no peter-panning)
    if (single) {
      // one whole-board cascade. normalBias scales with the world size of a
      // shadow texel — ~3 texels, which is what the desktop far cascade's
      // hand-tuned 0.03 works out to at 20/2048.
      this.light1 = makeLight(FAR_EXTENT, this.mapSize, -0.0002, (3 * FAR_EXTENT) / this.mapSize);
      this.light2 = null;
      this.group.add(this.light1, this.light1.target);
    } else {
      this.light1 = makeLight(NEAR_EXTENT, this.mapSize, -0.0002, 0.015);
      this.light2 = makeLight(FAR_EXTENT, this.mapSize, -0.0002, 0.03);
      // order matters: near first → directional shadow slot 0
      this.group.add(this.light1, this.light1.target);
      this.group.add(this.light2, this.light2.target);
    }

    if (renderer) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
    }

    registerRenderStats({
      shadows: () => ({
        mapSize: this.mapSize,
        cascades: this.light2 ? 2 : 1,
        shadowTexels: this.mapSize * this.mapSize * (this.light2 ? 2 : 1),
      }),
    });

    this.setDirection(this.dir);
    this.update(new THREE.Vector3(0, 0, 0));
  }

  /** Set the logical sun direction (surface → light, world). */
  setDirection(v3: THREE.Vector3): void {
    this.dir.copy(v3).normalize();
    setKeyLight(this.dir);
    // the board-fixed cascade: light2 when there are two, light1 when it is
    // the only one (it covers the whole board and never follows the camera)
    this.place(this.light2 ?? this.light1, new THREE.Vector3(0, 0, 0));
  }

  /**
   * Per-frame: recenters the near cascade on the camera target, clamped to
   * the board rectangle. Far cascade stays board-fixed. On a single-cascade
   * tier the one map already covers the whole board, so it stays put.
   */
  update(cameraTargetWorld: THREE.Vector3): void {
    if (!this.light2) return;
    const c = new THREE.Vector3(
      THREE.MathUtils.clamp(cameraTargetWorld.x, -BOARD_CLAMP_X, BOARD_CLAMP_X),
      0,
      THREE.MathUtils.clamp(cameraTargetWorld.z, -BOARD_CLAMP_Z, BOARD_CLAMP_Z),
    );
    // snap the near-cascade center to shadow-texel increments so the map
    // doesn't shimmer as the camera target drifts
    const texel = this.nearExtent / this.mapSize;
    c.x = Math.round(c.x / texel) * texel;
    c.z = Math.round(c.z / texel) * texel;
    this.place(this.light1, c);
  }

  private place(light: THREE.DirectionalLight, center: THREE.Vector3): void {
    light.position.copy(center).addScaledVector(this.dir, SUN_DISTANCE);
    light.target.position.copy(center);
    light.target.updateMatrixWorld();
  }

  /**
   * Make every current mesh under `root` participate in shadowing and force
   * a program rebuild (USE_SHADOWMAP appears once shadow-casting lights
   * exist). Meshes tagged silhouette 'hide' (outline hulls, masks) never
   * cast; 'ground' receives but does not cast onto itself from below.
   */
  attach(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const tag = mesh.userData.silhouette as string | undefined;
      if (tag === 'hide') {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        return;
      }
      mesh.castShadow = tag !== 'ground';
      mesh.receiveShadow = true;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) m.needsUpdate = true;
    });
  }

  dispose(): void {
    this.light1.shadow.dispose();
    this.light2?.shadow.dispose();
    this.group.removeFromParent();
  }
}
