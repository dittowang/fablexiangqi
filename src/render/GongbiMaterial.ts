/**
 * GongbiMaterial v1 — quantized mineral-pigment ramp shading (工笔重彩).
 *
 * Hard 4-band gradient keyed by wrapped N·L against a single world-space
 * key-light direction. Bands are authored per material family in
 * core/palette.ts; shadow bands shift hue toward the pigment's deep wash
 * rather than merely darkening. Uses three's standard vertex chunks so
 * skinning (SkinnedMesh) and instancing (InstancedMesh, instanceColor)
 * work automatically.
 *
 * v1 (render pipeline owner) adds, keeping the v0 public API stable:
 *
 *  - Cascade shadow sampling merged into band selection. The material is
 *    `lights: true` and reads three's own directional shadow maps (fed by
 *    render/shadows.ts CascadeSun — two shadow-casting DirectionalLights
 *    sharing one logical sun). Crucially the shadow term attenuates the
 *    wrapped N·L BEFORE band quantization, so shadowed fragments slide
 *    DOWN THE RAMP into the hue-shifted wash bands (罩染) — never a gray
 *    multiply over the final color. With no shadow-casting lights in the
 *    scene the material compiles the exact v0 path (guarded by
 *    USE_SHADOWMAP / NUM_DIR_LIGHT_SHADOWS), so galleries stay valid.
 *  - Silk-ground weave (绢) inside the two darkest bands only: a
 *    screen-aligned two-direction weave sine + hash grain that lets the
 *    silk ground read through the layered dark washes. Strength =
 *    family.silkInShadow × 0.14. It is part of the material's band
 *    shading, not a screen-space filter.
 *
 *   makeGongbiMaterial(family, opts?) → THREE.ShaderMaterial
 *   setKeyLight(dirWorld)             (global uniform shared by all)
 *   setGongbiTime(t)
 */
import * as THREE from 'three';
import { MaterialFamily, RAMPS, GOLD, SILK } from '../core/palette';
import { hexToRgb01 } from '../core/palette';

/** Global shared uniforms (one key light for the whole scene). */
const shared = {
  uLightDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
  uTime: { value: 0 },
  /** key-light tint — LightRig drives this toward 月白 in the endgame so
   *  units join the scene-wide dusk grade (white during the day) */
  uKeyTint: { value: new THREE.Color(1, 1, 1) },
};

/** scene-wide key tint on every gongbi material (endgame 月白 dusk) */
export function setKeyLightColor(c: THREE.Color): void {
  shared.uKeyTint.value.copy(c);
}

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
#include <shadowmap_pars_vertex>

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
  #include <worldpos_vertex>
  #include <shadowmap_vertex>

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
#include <packing>
#include <color_pars_fragment>
#include <shadowmap_pars_fragment>

uniform vec3 uBands[4];
uniform vec3 uThresholds;   // descending band edges on wrapped N·L
uniform vec3 uLightDir;     // world, surface→light
uniform float uWrap;        // lambert wrap (pigment softness)
uniform float uGoldRim;     // 0..1 rim strength
uniform vec3 uGoldColor;
uniform float uTime;
uniform vec3 uKeyTint;   // scene-wide key tint (endgame dusk)
uniform float uShadowWash;  // how deep a full shadow pushes N·L down the ramp
uniform float uSilkStrength; // silkInShadow * 0.14 (family-authored)
uniform vec3 uSilkColor;    // aged silk ground 绢

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

