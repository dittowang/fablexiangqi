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
 */
import * as THREE from 'three';
import { updateOutlineView } from './outlines';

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
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNormalThreshold;
uniform float uDepthThreshold;
uniform float uSuppressScale;
uniform float uEdgeStrength;
uniform vec3 uInkTint;      // multiply tint of the sobel ink (slightly warm)
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uEdgeFar;     // view distance beyond which sobel is muted
uniform int uMode;          // 0 full, 1 sobel-only, 2 hull-only (sobel off)

varying vec2 vUv;

float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return -perspectiveDepthToViewZ(d, uCameraNear, uCameraFar);
}

void main() {
  vec3 color = texture2D(tColor, vUv).rgb;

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

  float nEdge = smoothstep(uNormalThreshold, uNormalThreshold * 1.8, nGrad);
  float dEdge = smoothstep(uDepthThreshold, uDepthThreshold * 2.2, dRel);
  // silhouette-scale depth jump → the inverted hull already owns this line;
  // Sobel yields so the two systems never double up
  float sil = smoothstep(uSuppressScale, uSuppressScale * 1.5, dRel);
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
  private normalTarget: THREE.WebGLRenderTarget;
  private normalOverride: THREE.MeshNormalMaterial;
  private compositeMat: THREE.ShaderMaterial;
  private compositeScene: THREE.Scene;
  private compositeCamera: THREE.OrthographicCamera;
  private mode: GongbiDebugMode = 'full';
  private cssW = 2;
  private cssH = 2;
  private dpr = 1;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const dw = Math.max(2, size.x);
    const dh = Math.max(2, size.y);
    this.dpr = renderer.getPixelRatio();
    this.cssW = dw / this.dpr;
    this.cssH = dh / this.dpr;

    this.colorTarget = new THREE.WebGLRenderTarget(dw, dh, {
      samples: 4,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.colorTarget.texture.colorSpace = THREE.SRGBColorSpace;

    const depthTex = new THREE.DepthTexture(dw, dh, THREE.UnsignedIntType);
    depthTex.format = THREE.DepthFormat;
    this.normalTarget = new THREE.WebGLRenderTarget(dw, dh, {
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: depthTex,
    });
    this.normalTarget.texture.colorSpace = THREE.NoColorSpace;

    this.normalOverride = new THREE.MeshNormalMaterial();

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
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.colorTarget.texture },
        tNormal: { value: this.normalTarget.texture },
        tDepth: { value: depthTex },
        uTexel: { value: new THREE.Vector2(1 / dw, 1 / dh) },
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

  /** w/h in CSS px; dpr multiplies into the device-pixel target sizes. */
  setSize(w: number, h: number, dpr: number): void {
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const dw = Math.max(2, Math.round(w * dpr));
    const dh = Math.max(2, Math.round(h * dpr));
    this.colorTarget.setSize(dw, dh);
    this.normalTarget.setSize(dw, dh);
    (this.compositeMat.uniforms.uTexel.value as THREE.Vector2).set(1 / dw, 1 / dh);
  }

  render(_dt: number): void {
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (size.x !== this.colorTarget.width || size.y !== this.colorTarget.height) {
      // follow external renderer resizes (main.ts owns the canvas size)
      this.colorTarget.setSize(size.x, size.y);
      this.normalTarget.setSize(size.x, size.y);
      (this.compositeMat.uniforms.uTexel.value as THREE.Vector2).set(1 / size.x, 1 / size.y);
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

    // --- 1. normal + depth prepass ---
    for (const h of hulls) h.visible = false;
    this.scene.background = null;
    this.scene.overrideMaterial = this.normalOverride;
    r.setRenderTarget(this.normalTarget);
    r.setClearColor(0x8080ff, 1); // "flat facing-camera" normal, far depth
    r.clear();
    r.render(this.scene, this.camera);
    this.scene.overrideMaterial = prevOverride;
    this.scene.background = prevBackground;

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
    this.normalTarget.dispose();
    this.normalOverride.dispose();
    this.compositeMat.dispose();
  }
}
