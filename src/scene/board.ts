/**
 * BoardObject — the board as a real object: an aged timber altar table (案)
 * whose playing field is an inset silk panel. The 9x10 grid is INCISED as
 * real geometry: the field is built from panel tiles separated by 0.012
 * grooves over a dark ink under-layer, so grid lines read as carved-in
 * lines with actual depth. Palace diagonals are pressed gold-leaf strips
 * sitting proud of the silk; the river is a sunken stone-banked channel
 * with a line-drawn (千里江山 style) NPR water surface and two stone slabs
 * bearing 楚河 / 漢界 in gold.
 *
 * Gongbi material language:
 *  - timber / stone / gold surfaces: makeGongbiMaterial(family)
 *  - silk panel + slab glyph tops: documented banded-wash shader below
 *    (quantized N·L value ladder multiplied over a seeded canvas silk
 *    texture, hue-shifted indigo in shadow — same law as GongbiMaterial,
 *    with a pigment map instead of flat bands)
 *  - water: documented flat banded azurite/malachite shader with incised
 *    curl-line 水纹 (procedural drawn lines, no normal maps, no PBR)
 *  - groove floors / pulse ring: flat unlit pigment (ink / cinnabar)
 *
 * Every mesh tags userData.silhouette ('ground' for the board, 'hide' for
 * overlay marks).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOARD, boardToWorld } from '../core/config';
import {
  AZURITE,
  AZURITE_DEEP,
  AZURITE_PALE,
  MALACHITE_DEEP,
  CHECK_PULSE,
} from '../core/palette';
import { visualRng } from '../core/rng';
import { makeGongbiMaterial, makeFlatMaterial } from '../render/GongbiMaterial';
import { drawGlyph as drawSealGlyph, hasGlyph as hasSealGlyph } from '../hud/sealGlyphs';
import { FILES, RANKS, sqX, sqY } from '../core/types';

// ---------------------------------------------------------------------------
// metrics
// ---------------------------------------------------------------------------
const GAP = 0.012; // incised groove width between panel tiles
const TILE_H = 0.055; // tile slab thickness (groove walls)
const GRID_HALF_W = (FILES - 1) / 2; // 4
const GRID_HALF_D = (RANKS - 1) / 2; // 4.5
const TABLE_HALF_W = GRID_HALF_W + BOARD.margin; // 4.85
const TABLE_HALF_D = GRID_HALF_D + BOARD.margin; // 5.35
const PANEL_HALF_W = GRID_HALF_W + 0.55; // silk panel half extents
const PANEL_HALF_D = GRID_HALF_D + 0.55;
const RIVER_HALF = 0.5; // half depth (z) of the channel
const LEDGE_IN = 0.44; // stone ledge inner z
const SLOPE_IN = 0.36; // slope foot z
const LEDGE_Y = -0.011;
const FLOOR_Y = -BOARD.riverDepth; // -0.07
const WATER_Y = -0.046;

type MarkStyle = 'move' | 'capture';

/** scratch color for the mood grade (avoids per-frame allocation) */
const _gradeTint = new THREE.Color();

// ---------------------------------------------------------------------------
// silk canvas texture — fine weave + aged mottling + wash stains + painted
// 炮位/兵位 corner brackets, generated with seeded visualRng
// ---------------------------------------------------------------------------
function pxOfX(wx: number, W: number): number {
  return ((wx + PANEL_HALF_W) / (2 * PANEL_HALF_W)) * W;
}
function pxOfZ(wz: number, H: number): number {
  return ((wz + PANEL_HALF_D) / (2 * PANEL_HALF_D)) * H;
}

function makeSilkTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = Math.round((W * PANEL_HALF_D) / PANEL_HALF_W); // ≈1136
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rng = visualRng;

  // aged silk ground
  g.fillStyle = '#d3c19b';
  g.fillRect(0, 0, W, H);

  // fine weave — alternating warp/weft threads, slightly irregular
  for (let y = 0; y < H; y += 3) {
    g.globalAlpha = 0.035 + rng.next() * 0.03;
    g.fillStyle = rng.next() < 0.5 ? '#b8a67e' : '#e2d2ac';
    g.fillRect(0, y, W, 1);
  }
  for (let x = 0; x < W; x += 3) {
    g.globalAlpha = 0.03 + rng.next() * 0.025;
    g.fillStyle = rng.next() < 0.5 ? '#b3a178' : '#ded0ae';
    g.fillRect(x, 0, 1, H);
  }
  g.globalAlpha = 1;

  // aged mottling — many soft small blotches
  for (let i = 0; i < 260; i++) {
    const x = rng.next() * W;
    const y = rng.next() * H;
    const r = 8 + rng.next() * 46;
    const dark = rng.next() < 0.62;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const col = dark ? '107, 92, 62' : '236, 226, 196';
    grad.addColorStop(0, `rgba(${col}, ${0.028 + rng.next() * 0.035})`);
    grad.addColorStop(1, `rgba(${col}, 0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // large wash stains 罩染
  for (let i = 0; i < 7; i++) {
    const x = rng.next() * W;
    const y = rng.next() * H;
    const r = 90 + rng.next() * 190;
    const grad = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    grad.addColorStop(0, `rgba(128, 104, 66, ${0.02 + rng.next() * 0.03})`);
    grad.addColorStop(0.75, `rgba(120, 98, 62, ${0.035 + rng.next() * 0.03})`);
    grad.addColorStop(1, 'rgba(120, 98, 62, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // gentle edge vignette — panel darkens toward its border
  const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, 'rgba(90, 74, 48, 0)');
  vg.addColorStop(1, 'rgba(90, 74, 48, 0.13)');
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);

  // painted double border line just inside the panel edge (traditional 外框)
  g.strokeStyle = 'rgba(52, 42, 30, 0.62)';
  g.lineWidth = 5;
  strokeWorldRect(g, 4.24, 4.74, W, H);
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(52, 42, 30, 0.42)';
  strokeWorldRect(g, 4.34, 4.84, W, H);

  // 炮位 / 兵位 corner brackets at the traditional points
  const pts: Array<[number, number]> = [
    [1, 2],
    [7, 2],
    [1, 7],
    [7, 7],
  ];
  for (const x of [0, 2, 4, 6, 8]) pts.push([x, 3], [x, 6]);
  g.strokeStyle = 'rgba(44, 36, 26, 0.88)';
  g.lineWidth = 4;
  g.lineCap = 'butt';
  // offset clears the piece plinth (radius 0.30) so brackets stay readable
  // beside a standing piece, not hidden under it
  const o = 0.15;
  const len = 0.2;
  for (const [bx, by] of pts) {
    const w = boardToWorld(bx, by);
    for (const dx of [-1, 1]) {
      if ((bx === 0 && dx < 0) || (bx === FILES - 1 && dx > 0)) continue;
      for (const dz of [-1, 1]) {
        const cx = pxOfX(w.x + dx * o, W);
        const cy = pxOfZ(w.z + dz * o, H);
        const ex = pxOfX(w.x + dx * (o + len), W);
        const ey = pxOfZ(w.z + dz * (o + len), H);
        g.beginPath();
        g.moveTo(ex, cy);
        g.lineTo(cx, cy);
        g.lineTo(cx, ey);
        g.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function strokeWorldRect(g: CanvasRenderingContext2D, hx: number, hz: number, W: number, H: number): void {
  g.strokeRect(
    pxOfX(-hx, W),
    pxOfZ(-hz, H),
    pxOfX(hx, W) - pxOfX(-hx, W),
    pxOfZ(hz, H) - pxOfZ(-hz, H),
  );
}

// ---------------------------------------------------------------------------
// banded pigment-map shader (silk panel, slab glyph faces) — the gongbi
// quantized value ladder applied over a canvas pigment texture
// ---------------------------------------------------------------------------
const MAP_VERT = /* glsl */ `
varying vec3 vN;
varying vec2 vUv;
void main() {
  vUv = uv;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const MAP_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uLightDir;
uniform float uCool;
uniform float uDim;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec3 tex = texture2D(uMap, vUv).rgb;
  float raw = dot(normalize(vN), normalize(uLightDir));
  float ndl = clamp((raw + 0.45) / 1.45, 0.0, 1.0);
  // 4-step value ladder, hard edges
  float f = 0.50;
  f = mix(f, 0.66, step(0.25, ndl));
  f = mix(f, 0.84, step(0.48, ndl));
  f = mix(f, 1.00, step(0.74, ndl));
  vec3 col = tex * f;
  // incised grooves stay shadowed: near-vertical faces take a carved AO wash
  col *= mix(0.52, 1.0, step(0.7, normalize(vN).y));
  // shadow bands shift hue toward indigo wash (花青), never just darker
  float shad = 1.0 - step(0.74, ndl);
  col = mix(col, col * vec3(0.86, 0.90, 1.05), shad * 0.55);
  // endgame moonlight: HUE-SHIFT the silk toward azurite dusk (月白) — the
  // warm ground slides to a still-saturated moonlit blue, never to neutral
  // grey (a weak per-channel cool exactly cancelled the paper's warmth and
  // left concrete; keep chroma, rotate hue)
  // (multipliers are linear-space: the warm ground's blue channel is only
  // half its red, so an equalizing tint reads neutral — rotate hard)
  col *= 1.0 - uDim * 0.12;
  col = mix(col, col * vec3(0.25, 0.45, 1.35), uCool * 0.9);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// water shader — flat banded azurite/malachite with flowing incised curl
// lines (水纹). Lines are drawn procedurally (staggered concentric arcs,
// the classic fish-scale wave pattern), drifting slowly with uTime.
// ---------------------------------------------------------------------------
const WATER_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform float uCool;
uniform float uDim;
uniform vec3 uColEdge;   // azurite
uniform vec3 uColMid;    // malachite deep
uniform vec3 uColDeep;   // deep azurite
uniform vec3 uColLine;   // pale line pigment
varying vec2 vUv;

// Seigaiha 青海波: staggered rows of overlapping fans. Each fragment
// belongs to the FRONT-most fan covering it (rows nearer the viewer
// occlude the row behind), so arcs tuck behind the row in front and no
// flat spacer stripes ever appear. Row-parity alternates azurite /
// malachite fans; three pale concentric 水纹 arcs ride inside each fan.
void main() {
  // fan lattice: q.x cells 1 apart, rows 1 apart; world aspect keeps the
  // fans circular (channel is 7.8 x 0.8 world; dy/dx = 0.5 classic tile)
  vec2 q = vec2(vUv.x * 27.0 + uTime * 0.10, vUv.y * 5.4 - 0.25);
  float aspect = (7.8 / 27.0) / (0.8 / 5.4); // world dx per cell / dy per row
  float R = 1.12; // fan radius in cell units

  float rN = 0.0;      // normalized ring distance of the owning fan
  float rowPar = 0.0;  // owning row parity (fan base colour)
  float found = 0.0;
  // front-most row wins: rows with larger index sit in front, their fans
  // tucking the row behind them under their outer arc
  for (int k = 2; k >= -2; k--) {
    if (found > 0.5) continue;
    float row = floor(q.y) + float(k);
    float x = q.x + mod(row, 2.0) * 0.5;
    vec2 d = vec2(fract(x) - 0.5, (q.y - row) / aspect);
    float r = length(d);
    if (r < R) {
      rN = r / R;
      rowPar = mod(row, 2.0);
      found = 1.0;
    }
  }

  // fan base pigment: alternate rows azurite / malachite, deep core
  vec3 base = mix(uColEdge, uColMid, rowPar);
  base = mix(uColDeep, base, smoothstep(0.18, 0.42, rN));
  // three concentric 水纹 arcs + a dark rim so each scale reads separately
  float arcs = smoothstep(0.055, 0.02, abs(rN - 0.52))
             + smoothstep(0.055, 0.02, abs(rN - 0.72))
             + smoothstep(0.055, 0.02, abs(rN - 0.90));
  float rim = smoothstep(0.965, 0.995, rN);
  // pale 水纹 lines lose contrast under moonlight (they were the loudest
  // sparkle left in the dusk frame)
  vec3 col = mix(base, uColLine, clamp(arcs, 0.0, 1.0) * (0.5 - 0.22 * uCool));
  col = mix(col, uColDeep, rim * 0.85);
  col = mix(col, uColDeep, (1.0 - found) * 0.55); // sliver gaps read as depth

  // endgame moonlight: stay in the same value ladder as the silk field —
  // hue holds (azurite/malachite already cool), but the channel must SINK
  // with the dusk: value drops harder and the fans settle toward the deep
  // head-azurite so the river stops being the loudest saturation in frame
  col = mix(col, uColDeep, uCool * 0.40);
  col *= 1.0 - uDim * 0.50;
  col = mix(col, col * vec3(0.78, 0.88, 1.14), uCool * 0.6);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

// ---------------------------------------------------------------------------
// 楚河 / 漢界 slab faces — inscribed with the HUD seal-glyph library (the
// same hand-authored stroke data every HUD character uses), gold over a
// dark chiselled recess so the inscription reads at every camera
// ---------------------------------------------------------------------------
function makeSlabTexture(text: string): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // stone ground with mottling
  g.fillStyle = '#6d6154';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    const x = visualRng.next() * W;
    const y = visualRng.next() * H;
    const r = 6 + visualRng.next() * 30;
    const dark = visualRng.next() < 0.55;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, dark ? 'rgba(52,46,38,0.10)' : 'rgba(150,138,118,0.10)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // chiselled border
  g.strokeStyle = 'rgba(40,35,28,0.8)';
  g.lineWidth = 8;
  g.strokeRect(8, 8, W - 16, H - 16);
  g.strokeStyle = 'rgba(158,146,124,0.5)';
  g.lineWidth = 3;
  g.strokeRect(16, 16, W - 32, H - 32);
  // two seal glyphs side by side: chisel-shadow pass, then gold leaf
  const size = 190;
  const y0 = 34;
  const xs = [42, 280];
  for (let i = 0; i < text.length && i < 2; i++) {
    const key = hasSealGlyph(text[i] + '@slab') ? text[i] + '@slab' : text[i]; // full-seal display variant
    drawSealGlyph(g, key, xs[i] + 3, y0 + 3, size, { color: '#493611', weight: 1.5, jitter: 0.5 });
    drawSealGlyph(g, key, xs[i], y0, size, { color: '#e3c55c', weight: 1.15, jitter: 0.5 });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------
// geometry helpers
// ---------------------------------------------------------------------------
/** quad from 4 points; winding auto-flipped so the normal has +y */
function quad(a: number[], b: number[], c: number[], d: number[]): THREE.BufferGeometry {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const vc = new THREE.Vector3(...c);
  const n = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va));
  const flip = n.y < 0;
  const pts = flip ? [a, d, c, c, b, a] : [a, b, c, c, d, a];
  const pos = new Float32Array(pts.flat());
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  // uv: flat projection (constant-ish is fine for stone)
  const uv = new Float32Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    uv[i * 2] = (pts[i][0] + PANEL_HALF_W) / (2 * PANEL_HALF_W);
    uv[i * 2 + 1] = (pts[i][2] + PANEL_HALF_D) / (2 * PANEL_HALF_D);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function boxAt(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function addRoundedRect(p: THREE.Path, half: number, r: number): void {
  p.moveTo(-half + r, -half);
  p.lineTo(half - r, -half);
  p.absarc(half - r, -half + r, r, -Math.PI / 2, 0, false);
  p.lineTo(half, half - r);
  p.absarc(half - r, half - r, r, 0, Math.PI / 2, false);
  p.lineTo(-half + r, half);
  p.absarc(-half + r, half - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(-half, -half + r);
  p.absarc(-half + r, -half + r, r, Math.PI, Math.PI * 1.5, false);
}

// ---------------------------------------------------------------------------
// BoardObject
// ---------------------------------------------------------------------------
export class BoardObject {
  readonly root = new THREE.Group();

  private silkUniforms = {
    uMap: { value: null as THREE.Texture | null },
    uLightDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
    uCool: { value: 0 },
    uDim: { value: 0 },
  };
  private waterUniforms = {
    uTime: { value: 0 },
    uCool: { value: 0 },
    uDim: { value: 0 },
    uColEdge: { value: new THREE.Color(AZURITE) },
    uColMid: { value: new THREE.Color(MALACHITE_DEEP) },
    uColDeep: { value: new THREE.Color(AZURITE_DEEP) },
    uColLine: { value: new THREE.Color(AZURITE_PALE).lerp(new THREE.Color(0xffffff), 0.18) },
  };

  private goldMat: THREE.ShaderMaterial;
  /**
   * gongbi band materials owned by the board (rim/apron timber, river-bank
   * stone, gold inlay) whose uBands get the endgame mood grade. Without
   * this the dusk shift stopped at the silk field edge and the frame read
   * as a swapped board mat on a daytime table. Hue-shifts toward azurite
   * 月白 — never a plain darken/desaturate.
   */
  private graded: Array<{
    bands: THREE.Color[];
    base: THREE.Color[];
    coolMul: [number, number, number];
    coolK: number;
    dimK: number;
  }> = [];
  private moveGeo: THREE.BufferGeometry;
  private capGeo: THREE.BufferGeometry;
  private movePool: THREE.Mesh[] = [];
  private capPool: THREE.Mesh[] = [];
  private moveActive = 0;
  private capActive = 0;
  private pulseMesh: THREE.Mesh;
  private pulseMat: THREE.MeshBasicMaterial;
  private pulseOn = false;
  private pulseT = 0;

  constructor() {
    this.root.name = 'board';
    this.goldMat = makeGongbiMaterial('gold');
    // pressed gold leaf: keep the top faces in the true 泥金 band (0xc9a227),
    // saving the pale band for rim glints — gold, not yellow paint
    (this.goldMat.uniforms.uThresholds.value as THREE.Vector3).set(0.9, 0.5, 0.22);
    // gold cools only mildly at dusk — moon glints stay metal, not paint
    this.registerGraded(this.goldMat, [0.78, 0.84, 1.08], 0.7, 0.22);
    this.buildTable();
    this.buildField();
    this.buildRiver();
    this.moveGeo = this.makeRingGeo(0.35, 0.052, 0.085);
    this.capGeo = this.makeCaptureGeo();
    this.pulseMat = makeFlatMaterial(CHECK_PULSE);
    this.pulseMat.transparent = true;
    this.pulseMat.depthWrite = false;
    this.pulseMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.43, 40).rotateX(-Math.PI / 2),
      this.pulseMat,
    );
    this.pulseMesh.position.y = 0.02;
    this.pulseMesh.visible = false;
    this.pulseMesh.userData.silhouette = 'hide';
    this.root.add(this.pulseMesh);
  }

  // --- construction -------------------------------------------------------

  /** snapshot a gongbi material's authored bands and enroll it in the grade */
  private registerGraded(
    mat: THREE.ShaderMaterial,
    coolMul: [number, number, number],
    coolK: number,
    dimK: number,
  ): void {
    const bands = mat.uniforms.uBands.value as THREE.Color[];
    this.graded.push({ bands, base: bands.map((c) => c.clone()), coolMul, coolK, dimK });
  }

  private buildTable(): void {
    const timber = makeGongbiMaterial('timber');
    // the dusk grade must not stop at the silk field edge: the rim + apron
    // timber follows the same 月白 hue rotation (warm lacquer → moonlit
    // umber-slate, chroma kept)
    this.registerGraded(timber, [0.44, 0.6, 1.1], 0.85, 0.3);

    // beveled rim frame around the inset silk panel
    const rimShape = new THREE.Shape();
    addRectWithCorners(rimShape, TABLE_HALF_W, TABLE_HALF_D, 0.08);
    const hole = roundedRectPathXY(PANEL_HALF_W - 0.02, PANEL_HALF_D - 0.02, 0.05);
    rimShape.holes.push(hole);
    const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.022,
      bevelSegments: 1,
    });
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, timber);
    rim.position.y = 0.032;
    rim.userData.silhouette = 'ground';
    this.root.add(rim);

    // slab body + apron + bracket feet + stretchers (merged)
    const parts: THREE.BufferGeometry[] = [];
    // slab top must sit BELOW the sunken river channel floor (-0.07)
    parts.push(boxAt(TABLE_HALF_W * 2, 0.22, TABLE_HALF_D * 2, 0, -0.21, 0)); // slab
    parts.push(boxAt(TABLE_HALF_W * 2 - 0.55, 0.27, TABLE_HALF_D * 2 - 0.55, 0, -0.42, 0)); // apron
    const footXs = [-(TABLE_HALF_W - 0.35), TABLE_HALF_W - 0.35];
    const footZs = [-(TABLE_HALF_D - 0.35), 0, TABLE_HALF_D - 0.35];
    for (const fx of footXs) {
      for (const fz of footZs) {
        parts.push(boxAt(0.3, 0.52, 0.3, fx, -0.81, fz)); // post
        parts.push(boxAt(0.38, 0.07, 0.38, fx, -1.075, fz)); // pad
        // bracket wings along z (牙板)
        parts.push(boxAt(0.09, 0.3, 0.46, fx, -0.68, fz + (fz <= 0 ? 0.36 : -0.36)));
        if (fz === 0) parts.push(boxAt(0.09, 0.3, 0.46, fx, -0.68, -0.36));
      }
      // stretcher beam
      parts.push(boxAt(0.11, 0.11, (TABLE_HALF_D - 0.35) * 2, fx, -1.0, 0));
    }
    const under = new THREE.Mesh(mergeGeometries(parts), timber);
    under.userData.silhouette = 'ground';
    this.root.add(under);
    for (const p of parts) p.dispose();
  }

  private buildField(): void {
    // dark ink under-layer visible through the grooves
    const darkMat = makeFlatMaterial(0x171009);
    for (const [z0, z1] of [
      [RIVER_HALF, PANEL_HALF_D + 0.01],
      [-(PANEL_HALF_D + 0.01), -RIVER_HALF],
    ]) {
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(PANEL_HALF_W * 2 + 0.02, z1 - z0).rotateX(-Math.PI / 2),
        darkMat,
      );
      plane.position.set(0, -0.02, (z0 + z1) / 2);
      plane.userData.silhouette = 'ground';
      this.root.add(plane);
    }

    // panel tiles — one per grid cell, separated by GAP grooves
    const silkTex = makeSilkTexture();
    this.silkUniforms.uMap.value = silkTex;
    const silkMat = new THREE.ShaderMaterial({
      name: 'gongbi-silk-panel',
      vertexShader: MAP_VERT,
      fragmentShader: MAP_FRAG,
      uniforms: this.silkUniforms,
    });

    const tiles: THREE.BufferGeometry[] = [];
    const rows = [0, 1, 2, 3, 5, 6, 7, 8];
    for (const cy of rows) {
      const zc = 4 - cy; // center z of cell row between rank cy and cy+1
      for (let cx = 0; cx < FILES - 1; cx++) {
        const xc = cx - 3.5;
        tiles.push(boxAt(1 - GAP, TILE_H, 1 - GAP, xc, -TILE_H / 2, zc));
      }
    }
    // border strips (silk margin beyond the outer grid lines); stop 0.04
    // short of the panel edge so they tuck under the rim overhang instead
    // of intersecting it (a shadow slot rings the panel)
    const bw = PANEL_HALF_W - GRID_HALF_W - GAP / 2 - 0.04; // strip width x
    const bd = PANEL_HALF_D - GRID_HALF_D - GAP / 2 - 0.04;
    const sxc = GRID_HALF_W + GAP / 2 + bw / 2;
    const szc = GRID_HALF_D + GAP / 2 + bd / 2;
    for (const s of [-1, 1]) {
      tiles.push(boxAt(bw, TILE_H, PANEL_HALF_D * 2, s * sxc, -TILE_H / 2, 0)); // left/right
      tiles.push(boxAt(GRID_HALF_W * 2 - GAP, TILE_H, bd, 0, -TILE_H / 2, s * szc)); // near/far
    }
    const fieldGeo = mergeGeometries(tiles);
    for (const t of tiles) t.dispose();
    // remap all UVs to the shared panel texture by world position
    const pos = fieldGeo.getAttribute('position');
    const uv = fieldGeo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(
        i,
        0.5 + pos.getX(i) / (2 * PANEL_HALF_W),
        0.5 - pos.getZ(i) / (2 * PANEL_HALF_D),
      );
    }
    uv.needsUpdate = true;
    const field = new THREE.Mesh(fieldGeo, silkMat);
    field.userData.silhouette = 'ground';
    this.root.add(field);

    // palace diagonals — pressed gold-leaf strips sitting proud of the silk
    const stripGeo = new THREE.BoxGeometry(0.05, 0.02, Math.hypot(2, 2) + 0.03);
    const diagonals: Array<[number, number, number, number]> = [
      [-1, 4.5, 1, 2.5],
      [1, 4.5, -1, 2.5],
      [-1, -4.5, 1, -2.5],
      [1, -4.5, -1, -2.5],
    ];
    for (let i = 0; i < diagonals.length; i++) {
      const [x0, z0, x1, z1] = diagonals[i];
      const m = new THREE.Mesh(stripGeo, this.goldMat);
      // second strip of each X sits 2mm higher — crossed inlay, no z-fight
      m.position.set((x0 + x1) / 2, (i % 2) * 0.002, (z0 + z1) / 2);
      m.rotation.y = Math.atan2(x1 - x0, z1 - z0);
      m.userData.silhouette = 'ground';
      this.root.add(m);
    }
  }

  private buildRiver(): void {
    const stone = makeGongbiMaterial('stone');
    this.registerGraded(stone, [0.55, 0.65, 1.18], 0.85, 0.3);
    const g: THREE.BufferGeometry[] = [];
    const LX = 3.93; // side-bank ledge x half-span
    for (const s of [-1, 1]) {
      // side banks (z = ±river edge): ledge + slope
      g.push(
        quad(
          [-LX, LEDGE_Y, s * (RIVER_HALF + GAP / 2)],
          [LX, LEDGE_Y, s * (RIVER_HALF + GAP / 2)],
          [LX, LEDGE_Y, s * LEDGE_IN],
          [-LX, LEDGE_Y, s * LEDGE_IN],
        ),
      );
      g.push(
        quad(
          [-LX, LEDGE_Y, s * LEDGE_IN],
          [LX, LEDGE_Y, s * LEDGE_IN],
          [LX, FLOOR_Y, s * SLOPE_IN],
          [-LX, FLOOR_Y, s * SLOPE_IN],
        ),
      );
      // end banks (x = ±grid edge): ledge + slope
      g.push(
        quad(
          [s * (GRID_HALF_W + GAP / 2), LEDGE_Y - 0.001, -LEDGE_IN],
          [s * (GRID_HALF_W + GAP / 2), LEDGE_Y - 0.001, LEDGE_IN],
          [s * LX, LEDGE_Y - 0.001, LEDGE_IN],
          [s * LX, LEDGE_Y - 0.001, -LEDGE_IN],
        ),
      );
      g.push(
        quad(
          [s * LX, LEDGE_Y - 0.001, -LEDGE_IN],
          [s * LX, LEDGE_Y - 0.001, LEDGE_IN],
          [s * (LX - 0.08), FLOOR_Y, LEDGE_IN],
          [s * (LX - 0.08), FLOOR_Y, -LEDGE_IN],
        ),
      );
      // corner stones (non-indexed to merge with the quads)
      for (const sz of [-1, 1]) {
        g.push(
          boxAt(0.17, 0.085, 0.16, s * (LX + 0.045), -0.052, sz * (LEDGE_IN + 0.038)).toNonIndexed(),
        );
      }
    }
    // channel floor (visible at slope feet before water covers it)
    g.push(quad([-LX, FLOOR_Y - 0.001, -SLOPE_IN], [LX, FLOOR_Y - 0.001, -SLOPE_IN], [LX, FLOOR_Y - 0.001, SLOPE_IN], [-LX, FLOOR_Y - 0.001, SLOPE_IN]));
    const banks = new THREE.Mesh(mergeGeometries(g), stone);
    banks.userData.silhouette = 'ground';
    this.root.add(banks);
    for (const gg of g) gg.dispose();

    // water surface
    const waterMat = new THREE.ShaderMaterial({
      name: 'gongbi-water',
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: this.waterUniforms,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 0.8).rotateX(-Math.PI / 2), waterMat);
    water.position.y = WATER_Y - 0.006;
    water.userData.silhouette = 'ground';
    this.root.add(water);

    // 楚河 / 漢界 stone slabs — centered between the soldier crossing files
    // (world x ±3 sits between files 6/8 resp. 0/2) so a pawn advanced to
    // the river bank never stands through the slab geometry
    const slabDefs: Array<{ x: number; rot: number; text: string }> = [
      { x: -3.0, rot: 0.035, text: '楚河' },
      { x: 3.0, rot: -0.025, text: '漢界' },
    ];
    for (const def of slabDefs) {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.62), stone);
      body.position.y = -0.046;
      body.userData.silhouette = 'ground';
      grp.add(body);
      const topMat = new THREE.ShaderMaterial({
        name: 'gongbi-slab-glyphs',
        vertexShader: MAP_VERT,
        fragmentShader: MAP_FRAG,
        uniforms: {
          uMap: { value: makeSlabTexture(def.text) },
          uLightDir: this.silkUniforms.uLightDir,
          uCool: this.silkUniforms.uCool,
          uDim: this.silkUniforms.uDim,
        },
      });
      const top = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.58).rotateX(-Math.PI / 2), topMat);
      top.position.y = -0.0045;
      top.userData.silhouette = 'ground';
      grp.add(top);
      grp.position.set(def.x, 0, 0);
      grp.rotation.y = def.rot;
      this.root.add(grp);
    }
  }

  // --- selection marks ----------------------------------------------------

  private makeRingGeo(outerHalf: number, width: number, r: number): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    addRoundedRect(shape, outerHalf, r);
    const hole = new THREE.Path();
    addRoundedRect(hole, outerHalf - width, Math.max(0.02, r * 0.6));
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.0045,
      bevelSize: 0.0045,
      bevelSegments: 1,
    });
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    geo.translate(0, 0.005 - geo.boundingBox!.min.y, 0);
    return geo;
  }

  private makeCaptureGeo(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [this.makeRingGeo(0.35, 0.052, 0.085)];
    const c = 0.475;
    const L = 0.17;
    const t = 0.048;
    const h = 0.015;
    const yc = 0.005 + h / 2;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        parts.push(boxAt(L, h, t, sx * (c - L / 2), yc, sz * (c - t / 2)).toNonIndexed());
        parts.push(
          boxAt(t, h, L - t, sx * (c - t / 2), yc, sz * (c - t - (L - t) / 2)).toNonIndexed(),
        );
      }
    }
    const merged = mergeGeometries(parts);
    for (const p of parts.slice(1)) p.dispose();
    return merged;
  }

  private getMark(pool: THREE.Mesh[], geo: THREE.BufferGeometry, i: number): THREE.Mesh {
    while (pool.length <= i) {
      const m = new THREE.Mesh(geo, this.goldMat);
      m.visible = false;
      m.userData.silhouette = 'hide';
      this.root.add(m);
      pool.push(m);
    }
    return pool[i];
  }

  /** show pressed-gold marks on the given squares (replaces marks of that style) */
  markSquares(squares: number[], style: MarkStyle = 'move'): void {
    const pool = style === 'capture' ? this.capPool : this.movePool;
    const geo = style === 'capture' ? this.capGeo : this.moveGeo;
    for (let i = 0; i < squares.length; i++) {
      const m = this.getMark(pool, geo, i);
      const w = boardToWorld(sqX(squares[i]), sqY(squares[i]));
      m.position.set(w.x, 0, w.z);
      m.visible = true;
    }
    const n = squares.length;
    if (style === 'capture') this.capActive = n;
    else this.moveActive = n;
    for (let i = n; i < pool.length; i++) pool[i].visible = false;
  }

  clearMarks(): void {
    this.moveActive = 0;
    this.capActive = 0;
    for (const m of this.movePool) m.visible = false;
    for (const m of this.capPool) m.visible = false;
  }

  /** cinnabar check pulse on a square (scale/opacity driven from clock dt) */
  pulseSquare(square: number, on: boolean): void {
    this.pulseOn = on;
    if (on) {
      const w = boardToWorld(sqX(square), sqY(square));
      this.pulseMesh.position.set(w.x, 0.02, w.z);
      this.pulseT = 0;
    }
    this.pulseMesh.visible = on;
  }

  // --- phase mood (driven by LightRig) ------------------------------------

  setLightDir(dir: THREE.Vector3): void {
    this.silkUniforms.uLightDir.value.copy(dir).normalize();
  }

  /** cool01: 0 = warm day, 1 = endgame moonlight; dim01 dims the silk wash */
  setMood(cool01: number, dim01 = 0): void {
    this.silkUniforms.uCool.value = cool01;
    this.silkUniforms.uDim.value = dim01;
    this.waterUniforms.uCool.value = cool01;
    this.waterUniforms.uDim.value = dim01;
    // grade the whole table object, not just the playfield: rim/apron
    // timber, river-bank stone and gold inlay hue-shift toward azurite
    // 月白 (bands are linear-space Colors, so this multiply is exactly the
    // shader-side tint the silk field applies)
    for (const g of this.graded) {
      const k = cool01 * g.coolK;
      const v = 1 - dim01 * g.dimK;
      for (let i = 0; i < g.bands.length; i++) {
        g.bands[i]
          .copy(g.base[i])
          .multiply(
            _gradeTint.setRGB(
              (1 + (g.coolMul[0] - 1) * k) * v,
              (1 + (g.coolMul[1] - 1) * k) * v,
              (1 + (g.coolMul[2] - 1) * k) * v,
            ),
          );
      }
    }
  }

  update(dt: number): void {
    this.waterUniforms.uTime.value += dt;
    // re-assert pool visibility (silhouette-mode restore un-hides everything)
    for (let i = 0; i < this.movePool.length; i++) this.movePool[i].visible = i < this.moveActive;
    for (let i = 0; i < this.capPool.length; i++) this.capPool[i].visible = i < this.capActive;
    this.pulseMesh.visible = this.pulseOn;
    if (this.pulseOn) {
      this.pulseT += dt;
      const ph = (this.pulseT % 0.9) / 0.9;
      const wave = Math.sin(ph * Math.PI * 2);
      const k = 1 + 0.11 * wave;
      this.pulseMesh.scale.set(k, 1, k);
      this.pulseMat.opacity = 0.62 + 0.3 * wave;
    }
  }
}

// rim helpers (Shape wants explicit path building)
function addRectWithCorners(shape: THREE.Shape, hw: number, hd: number, r: number): void {
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hd - r);
  shape.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hd);
  shape.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hd + r);
  shape.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
}
function roundedRectPathXY(hw: number, hd: number, r: number): THREE.Path {
  const p = new THREE.Path();
  p.moveTo(-hw + r, -hd);
  p.lineTo(hw - r, -hd);
  p.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
  p.lineTo(hw, hd - r);
  p.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  p.lineTo(-hw + r, hd);
  p.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(-hw, -hd + r);
  p.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}
