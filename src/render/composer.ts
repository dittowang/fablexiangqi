/**
 * GongbiPipeline — the frame composer for the gongbi look.
 *
 * Passes per frame:
 *   1. normal+depth prepass — scene rendered with a MeshNormalMaterial
 *      override (skinned meshes keep their pose: three enables skinning per
 *      object) into an RGBA normal target with an attached depth texture.
 *      Outline hulls are hidden here so the Sobel pass never sees them.
 *   2. main color pass — the scene (gongbi materials + inverted hulls +
 *      cascade shadow maps) into an MSAA (4×) color target.
 *   3. edge + composite — fullscreen pass reading normal+depth+color:
 *      Sobel edge = normal discontinuity OR moderate depth discontinuity,
 *      SUPPRESSED where the depth gradient is silhouette-scale — the hull
 *      already inked the silhouette, and the two line systems must never
 *      double up (where they meet, Sobel yields). The edge multiplies a
 *      slightly warm ink over the color buffer; output goes to the canvas
 *      honoring the renderer's pixel ratio.
 *
 * Tunables are exposed on `pipeline.uniforms` (normalThreshold,
 * depthThreshold, suppressScale, edgeStrength) and debug isolation modes
 * via setDebugMode('full' | 'sobel' | 'hull').
 *
 * RENDER TIER (render/tier.ts, latched at boot). Three things vary:
 *
 *  - MSAA samples on the color target (desktop 4, handheld 0 — the inverted
 *    hull already inks every silhouette, so MSAA was only smoothing lines
 *    that are drawn explicitly).
 *  - Prepass scale: the normal+depth target may be smaller than the color
 *    target (handheld 0.5 → a quarter of the prepass fill). The Sobel kernel
 *    walks prepass texels, so `uTexel` follows the PREPASS size, and the
 *    Sobel thresholds are renormalized (see uSobelScale below).
 *  - Sobel on/off: with `sobel: false` the prepass target is never allocated,
 *    the prepass scene render is skipped, and the Sobel block is compiled out
 *    of the composite shader entirely (18 texture fetches gone).
 *
 * Targets are allocated once from the latched tier; setSize only changes
 * their dimensions, never their format or sample count.
 */
import * as THREE from 'three';
import { updateOutlineView } from './outlines';
import { maxPixelRatio, registerRenderStats, tierProfile } from './tier';
import { attachActiveSun } from './shadows';

export type GongbiDebugMode = 'full' | 'sobel' | 'hull';

const COMPOSITE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
#include <common>
#include <packing>

uniform sampler2D tColor;
uniform int uMode;          // 0 full, 1 sobel-only, 2 hull-only (sobel off)

#ifdef SOBEL
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uTexel;        // PREPASS texel size (may be coarser than color)
uniform float uNormalThreshold;
uniform float uDepthThreshold;
uniform float uSuppressScale;
uniform float uEdgeStrength;
// prepass-resolution normalization = 1/prepassScale. Every Sobel term is a
// finite difference over prepass texels, so halving the prepass resolution
// doubles the gradient across any smoothly varying surface; all three
// thresholds scale with it so the mask keeps its world-space shape instead
// of washing whole curved panels in ink. Exactly 1.0 at full res.
uniform float uSobelScale;
uniform vec3 uInkTint;      // multiply tint of the sobel ink (slightly warm)
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uEdgeFar;     // view distance beyond which sobel is muted
#endif

varying vec2 vUv;

#ifdef SOBEL
float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
}
#endif

