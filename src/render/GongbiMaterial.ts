/**
 * GongbiMaterial v0 — quantized mineral-pigment ramp shading (工笔重彩).
 *
 * Hard 4-band gradient keyed by wrapped N·L against a single world-space
 * key-light direction. Bands are authored per material family in
 * core/palette.ts; shadow bands shift hue toward the pigment's deep wash
 * rather than merely darkening. Uses three's standard vertex chunks so
 * skinning (SkinnedMesh) and instancing (InstancedMesh, instanceColor)
 * work automatically.
 *
 * v0 scope: bands + gold rim. The render pipeline owner extends this file
 * with: cascade shadow sampling merged into band selection, silk-weave
 * pattern inside shadow bands, and any prepass hooks — keeping this
 * public API stable:
 *
 *   makeGongbiMaterial(family, opts?) → THREE.ShaderMaterial
 *   setKeyLight(dirWorld)             (global uniform shared by all)
 */
import * as THREE from 'three';
import { MaterialFamily, RAMPS, GOLD, hexToRgb01 } from '../core/palette';

/** Global shared uniforms (one key light for the whole scene). */
const shared = {
  uLightDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
  uTime: { value: 0 },
};

export function setKeyLight(dir: THREE.Vector3): void {
  shared.uLightDir.value.copy(dir).normalize();
}

export function setGongbiTime(t: number): void {
  shared.uTime.value = t;
}

const VERT = /* glsl */ `
#include <common>
#include <color_pars_vertex>
#include <skinning_pars_vertex>

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  #include <color_vertex>

  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>

  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>

  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
  #ifdef USE_INSTANCING
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
  #endif
  vec4 wp = modelMatrix * vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  #endif
  vWorldPos = wp.xyz;
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <color_pars_fragment>

uniform vec3 uBands[4];
uniform vec3 uThresholds;   // descending band edges on wrapped N·L
uniform vec3 uLightDir;     // world, surface→light
uniform float uWrap;        // lambert wrap (pigment softness)
uniform float uGoldRim;     // 0..1 rim strength
uniform vec3 uGoldColor;
uniform float uTime;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec3 n = normalize(vWorldNormal);
  float raw = dot(n, normalize(uLightDir));
  float ndl = clamp((raw + uWrap) / (1.0 + uWrap), 0.0, 1.0);

  // hard-step band selection — the quantized wash, no interpolation
  vec3 col = uBands[3];
  col = mix(col, uBands[2], step(uThresholds.z, ndl));
  col = mix(col, uBands[1], step(uThresholds.y, ndl));
  col = mix(col, uBands[0], step(uThresholds.x, ndl));

  #ifdef USE_COLOR
    col *= vColor; // instance/vertex tint (pigment chips)
  #endif

  // gold rim — 泥金 contour glow on lacquer/gold families, light-facing side
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.0);
  float lightFace = smoothstep(0.15, 0.7, raw * 0.5 + 0.5);
  col = mix(col, uGoldColor, fres * lightFace * uGoldRim * 0.55);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export interface GongbiOptions {
  /** allow vertex/instance color tinting (pigment chips) */
  vertexColors?: boolean;
  /** override wrap */
  wrap?: number;
}

export function makeGongbiMaterial(
  family: MaterialFamily,
  opts: GongbiOptions = {},
): THREE.ShaderMaterial {
  const ramp = RAMPS[family];
  const bands = ramp.bands.map((h) => new THREE.Color(h));
  const mat = new THREE.ShaderMaterial({
    name: `gongbi-${family}`,
    vertexShader: VERT,
    fragmentShader: FRAG,
    vertexColors: !!opts.vertexColors,
    uniforms: {
      uLightDir: shared.uLightDir,
      uTime: shared.uTime,
      uBands: { value: bands },
      uThresholds: { value: new THREE.Vector3(...ramp.thresholds) },
      uWrap: { value: opts.wrap ?? 0.35 },
      uGoldRim: { value: ramp.goldRim },
      uGoldColor: { value: new THREE.Color(GOLD) },
    },
  });
  mat.userData.family = family;
  return mat;
}

/** Flat unlit single-color material (silhouette mode, masks). */
export function makeFlatMaterial(hex: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: hex });
  m.toneMapped = false;
  return m;
}

export { hexToRgb01 };
