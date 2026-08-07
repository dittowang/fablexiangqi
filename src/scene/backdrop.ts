/**
 * Backdrop — the painted world beyond the table. A hard-banded silk-sky
 * dome (pale silk high, malachite mist low, warm wash at the horizon),
 * three receding ridgelines of authored mountain silhouettes bent into an
 * arc around the scene (azurite value ladder per 千里江山 — peaks deep,
 * bases dissolving into mist; far ridges lighter), a slowly drifting mist
 * band, and a quiet banded ground wash the table stands on.
 *
 * All materials are documented gongbi-language flat banded shaders (no
 * PBR, no lights). Everything tags userData.silhouette = 'hide' so
 * silhouette mode reads units against clean paper.
 */
import * as THREE from 'three';
import {
  AZURITE,
  AZURITE_DEEP,
  AZURITE_PALE,
  BACKDROP_BOTTOM,
  BACKDROP_TOP,
} from '../core/palette';

const V3 = (h: number): THREE.Color => new THREE.Color(h);

// ---------------------------------------------------------------------------
// sky
// ---------------------------------------------------------------------------
const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p;
}
`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uTop;      // pale silk
uniform vec3 uBottom;   // malachite mist
uniform vec3 uWarm;     // horizon wash
uniform float uDim;
uniform float uCool;
varying vec3 vDir;

// banded wash with FEATHERED edges: still reads as flat layered washes,
// but the band boundaries blur like wet 罩染 edges instead of printing
// hard arcs across the horizon where the dome curves through a band
float softBand(float e, float t) {
  return smoothstep(e - 0.055, e + 0.055, t);
}

void main() {
  float t = clamp(vDir.y * 1.7 + 0.06, 0.0, 1.0);
  // six wash layers, soft-edged quantization
  float q = 0.0;
  q += softBand(1.0 / 6.0, t);
  q += softBand(2.0 / 6.0, t);
  q += softBand(3.0 / 6.0, t);
  q += softBand(4.0 / 6.0, t);
  q += softBand(5.0 / 6.0, t);
  vec3 col = mix(uBottom, uTop, q / 5.0);
  // warm vignette toward the horizon (two feathered warm washes)
  col = mix(mix(uWarm, col, 0.45), col, softBand(1.0 / 6.0, t));
  col = mix(mix(uWarm, col, 0.78), col, softBand(2.0 / 6.0, t));
  col *= 1.0 - uDim * 0.30;
  col = mix(col, col * vec3(0.82, 0.88, 1.04), uCool * 0.55);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// mountain ridges — banded azurite gradient by relative height
// ---------------------------------------------------------------------------
const RIDGE_VERT = /* glsl */ `
attribute float aRel;
varying float vRel;
void main() {
  vRel = aRel;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const RIDGE_FRAG = /* glsl */ `
uniform vec3 uLow;   // base, dissolving into mist
uniform vec3 uHigh;  // peak mineral pigment
uniform float uDim;
uniform float uCool;
varying float vRel;
void main() {
  // mountains carry the mineral pigment; only the lowest fringe dissolves
  // into mist (千里江山 — peaks saturated, bases veiled)
  float b = 0.30;
  b = mix(b, 0.62, step(0.15, vRel));
  b = mix(b, 0.85, step(0.42, vRel));
  b = mix(b, 1.0, step(0.72, vRel));
  vec3 col = mix(uLow, uHigh, b);
  col *= 1.0 - uDim * 0.28;
  col = mix(col, col * vec3(0.86, 0.90, 1.05), uCool * 0.5);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// mist band — transparent drifting wash
// ---------------------------------------------------------------------------
const MIST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const MIST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uDensity;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float x = vUv.x * 6.2831853;
  float drift = 0.55
    + 0.28 * sin(x * 3.0 + uTime * 0.05)
    + 0.17 * sin(x * 7.0 - uTime * 0.031 + 1.7);
  float vert = smoothstep(0.02, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 0.98, vUv.y));
  float a = clamp(drift, 0.0, 1.0) * vert * uDensity;
  gl_FragColor = vec4(uColor, a * 0.55);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// ground wash — quiet radial bands
// ---------------------------------------------------------------------------
const FLOOR_VERT = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FLOOR_FRAG = /* glsl */ `
uniform vec3 uNear;
uniform vec3 uMid;
uniform vec3 uFar;
uniform float uDim;
uniform float uCool;
varying vec3 vPos;
void main() {
  float r = length(vPos.xz);
  vec3 col = uNear;                                // quiet shadowed silk floor
  col = mix(col, uMid, step(20.0, r));
  col = mix(col, uFar, step(40.0, r));
  col *= 1.0 - uDim * 0.30;
  col = mix(col, col * vec3(0.86, 0.90, 1.05), uCool * 0.5);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

/** authored ridge silhouette profiles (relative peak heights 0..1) */
const PROFILES: number[][] = [
  // far — broad, high, calm rhythm
  [0.1, 0.34, 0.82, 0.5, 1.0, 0.62, 0.36, 0.78, 0.44, 0.66, 0.25, 0.12],
  // mid — sharper, syncopated
  [0.05, 0.55, 0.24, 0.9, 0.4, 0.62, 1.0, 0.35, 0.72, 0.2, 0.5, 0.08],
  // near — low rolling foothills
  [0.12, 0.42, 0.2, 0.62, 0.35, 1.0, 0.45, 0.28, 0.55, 0.18, 0.38, 0.1],
];

function sampleProfile(pts: number[], t: number): number {
  const n = pts.length - 1;
  const f = Math.min(n - 1e-6, Math.max(0, t * n));
  const i = Math.floor(f);
  const u = f - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[Math.min(n, i + 1)];
  const p3 = pts[Math.min(n, i + 2)];
  const u2 = u * u;
  const u3 = u2 * u;
  return Math.max(
    0,
    0.5 *
      (2 * p1 +
        (-p0 + p2) * u +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * u3),
  );
}

function makeRidgeGeometry(
  profile: number[],
  radius: number,
  height: number,
  azCenter: number,
  azSpan: number,
  baseY: number,
): THREE.BufferGeometry {
  const N = 160;
  const pos = new Float32Array((N + 1) * 2 * 3);
  const rel = new Float32Array((N + 1) * 2);
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const az = azCenter - azSpan / 2 + t * azSpan;
    // taper the ridge ends into the ground
    const taper = Math.min(1, Math.min(t, 1 - t) * 8);
    const h = baseY + sampleProfile(profile, t) * height * taper;
    const x = Math.sin(az) * radius;
    const z = Math.cos(az) * radius;
    const top = i * 2;
    const bot = i * 2 + 1;
    pos[top * 3] = x;
    pos[top * 3 + 1] = h;
    pos[top * 3 + 2] = z;
    pos[bot * 3] = x;
    pos[bot * 3 + 1] = baseY - 2;
    pos[bot * 3 + 2] = z;
    rel[top] = (h - baseY) / height;
    rel[bot] = 0;
    if (i < N) idx.push(top, bot, top + 2, bot, bot + 2, top + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRel', new THREE.BufferAttribute(rel, 1));
  geo.setIndex(idx);
  return geo;
}

export class Backdrop {
  readonly root = new THREE.Group();
  private mistUniforms: Array<{ uTime: { value: number }; uDensity: { value: number } }> = [];
  private moodUniforms: Array<{ uDim: { value: number }; uCool: { value: number } }> = [];
  private mistBase = [0.5, 0.65];

  constructor() {
    this.root.name = 'backdrop';

    // sky dome
    const skyUniforms = {
      uTop: { value: V3(BACKDROP_TOP) },
      uBottom: { value: V3(BACKDROP_BOTTOM) },
      uWarm: { value: V3(0xd6bd92) },
      uDim: { value: 0 },
      uCool: { value: 0 },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(82, 40, 24),
      new THREE.ShaderMaterial({
        name: 'gongbi-sky',
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    sky.userData.silhouette = 'hide';
    this.root.add(sky);
    this.moodUniforms.push(skyUniforms);

    // ground wash
    const floorUniforms = {
      uNear: { value: V3(0x8a8070) },
      uMid: { value: V3(0x767a6a) },
      uFar: { value: V3(0x636a5e) },
      uDim: { value: 0 },
      uCool: { value: 0 },
    };
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        name: 'gongbi-groundwash',
        vertexShader: FLOOR_VERT,
        fragmentShader: FLOOR_FRAG,
        uniforms: floorUniforms,
      }),
    );
    floor.position.y = -1.115;
    floor.userData.silhouette = 'hide';
    this.root.add(floor);
    this.moodUniforms.push(floorUniforms);

    // receding ridgelines (arc bent around the back of the scene, -Z).
    // Radii/heights are tuned to the shipped camera presets: with pitches
    // 26°-50° the frame band above the board only sees world heights below
    // ~y 2 at these distances, so the ranges sit CLOSE and LOW — far ridge
    // crests ~1.9, near foothills ~1.1 — which puts actual peak profiles
    // (not just flank bands) inside the low/OTS frusta, and mountain
    // pigment (not void) into the default camera's top corners.
    const ridgeDefs = [
      { profile: PROFILES[0], radius: 26, height: 3.0, low: V3(0xc4c4ab), high: V3(AZURITE_PALE) },
      { profile: PROFILES[1], radius: 19.5, height: 2.6, low: V3(0xa8b3a4), high: V3(AZURITE) },
      {
        profile: PROFILES[2],
        radius: 14,
        height: 2.2,
        low: V3(0x8a9c8e),
        high: new THREE.Color(AZURITE_DEEP).lerp(V3(0x27523f), 0.35),
      },
    ];
    for (const def of ridgeDefs) {
      const uniforms = {
        uLow: { value: def.low },
        uHigh: { value: def.high },
        uDim: { value: 0 },
        uCool: { value: 0 },
      };
      const ridge = new THREE.Mesh(
        makeRidgeGeometry(def.profile, def.radius, def.height, Math.PI, 4.6, -1.1),
        new THREE.ShaderMaterial({
          name: 'gongbi-ridge',
          vertexShader: RIDGE_VERT,
          fragmentShader: RIDGE_FRAG,
          uniforms,
          side: THREE.DoubleSide,
        }),
      );
      ridge.userData.silhouette = 'hide';
      this.root.add(ridge);
      this.moodUniforms.push(uniforms);
    }

    // drifting mist bands between the ridges (seated at the new ridge
    // waists so the veils actually cross the visible band above the board)
    const mistDefs = [
      { radius: 16.6, y: 0.1, h: 1.7 },
      { radius: 22.5, y: 0.5, h: 2.2 },
    ];
    for (const def of mistDefs) {
      const uniforms = {
        uTime: { value: 0 },
        uDensity: { value: 0.5 },
        uColor: { value: V3(0xe8e0ca) },
      };
      const mist = new THREE.Mesh(
        new THREE.CylinderGeometry(def.radius, def.radius, def.h, 96, 1, true),
        new THREE.ShaderMaterial({
          name: 'gongbi-mist',
          vertexShader: MIST_VERT,
          fragmentShader: MIST_FRAG,
          uniforms,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mist.position.y = def.y;
      mist.userData.silhouette = 'hide';
      this.root.add(mist);
      this.mistUniforms.push(uniforms);
    }
  }

  /** phase mood: mist density, background dim, cool (all 0..1) */
  setMood(mist01: number, dim01: number, cool01: number): void {
    for (let i = 0; i < this.mistUniforms.length; i++) {
      this.mistUniforms[i].uDensity.value = this.mistBase[i] * (0.55 + mist01 * 1.05);
    }
    for (const u of this.moodUniforms) {
      u.uDim.value = dim01;
      u.uCool.value = cool01;
    }
  }

  update(dt: number): void {
    for (const u of this.mistUniforms) u.uTime.value += dt;
  }
}
