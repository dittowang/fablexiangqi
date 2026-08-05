/**
 * Bootstrap + main loop + __fx capture API.
 *
 * Phase A wiring: renderer → placeholder scene → camera rig. Subsystem
 * integration replaces the placeholder wiring but keeps this file's
 * responsibilities: the rAF loop, deterministic stepping, resize/adaptive
 * DPR, silhouette toggle, and the __fx surface.
 */
import * as THREE from 'three';
import { clock } from './core/clock';
import { visualRng } from './core/rng';
import { RENDER } from './core/config';
import { START_FEN, toFen } from './core/notation';
import { setGongbiTime } from './render/GongbiMaterial';
import { makeFlatMaterial } from './render/GongbiMaterial';
import { CameraRig } from './scene/CameraRig';
import { PlaceholderScene } from './scene/placeholder';
import type { FxApi } from './core/testApi';
import { fxHooks, type MountContext } from './core/hooks';
import { sq, sqX, sqY, type MatchPhase, type Side } from './core/types';
import { RED } from './core/types';

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.setPixelRatio(Math.min(devicePixelRatio, RENDER.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfb49a);

const rig = new CameraRig(innerWidth / innerHeight);
rig.attachInput(renderer.domElement);

const world = new PlaceholderScene();
scene.add(world.root);
world.setPosition(START_FEN);

let sideToMove: Side = RED;

// debug stages (subsystem-owned) mount from URL params
const mountCtx: MountContext = {
  scene,
  worldRoot: world.root,
  camera: rig.camera,
  setCameraPreset: (pose) => rig.setPreset(pose as Parameters<CameraRig['setPreset']>[0]),
  renderer,
};
const params = new URLSearchParams(location.search);
if (params.has('gallery')) import('./characters/gallery').then((m) => m.mount(mountCtx));
if (params.has('anim')) import('./anim/debugStage').then((m) => m.mount(mountCtx));
if (params.has('hud')) import('./hud/debugStage').then((m) => m.mount(mountCtx));
if (params.has('audio')) import('./audio/debugStage').then((m) => m.mount(mountCtx));

// ---------------------------------------------------------------------------
// silhouette mode
// ---------------------------------------------------------------------------
const silhouetteBlack = makeFlatMaterial(0x000000);
const silhouetteWhite = makeFlatMaterial(0xf5f0e4);
let silhouetteOn = false;
const savedMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();

function setSilhouette(on: boolean): void {
  if (on === silhouetteOn) return;
  silhouetteOn = on;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const tag = mesh.userData.silhouette as string | undefined;
    if (on) {
      savedMats.set(mesh, mesh.material);
      if (tag === 'unit') mesh.material = silhouetteBlack;
      else if (tag === 'ground') mesh.material = silhouetteWhite;
      else if (tag === 'hide') mesh.visible = false;
      else mesh.material = silhouetteWhite;
    }
  });
  if (!on) {
    for (const [mesh, mat] of savedMats) {
      mesh.material = mat;
      mesh.visible = true;
    }
    savedMats.clear();
  }
  scene.background = new THREE.Color(on ? 0xf5f0e4 : 0xbfb49a);
}

// ---------------------------------------------------------------------------
// perf sampling
// ---------------------------------------------------------------------------
const frameTimes: number[] = [];
let perfWindow: number[] | null = null;
let lastFrameStart = 0;

function notePerfFrame(nowMs: number): void {
  if (lastFrameStart > 0) {
    const dt = nowMs - lastFrameStart;
    frameTimes.push(dt);
    if (frameTimes.length > 240) frameTimes.shift();
    if (perfWindow) perfWindow.push(dt);
  }
  lastFrameStart = nowMs;
}

function pct(arr: number[], p: number): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

// ---------------------------------------------------------------------------
// main loop
// ---------------------------------------------------------------------------
function frame(): void {
  world.update(clock.dt);
  for (const u of fxHooks.updaters) u(clock.dt);
  rig.update(clock.dt);
  setGongbiTime(clock.t);
  renderer.render(scene, rig.camera);
}

function loop(nowMs: number): void {
  requestAnimationFrame(loop);
  if (clock.deterministic) return;
  notePerfFrame(nowMs);
  clock.tickReal(nowMs);
  frame();
}
requestAnimationFrame(loop);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  rig.camera.aspect = innerWidth / innerHeight;
  rig.camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------------------
// __fx — capture/test API (v0: engine-dependent calls throw until integration)
// ---------------------------------------------------------------------------
let readyResolve: () => void;
const readyPromise = new Promise<void>((res) => (readyResolve = res));
requestAnimationFrame(() => requestAnimationFrame(() => readyResolve()));

const fx: FxApi = {
  ready: () => readyPromise,

  setPosition(fen) {
    world.setPosition(fen);
    sideToMove = fen.trim().endsWith('b') ? 1 : 0;
  },
  async move(from, to, opts) {
    const p = world.pieceAtSquare(from);
    if (!p) throw new Error(`no piece at ${from}`);
    await world.move(p.id, sqX(to), sqY(to), opts?.animate !== false);
    sideToMove = (1 - sideToMove) as Side;
  },
  async aiMove() {
    throw new Error('engine not integrated yet (wave 1)');
  },
  setDifficulty() {},
  forcePhase() {},
  skipIntro() {},
  newGame() {
    world.setPosition(START_FEN);
    sideToMove = RED;
  },
  state() {
    const pieces = [...world.pieces.values()].map((e) => e.piece);
    return {
      fen: toFen(pieces, sideToMove),
      moveCount: 0,
      phase: 'development' as MatchPhase,
      result: null,
    };
  },
  legalMoves() {
    return [];
  },

  deterministic(seed) {
    clock.deterministic = true;
    visualRng.reseed(seed);
  },
  async stepFrames(n, dtMs = 1000 / 60) {
    for (let i = 0; i < n; i++) {
      clock.tickFixed(dtMs / 1000);
      frame();
    }
  },
  setTimeScale(s) {
    clock.timeScale = s;
  },

  setCamera(pose) {
    rig.setPreset(pose);
    if (clock.deterministic) rig.snap();
  },
  setSilhouette,
  setHudVisible() {},
  perf() {
    const avg = frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length);
    return {
      fps: avg > 0 ? 1000 / avg : 0,
      frameMsP95: pct(frameTimes, 0.95),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      pixelRatio: renderer.getPixelRatio(),
    };
  },
  perfBegin() {
    perfWindow = [];
  },
  perfEnd() {
    const w = perfWindow ?? [];
    perfWindow = null;
    return {
      avgMs: w.reduce((a, b) => a + b, 0) / Math.max(1, w.length),
      p95Ms: pct(w, 0.95),
      worstMs: Math.max(0, ...w),
      frames: w.length,
    };
  },

  async scrubCapture(from, to, beat, t01) {
    if (!fxHooks.scrubCapture) throw new Error('choreography not integrated yet (wave 2)');
    return fxHooks.scrubCapture(from, to, beat, t01);
  },
  async audioProbe(cue) {
    if (!fxHooks.audioProbe) throw new Error('audio probe not registered');
    return fxHooks.audioProbe(cue);
  },

  debug: {},
};

window.__fx = fx;

// convenience: expose square helper for harness scripts
(window as unknown as Record<string, unknown>).__sq = sq;