void main() {
  vec3 color = texture2D(tColor, vUv).rgb;

#ifdef SOBEL
  // 3x3 Sobel over the normal buffer and linearized depth
  vec2 o = uTexel;
  vec3 n00 = texture2D(tNormal, vUv + vec2(-o.x, -o.y)).rgb;
  vec3 n10 = texture2D(tNormal, vUv + vec2(0.0, -o.y)).rgb;
  vec3 n20 = texture2D(tNormal, vUv + vec2(o.x, -o.y)).rgb;
  vec3 n01 = texture2D(tNormal, vUv + vec2(-o.x, 0.0)).rgb;
  vec3 n21 = texture2D(tNormal, vUv + vec2(o.x, 0.0)).rgb;
  vec3 n02 = texture2D(tNormal, vUv + vec2(-o.x, o.y)).rgb;
  vec3 n12 = texture2D(tNormal, vUv + vec2(0.0, o.y)).rgb;
  vec3 n22 = texture2D(tNormal, vUv + vec2(o.x, o.y)).rgb;
  vec3 ngx = (n20 + 2.0 * n21 + n22) - (n00 + 2.0 * n01 + n02);
  vec3 ngy = (n02 + 2.0 * n12 + n22) - (n00 + 2.0 * n10 + n20);
  float nGrad = sqrt(dot(ngx, ngx) + dot(ngy, ngy));

  float d00 = viewDist(vUv + vec2(-o.x, -o.y));
  float d10 = viewDist(vUv + vec2(0.0, -o.y));
  float d20 = viewDist(vUv + vec2(o.x, -o.y));
  float d01 = viewDist(vUv + vec2(-o.x, 0.0));
  float d11 = viewDist(vUv);
  float d21 = viewDist(vUv + vec2(o.x, 0.0));
  float d02 = viewDist(vUv + vec2(-o.x, o.y));
  float d12 = viewDist(vUv + vec2(0.0, o.y));
  float d22 = viewDist(vUv + vec2(o.x, o.y));
  float dgx = (d20 + 2.0 * d21 + d22) - (d00 + 2.0 * d01 + d02);
  float dgy = (d02 + 2.0 * d12 + d22) - (d00 + 2.0 * d10 + d20);
  // relative depth gradient — scale-invariant near and far
  float dRel = sqrt(dgx * dgx + dgy * dgy) / max(0.05, d11);

  float nThr = uNormalThreshold * uSobelScale;
  float dThr = uDepthThreshold * uSobelScale;
  float sThr = uSuppressScale * uSobelScale;
  float nEdge = smoothstep(nThr, nThr * 1.8, nGrad);
  float dEdge = smoothstep(dThr, dThr * 2.2, dRel);
  // silhouette-scale depth jump → the inverted hull already owns this line;
  // Sobel yields so the two systems never double up
  float sil = smoothstep(sThr, sThr * 1.5, dRel);
  // no ink past the play space — the backdrop's slow depth ramp must never
  // read as a crease (uEdgeFar in view-distance world units)
  float farMask = 1.0 - smoothstep(uEdgeFar * 0.75, uEdgeFar, d11);
  float edge = max(nEdge, dEdge) * (1.0 - sil) * farMask * uEdgeStrength;

  if (uMode == 1) {
    // sobel isolation: ink lines on paper (contrast-boosted for reading)
    gl_FragColor = vec4(
      mix(vec3(0.957, 0.941, 0.894), vec3(0.10, 0.08, 0.06), clamp(edge * 1.6, 0.0, 1.0)), 1.0);
    #include <colorspace_fragment>
    return;
  }
  if (uMode == 2) edge = 0.0; // hull isolation: composite without sobel

  vec3 outCol = color * mix(vec3(1.0), uInkTint, edge);
#else
  // no interior-line pass on this tier: the inverted hull is the only line
  // system, and the composite is a straight resolve of the color target
  vec3 outCol = color;
#endif
  gl_FragColor = vec4(outCol, 1.0);
  #include <colorspace_fragment>
}
`;

export class GongbiPipeline {
  readonly uniforms: {
    normalThreshold: THREE.IUniform<number>;
    depthThreshold: THREE.IUniform<number>;
    suppressScale: THREE.IUniform<number>;
    edgeStrength: THREE.IUniform<number>;
  };

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private colorTarget: THREE.WebGLRenderTarget;
  /** null when the tier runs without the interior-line pass */
  private normalTarget: THREE.WebGLRenderTarget | null = null;
  private normalOverride: THREE.MeshNormalMaterial | null = null;
  private compositeMat: THREE.ShaderMaterial;
  private compositeScene: THREE.Scene;
  private compositeCamera: THREE.OrthographicCamera;
  private mode: GongbiDebugMode = 'full';
  private cssW = 2;
  private cssH = 2;
  private dpr = 1;
  /** latched tier settings — never re-read, so target formats never change */
  private readonly msaaSamples: number;
  private readonly prepassScale: number;
  private readonly sobel: boolean;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const profile = tierProfile();
    this.msaaSamples = profile.msaaSamples;
    this.prepassScale = profile.prepassScale;
    this.sobel = profile.sobel;

    // Own the tier's DPR ceiling BEFORE allocating anything: main.ts sizes
    // the renderer from RENDER.maxPixelRatio (a desktop number), and the
    // adaptive governor's first apply() would otherwise force an immediate
    // reallocation of every target on a handheld.
    const ceiling = maxPixelRatio();
    if (renderer.getPixelRatio() > ceiling) {
      const css = renderer.getSize(new THREE.Vector2());
      renderer.setPixelRatio(ceiling);
      renderer.setSize(css.x, css.y, false);
    }

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const dw = Math.max(2, size.x);
    const dh = Math.max(2, size.y);
    this.dpr = renderer.getPixelRatio();
    this.cssW = dw / this.dpr;
    this.cssH = dh / this.dpr;

    this.colorTarget = new THREE.WebGLRenderTarget(dw, dh, {
      samples: this.msaaSamples,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.colorTarget.texture.colorSpace = THREE.SRGBColorSpace;

    const pw = Math.max(2, Math.round(dw * this.prepassScale));
    const ph = Math.max(2, Math.round(dh * this.prepassScale));
    let depthTex: THREE.DepthTexture | null = null;
    if (this.sobel) {
      depthTex = new THREE.DepthTexture(pw, ph, THREE.UnsignedIntType);
      depthTex.format = THREE.DepthFormat;
      this.normalTarget = new THREE.WebGLRenderTarget(pw, ph, {
        depthBuffer: true,
        stencilBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthTexture: depthTex,
      });
      this.normalTarget.texture.colorSpace = THREE.NoColorSpace;
      this.normalOverride = new THREE.MeshNormalMaterial();
    }

    this.uniforms = {
      normalThreshold: { value: 0.45 },
      depthThreshold: { value: 0.02 },
      suppressScale: { value: 0.055 },
      edgeStrength: { value: 1.0 },
    };

    this.compositeMat = new THREE.ShaderMaterial({
      name: 'gongbi-composite',
      vertexShader: COMPOSITE_VERT,
      fragmentShader: COMPOSITE_FRAG,
      defines: this.sobel ? { SOBEL: '1' } : {},
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.colorTarget.texture },
        tNormal: { value: this.normalTarget?.texture ?? null },
        tDepth: { value: depthTex },
        uTexel: { value: new THREE.Vector2(1 / pw, 1 / ph) },
        uSobelScale: { value: this.sobelScaleFor() },
        uNormalThreshold: this.uniforms.normalThreshold,
        uDepthThreshold: this.uniforms.depthThreshold,
        uSuppressScale: this.uniforms.suppressScale,
        uEdgeStrength: this.uniforms.edgeStrength,
        uInkTint: { value: new THREE.Color(0.32, 0.26, 0.2) }, // warm ink multiply
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uEdgeFar: { value: 34 }, // board diag ~14 + max orbit 22 headroom
        uMode: { value: 0 },
      },
    });

    registerRenderStats({
      composer: () => ({
        colorPx: this.colorTarget.width * this.colorTarget.height,
        msaaSamples: this.msaaSamples,
        prepassPx: this.normalTarget ? this.normalTarget.width * this.normalTarget.height : 0,
        canvasPx: Math.round(this.cssW * this.dpr) * Math.round(this.cssH * this.dpr),
        dpr: this.dpr,
        scenePasses: this.normalTarget ? 2 : 1,
        meshes: this.countMeshes(),
        // the pose the pipeline is actually rendering with — an A/B of two
        // tiers is only valid if this is identical in both
        camera: {
          x: +this.camera.position.x.toFixed(4),
          y: +this.camera.position.y.toFixed(4),
          z: +this.camera.position.z.toFixed(4),
          fov: this.camera.fov,
          aspect: +this.camera.aspect.toFixed(6),
        },
      }),
      // shadow-rig verification: the play scene has no casters (see
      // shadows.ts attachActiveSun), so a capture has to opt them in
      attachShadows: () => attachActiveSun(this.scene),
    });
    this.compositeScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.compositeMat);
    quad.frustumCulled = false;
    this.compositeScene.add(quad);
    this.compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setDebugMode(mode: GongbiDebugMode): void {
    this.mode = mode;
    this.compositeMat.uniforms.uMode.value = mode === 'sobel' ? 1 : mode === 'hull' ? 2 : 0;
  }

  getDebugMode(): GongbiDebugMode {
    return this.mode;
  }

  /**
   * Sobel threshold normalization. Every Sobel term is a finite difference
   * over prepass texels, so halving the prepass resolution doubles the
   * gradient across any smoothly varying surface: ALL THREE thresholds must
   * scale by exactly 1/prepassScale to keep the same world-space mask.
   *
   * It must be exactly 1/prepassScale and nothing else. An earlier version
   * normalized against a fixed desktop reference height instead; that
   * over-scaled `suppressScale`, which stopped the silhouette-scale depth
   * jumps from being suppressed, so the Sobel re-inked every contour the
   * hull already owned — a fat muddy smear along every silhouette, verified
   * by capture. Where they'd double, Sobel yields; the suppression threshold
   * is what enforces that, and it is only meaningful at the prepass's own
   * scale.
   *
   * Exactly 1.0 on desktop (prepassScale 1), and a multiply by 1.0 is
   * bit-exact, so the desktop composite is numerically unchanged.
   */
  private sobelScaleFor(): number {
    return 1 / this.prepassScale;
  }

  /**
   * Scene mesh census for cost reporting: how many visible meshes there are,
   * how many of those are inverted hulls (the outline system's draw-call
   * surcharge in the color pass), and how many actually cast shadows (a
   * cascade with no casters costs its clears and its per-fragment samples
   * while producing nothing). Debug only — traverses the scene.
   */
  private countMeshes(): { visible: number; hull: number; caster: number } {
    let visible = 0;
    let hull = 0;
    let caster = 0;
    this.scene.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh || !o.visible) return;
      visible++;
      if (o.userData.outlineHull) hull++;
      if ((o as THREE.Mesh).castShadow) caster++;
    });
    return { visible, hull, caster };
  }

  /** Resize both targets and every resolution-derived uniform. */
  private resizeTargets(dw: number, dh: number): void {
    this.colorTarget.setSize(dw, dh);
    const pw = Math.max(2, Math.round(dw * this.prepassScale));
    const ph = Math.max(2, Math.round(dh * this.prepassScale));
    this.normalTarget?.setSize(pw, ph);
    (this.compositeMat.uniforms.uTexel.value as THREE.Vector2).set(1 / pw, 1 / ph);
  }

  /** w/h in CSS px; dpr multiplies into the device-pixel target sizes. */
  setSize(w: number, h: number, dpr: number): void {
    const clamped = Math.min(dpr, maxPixelRatio());
    this.cssW = w;
    this.cssH = h;
    this.dpr = clamped;
    this.renderer.setPixelRatio(clamped);
    this.renderer.setSize(w, h, false);
    this.resizeTargets(Math.max(2, Math.round(w * clamped)), Math.max(2, Math.round(h * clamped)));
  }

  render(_dt: number): void {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (size.x !== this.colorTarget.width || size.y !== this.colorTarget.height) {
      // follow external renderer resizes (main.ts owns the canvas size)
      this.dpr = r.getPixelRatio();
      this.cssW = size.x / this.dpr;
      this.cssH = size.y / this.dpr;
      this.resizeTargets(size.x, size.y);
    }
    updateOutlineView(this.camera, size.y);
    this.compositeMat.uniforms.uCameraNear.value = this.camera.near;
    this.compositeMat.uniforms.uCameraFar.value = this.camera.far;

    // collect hulls; they are invisible for the prepass (and for the
    // sobel-isolation color pass) so the two line systems stay separable
    const hulls: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.userData.outlineHull && o.visible) hulls.push(o);
    });

    const prevBackground = this.scene.background;
    const prevOverride = this.scene.overrideMaterial;
    const prevTarget = r.getRenderTarget();
    const prevAutoClear = r.autoClear;
    r.autoClear = true;

    // --- 1. normal + depth prepass (skipped entirely on a tier without the
    // interior-line pass: this is a WHOLE extra scene render) ---
    if (this.normalTarget) {
      for (const h of hulls) h.visible = false;
      this.scene.background = null;
      this.scene.overrideMaterial = this.normalOverride;
      r.setRenderTarget(this.normalTarget);
      r.setClearColor(0x8080ff, 1); // "flat facing-camera" normal, far depth
      r.clear();
      r.render(this.scene, this.camera);
      this.scene.overrideMaterial = prevOverride;
      this.scene.background = prevBackground;
    }

    // --- 2. color pass (MSAA) ---
    if (this.mode !== 'sobel') for (const h of hulls) h.visible = true;
    r.setRenderTarget(this.colorTarget);
    r.render(this.scene, this.camera);
    for (const h of hulls) h.visible = true;

    // --- 3. edge + composite to canvas ---
    r.setRenderTarget(null);
    r.render(this.compositeScene, this.compositeCamera);
    r.setRenderTarget(prevTarget);
    r.autoClear = prevAutoClear;
  }

  dispose(): void {
    this.colorTarget.dispose();
    this.normalTarget?.dispose();
    this.normalOverride?.dispose();
    this.compositeMat.dispose();
  }
}