// hash grain for silk thread irregularity (deterministic, screen-anchored)
float silkHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 n = normalize(vWorldNormal);
  float raw = dot(n, normalize(uLightDir));
  float ndl = clamp((raw + uWrap) / (1.0 + uWrap), 0.0, 1.0);

  // -------------------------------------------------------------------------
  // cascade shadow sampling — BEFORE quantization. A shadowed fragment's
  // wrapped N·L is attenuated so band selection slides down into the
  // hue-shifted wash bands; penumbra fractions land on band edges.
  // Cascade select: prefer the tight near cascade (index 0) where its ortho
  // frustum covers the fragment, blending to the whole-board far cascade
  // (index 1) across a small border band.
  // -------------------------------------------------------------------------
  float shadow = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 1
  {
    DirectionalLightShadow s0 = directionalLightShadows[0];
    DirectionalLightShadow s1 = directionalLightShadows[1];
    float shNear = getShadow(directionalShadowMap[0], s0.shadowMapSize, s0.shadowIntensity,
                             s0.shadowBias, s0.shadowRadius, vDirectionalShadowCoord[0]);
    float shFar  = getShadow(directionalShadowMap[1], s1.shadowMapSize, s1.shadowIntensity,
                             s1.shadowBias, s1.shadowRadius, vDirectionalShadowCoord[1]);
    vec3 c0 = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
    float border = min(min(c0.x, 1.0 - c0.x), min(c0.y, 1.0 - c0.y));
    float nearOk = smoothstep(0.0, 0.06, border) * step(c0.z, 1.0);
    shadow = mix(shFar, shNear, nearOk);
  }
  #elif defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  {
    DirectionalLightShadow s0 = directionalLightShadows[0];
    shadow = getShadow(directionalShadowMap[0], s0.shadowMapSize, s0.shadowIntensity,
                       s0.shadowBias, s0.shadowRadius, vDirectionalShadowCoord[0]);
  }
  #endif
  ndl *= mix(uShadowWash, 1.0, shadow);

  // hard-step band selection — the quantized wash, no interpolation
  vec3 col = uBands[3];
  col = mix(col, uBands[2], step(uThresholds.z, ndl));
  col = mix(col, uBands[1], step(uThresholds.y, ndl));
  col = mix(col, uBands[0], step(uThresholds.x, ndl));

  // -------------------------------------------------------------------------
  // silk ground 绢 showing through the two darkest washes only.
  // Screen-aligned weave: two thread directions (warp/weft sines whose
  // phases wobble against each other) + per-cell hash grain. Reads as the
  // silk support beneath layered 罩染 washes — subtle threads that lighten
  // toward the silk ground, never a screen-space filter on the lit bands.
  // -------------------------------------------------------------------------
  float darkMask = 1.0 - step(uThresholds.y, ndl); // bands 2 + 3
  // weave fades out with camera distance: at the far ranks the per-cell
  // grain minifies into shimmering speckle noise, so the ground reads as a
  // clean wash there and the threads only surface at close range
  float weaveFade = 1.0 - smoothstep(6.0, 12.0, length(cameraPosition - vWorldPos));
  if (darkMask > 0.0 && uSilkStrength > 0.0 && weaveFade > 0.0) {
    vec2 suv = gl_FragCoord.xy * (1.0 / 6.0);
    // thin warp/weft thread RIDGES (not a checker): only the sine crests
    // read, as fine crosshatch lines of ground silk between wash pools
    float warp = smoothstep(0.62, 0.97, sin(suv.x * 3.14159 + 0.55 * sin(suv.y * 0.83)));
    float weft = smoothstep(0.62, 0.97, sin(suv.y * 3.14159 + 0.55 * sin(suv.x * 0.83)));
    float thread = max(warp, weft) * (0.45 + 0.6 * silkHash(floor(suv)));
    // deepest band shows slightly more ground than band 2 (more wash layers
    // have pooled there, thinning over the weave ridges)
    float bandBoost = 1.0 + 0.5 * (1.0 - step(uThresholds.z, ndl));
    col = mix(col, uSilkColor, uSilkStrength * thread * bandBoost * darkMask * weaveFade);
  }

  #ifdef USE_COLOR
    col *= vColor; // instance/vertex tint (pigment chips)
  #endif

  // gold rim — 泥金 contour glow on lacquer/gold families, light-facing side
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 3.0);
  float lightFace = smoothstep(0.15, 0.7, raw * 0.5 + 0.5);
  col = mix(col, uGoldColor, fres * lightFace * uGoldRim * 0.55);

  col *= uKeyTint; // scene-wide key tint (endgame 月白 dusk; white by day)
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export interface GongbiOptions {
  /** allow vertex/instance color tinting (pigment chips) */
  vertexColors?: boolean;
  /** override wrap */
  wrap?: number;
  /** override how deep a full shadow pushes N·L (default 0.24) */
  shadowWash?: number;
}

export function makeGongbiMaterial(
  family: MaterialFamily,
  opts: GongbiOptions = {},
): THREE.ShaderMaterial {
  const ramp = RAMPS[family];
  const bands = ramp.bands.map((h) => new THREE.Color(h));
  // lights:true needs the full lights uniform set; clone it, then overlay our
  // uniforms — shared objects (uLightDir/uTime) stay references, not clones.
  const uniforms: Record<string, THREE.IUniform> = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uLightDir: shared.uLightDir,
    uTime: shared.uTime,
    uKeyTint: shared.uKeyTint,
    uBands: { value: bands },
    uThresholds: { value: new THREE.Vector3(...ramp.thresholds) },
    uWrap: { value: opts.wrap ?? 0.35 },
    uGoldRim: { value: ramp.goldRim },
    uGoldColor: { value: new THREE.Color(GOLD) },
    uShadowWash: { value: opts.shadowWash ?? 0.24 },
    uSilkStrength: { value: ramp.silkInShadow * 0.14 },
    uSilkColor: { value: new THREE.Color(SILK) },
  };
  const mat = new THREE.ShaderMaterial({
    name: `gongbi-${family}`,
    vertexShader: VERT,
    fragmentShader: FRAG,
    vertexColors: !!opts.vertexColors,
    lights: true,
    uniforms,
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
