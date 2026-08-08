/**
 * Bootstrap + main loop + input routing + __fx capture API.
 *
 * Owns: renderer/pipeline lifecycle, the frame loop (real + deterministic
 * stepping), pointer routing (HUD first, then board picking), silhouette
 * mode, adaptive DPR, and wiring every subsystem together. Game logic
 * lives in game/GameController; visuals in their subsystem modules.
 */
import * as THREE from 'three';
import { clock } from './core/clock';
import { visualRng } from './core/rng';
import { BOARD, RENDER } from './core/config';
import { bus } from './core/events';
import { fxHooks, type MountContext } from './core/hooks';
import { parseFen, START_FEN } from './core/notation';
import {
  FILES,
  RANKS,
  RED,
  sq,
  sqX,
  sqY,
  unitKind,
  type Difficulty,
  type PieceType,
  type Side,
} from './core/types';
import type { FxApi } from './core/testApi';
import { getLang, setLang, type Lang } from './core/i18n';
import { setGongbiTime } from './render/GongbiMaterial';
import { makeFlatMaterial } from './render/GongbiMaterial';
import { GongbiPipeline } from './render/composer';
import { CascadeSun, registerActiveSun } from './render/shadows';
import { updateOutlineView } from './render/outlines';
import { AdaptiveDpr } from './render/adaptiveDpr';
import { CameraRig } from './scene/CameraRig';
import { BoardObject } from './scene/board';
import { Backdrop } from './scene/backdrop';
import { LightRig } from './scene/environment';
import { UnitManager } from './game/UnitManager';
import { GameController } from './game/GameController';
import { ShowcaseStage } from './game/showcase';
import { Hud, type HudAction } from './hud/Hud';
import { diagramKeys, diagramProbe } from './hud/codex';
import { AudioEngine, probeCue } from './audio/AudioEngine';
import { Underscore } from './audio/underscore';
import { wireAudio } from './audio/wiring';

// ---------------------------------------------------------------------------
// renderer + scene shell
// ---------------------------------------------------------------------------
const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;
renderer.setPixelRatio(Math.min(devicePixelRatio, RENDER.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xbfb49a);

const rig = new CameraRig(innerWidth / innerHeight);
rig.attachInput(renderer.domElement, {
  // dblclick-to-reset only when the dblclick hit nothing: a board square
  // keeps meaning select, a HUD control keeps its action
  hitTest: (x, y) => (hud?.hitTest(x, y) ?? null) !== null || squareAt(x, y) !== null,
});

const params = new URLSearchParams(location.search);
const DEBUG_STAGES = ['gallery', 'anim', 'hud', 'audio', 'render'] as const;
const debugMode = DEBUG_STAGES.some((k) => params.has(k));

// ---------------------------------------------------------------------------
// world
// ---------------------------------------------------------------------------
const world = new THREE.Group();
world.name = 'game-world';
scene.add(world);

const board = new BoardObject();
world.add(board.root);
const backdrop = new Backdrop();
world.add(backdrop.root);
const sun = new CascadeSun(renderer);
registerActiveSun(sun);
scene.add(sun.group);
const lightRig = new LightRig({ backdrop, board });
const units = new UnitManager();
world.add(units.root);
const controller = new GameController(units);
// codex 3D showcase — hides `world` and mounts one unit while the 图鉴
// screen is open (input routed to it from the pointer handlers below)
const showcase = new ShowcaseStage(scene, world);

bus.on('game:phase', ({ phase }) => lightRig.setPhase(phase, clock.deterministic));

// ---------------------------------------------------------------------------
// render pipeline + adaptive DPR
// ---------------------------------------------------------------------------
fxHooks.cameraRig = rig;
const pipeline = new GongbiPipeline(renderer, scene, rig.camera);
const adaptive = new AdaptiveDpr(
  (dpr) => pipeline.setSize(innerWidth, innerHeight, Math.min(dpr, devicePixelRatio)),
  // rAF-delta feeding per render/debugStage findings: at 60Hz vsync the
  // delta EMA floors at ~16.7ms, so recovery must trigger below 0.9×20=18ms
  // (the default 0.65×budget=13ms would make every step-down permanent)
  { budgetMs: 20, upFraction: 0.9, log: false },
);

// ---------------------------------------------------------------------------
// HUD + audio (game mode only — debug stages drive their own)
// ---------------------------------------------------------------------------
let hud: Hud | null = null;
let audio: AudioEngine | null = null;
if (!debugMode) {
  hud = new Hud(document.getElementById('hud') as HTMLCanvasElement);
  audio = new AudioEngine();
  const underscore = new Underscore();
  wireAudio(audio, underscore);
  fxHooks.audioProbe = (cue) => probeCue(cue);
  const unlock = () => audio!.unlock();
  addEventListener('pointerdown', unlock, { once: false });
  addEventListener('keydown', unlock, { once: false });
  hud.showMenu(controller.hasSave());
} else if (!params.has('hud')) {
  // hide the game HUD canvas for non-HUD debug stages only; the ?hud stage
  // mounts its own Hud / glyph sheet onto this same canvas and needs it shown
  (document.getElementById('hud') as HTMLCanvasElement).style.display = 'none';
}

// ---------------------------------------------------------------------------
// board interaction: selection marks, check pulse, hint flash, hover lift
// ---------------------------------------------------------------------------
let selectedId: number | null = null;
let hoveredId: number | null = null;
let checkPulsedSquare: number | null = null;
let hintClearAt = -1;

bus.on('select', ({ piece, legalTargets }) => {
  board.clearMarks();
  if (selectedId !== null) units.setLift(selectedId, null);
  selectedId = piece?.id ?? null;
  if (piece) {
    units.setLift(piece.id, 0.055);
    const caps = legalTargets.filter((s) => controller.pieceAt(sqX(s), sqY(s)));
    const moves = legalTargets.filter((s) => !controller.pieceAt(sqX(s), sqY(s)));
    if (moves.length) board.markSquares(moves, 'move');
    if (caps.length) board.markSquares(caps, 'capture');
  }
});
bus.on('move:made', () => {
  board.clearMarks();
  if (selectedId !== null) units.setLift(selectedId, null);
  selectedId = null;
});
bus.on('check', ({ generalSquare }) => {
  if (checkPulsedSquare !== null) board.pulseSquare(checkPulsedSquare, false);
  checkPulsedSquare = generalSquare;
  board.pulseSquare(generalSquare, true);
});
bus.on('check:cleared', () => {
  if (checkPulsedSquare !== null) board.pulseSquare(checkPulsedSquare, false);
  checkPulsedSquare = null;
});
bus.on('hint', ({ move }) => {
  board.markSquares([move.from, move.to], 'capture');
  hintClearAt = clock.t + 1.5;
});

// ---------------------------------------------------------------------------
// pointer routing: HUD buttons first, then board picking
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const ndc = new THREE.Vector2();
const hitPoint = new THREE.Vector3();

function squareAt(clientX: number, clientY: number): number | null {
  ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, rig.camera);
  if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return null;
  const fx = hitPoint.x / BOARD.spacing + (FILES - 1) / 2;
  const fy = (RANKS - 1) / 2 - hitPoint.z / BOARD.spacing;
  const x = Math.round(fx);
  const y = Math.round(fy);
  if (x < 0 || x >= FILES || y < 0 || y >= RANKS) return null;
  if (Math.abs(fx - x) > 0.44 || Math.abs(fy - y) > 0.44) return null;
  return sq(x, y);
}

/** current codex selection as a buildable unit design */
function codexKind(): ReturnType<typeof unitKind> {
  return unitKind(hud!.state.codexArmy, hud!.state.codexTab);
}

/** true while a full-screen overlay (codex/rules) owns the pointer */
function overlayOpen(): boolean {
  const s = hud?.state.screen;
  return s === 'codex' || s === 'rules';
}

function handleHudAction(action: HudAction): void {
  // codex piece tabs (codex-tab-0 .. codex-tab-6)
  if (action.startsWith('codex-tab-')) {
    hud?.setCodexTab(Number(action.slice('codex-tab-'.length)) as PieceType);
    showcase.show(codexKind());
    return;
  }
  switch (action) {
    case 'codex-open':
      hud?.openCodex('menu');
      showcase.enter(codexKind());
      return;
    case 'codex-open-play':
      hud?.openCodex('play');
      showcase.enter(codexKind());
      return;
    case 'codex-exit':
      showcase.exit();
      hud?.closeOverlay();
      return;
    case 'codex-army-han':
      hud?.setCodexArmy(RED);
      showcase.show(codexKind());
      return;
    case 'codex-army-chu':
      hud?.setCodexArmy(1 as Side);
      showcase.show(codexKind());
      return;
    case 'rules-open':
      hud?.openRules(hud.state.screen === 'play' ? 'play' : 'menu');
      return;
    case 'rules-exit':
      hud?.closeOverlay();
      return;
    case 'rules-prev':
      hud?.rulesStep(-1);
      return;
    case 'rules-next':
      hud?.rulesStep(1);
      return;
    case 'lang-toggle':
      // setLang emits ui:lang — the HUD (and every text cache) reacts there
      setLang(getLang() === 'zh' ? 'en' : 'zh');
      return;
  }
  switch (action) {
    case 'takeback':
      bus.emit('ui:takeback', {});
      break;
    case 'hint':
      bus.emit('ui:hint', {});
      break;
    case 'sound':
      controller.soundOn = !controller.soundOn;
      bus.emit('ui:sound', { on: controller.soundOn });
      break;
    case 'newgame':
      hud?.showMenu(controller.hasSave());
      break;
    case 'menu-easy':
      startGame('easy');
      break;
    case 'menu-medium':
      startGame('medium');
      break;
    case 'menu-hard':
      startGame('hard');
      break;
    case 'menu-resume':
      controller.newGame('medium', { resume: true });
      break;
    case 'end-new':
      hud?.showMenu(false);
      break;
    case 'skip-intro':
      bus.emit('ui:skipIntro', {});
      break;
    case 'end-review':
      bus.emit('ui:enterReview', {});
      break;
    case 'review-prev':
      bus.emit('ui:reviewStep', { dir: -1 });
      break;
    case 'review-next':
      bus.emit('ui:reviewStep', { dir: 1 });
      break;
    case 'review-exit':
      bus.emit('ui:exitReview', {});
      break;
  }
}

function startGame(d: Difficulty, opts: { intro?: boolean } = {}): void {
  const wantIntro = opts.intro ?? !clock.deterministic;
  if (!wantIntro) {
    controller.newGame(d);
    return;
  }
  void (async () => {
    const { runIntro } = await import('./game/SetPieces');
    controller.newGame(d);
    const pieces = parseFen(START_FEN).pieces;
    bus.emit('intro:start', {});
    const intro = runIntro(units, pieces);
    const un = bus.on('ui:skipIntro', () => intro.skip());
    await intro.done;
    un();
    bus.emit('intro:end', { skipped: false });
  })();
}
bus.on('game:end', ({ result }) => {
  void (async () => {
    // the result card waits for the finale set piece (general's fall +
    // victory ripple) so the modal never occludes it; play-chrome buttons
    // (新局 etc.) stay reachable underneath for impatient players
    try {
      const { runFinale } = await import('./game/SetPieces');
      await runFinale(units, result);
    } finally {
      hud?.showEnd();
    }
  })();
});
if (!debugMode) import('./game/review').then((m) => m.setupReview(controller, units, board, hud!));

let downX = 0;
let downY = 0;
renderer.domElement.addEventListener('pointermove', (e) => {
  hud?.pointerMove(e.clientX, e.clientY);
  const overHud = hud?.hitTest(e.clientX, e.clientY) ?? null;
  if (overlayOpen()) {
    // codex/rules own the pointer: board hover is paused; codex drags spin
    // the showcased unit (the camera rig is locked by the showcase)
    showcase.dragMove(e.clientX);
    renderer.domElement.style.cursor = overHud ? 'pointer' : 'default';
    return;
  }
  const square = overHud ? null : squareAt(e.clientX, e.clientY);
  controller.hoverSquare(square);
  const piece = square !== null ? controller.pieceAt(sqX(square), sqY(square)) : null;
  const newHover = piece && piece.side === controller.humanSide ? piece.id : null;
  if (newHover !== hoveredId) {
    if (hoveredId !== null && hoveredId !== selectedId) units.setLift(hoveredId, null);
    hoveredId = newHover;
    if (hoveredId !== null && hoveredId !== selectedId) units.setLift(hoveredId, 0.03);
  }
  renderer.domElement.style.cursor = overHud || newHover !== null ? 'pointer' : 'default';
});
renderer.domElement.addEventListener('pointerdown', (e) => {
  downX = e.clientX;
  downY = e.clientY;
  hud?.pointerDown(e.clientX, e.clientY);
  // free-space drags on the codex screen rotate the showcased unit
  if (hud?.state.screen === 'codex' && hud.hitTest(e.clientX, e.clientY) === null) {
    showcase.beginDrag(e.clientX);
  }
});
renderer.domElement.addEventListener('pointerup', (e) => {
  showcase.endDrag();
  const action = hud?.pointerUp(e.clientX, e.clientY) ?? null;
  if (action) {
    handleHudAction(action);
    return;
  }
  if (overlayOpen()) return; // board input is paused under the overlays
  if (e.button !== 0) return;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return; // drag, not click
  const square = squareAt(e.clientX, e.clientY);
  if (square !== null) controller.clickSquare(square);
});
// codex zoom — the camera rig's own wheel handler is a no-op while the
// showcase holds the rig lock, so this listener owns the wheel there
renderer.domElement.addEventListener('wheel', (e) => {
  if (hud?.state.screen === 'codex') showcase.wheel(e.deltaY, e.deltaMode);
});

// ---------------------------------------------------------------------------
// debug stages
// ---------------------------------------------------------------------------
const mountCtx: MountContext = {
  scene,
  worldRoot: world,
  camera: rig.camera,
  setCameraPreset: (pose) => rig.setPreset(pose as Parameters<CameraRig['setPreset']>[0]),
  renderer,
};
if (params.has('gallery')) import('./characters/gallery').then((m) => m.mount(mountCtx));
if (params.has('anim')) import('./anim/debugStage').then((m) => m.mount(mountCtx));
if (params.has('hud')) import('./hud/debugStage').then((m) => m.mount(mountCtx));
if (params.has('audio')) import('./audio/debugStage').then((m) => m.mount(mountCtx));
if (params.has('render')) import('./render/debugStage').then((m) => m.mount(mountCtx));

// ---------------------------------------------------------------------------
// silhouette mode
// ---------------------------------------------------------------------------
const silhouetteBlack = makeFlatMaterial(0x000000);
const silhouetteWhite = makeFlatMaterial(0xf5f0e4);
let silhouetteOn = false;
const savedMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
const savedVis = new Map<THREE.Object3D, boolean>();

/** swap materials for every mesh not yet claimed by silhouette mode — run
 * again each frame while the mode is on, so meshes created AFTER the toggle
 * (rebuilt gallery rows, respawned units, particles) join the mode instead
 * of rendering full-colour against the paper ground */
function applySilhouette(): void {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const tag = o.userData.silhouette as string | undefined;
    if (tag === 'hide') {
      if (!savedVis.has(o)) savedVis.set(o, o.visible);
      o.visible = false;
      return;
    }
    if (!mesh.isMesh || savedMats.has(mesh)) return;
    savedMats.set(mesh, mesh.material);
    mesh.material = tag === 'unit' ? silhouetteBlack : silhouetteWhite;
  });
}

function setSilhouette(on: boolean): void {
  if (on === silhouetteOn) return;
  silhouetteOn = on;
  if (on) {
    applySilhouette();
    hud?.setVisible(false);
  } else {
    for (const [mesh, mat] of savedMats) mesh.material = mat;
    for (const [o, v] of savedVis) o.visible = v;
    savedMats.clear();
    savedVis.clear();
    hud?.setVisible(true);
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
    adaptive.noteFrame(dt);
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
  renderer.info.reset();
  const dt = clock.dt;
  units.update(dt);
  board.update(dt);
  backdrop.update(dt);
  lightRig.update(dt);
  for (const u of fxHooks.updaters) u(dt);
  hud?.update(dt);
  rig.update(dt);
  sun.update(rig.targetWorld);
  setGongbiTime(clock.t);
  updateOutlineView(rig.camera, innerHeight);
  if (hintClearAt > 0 && clock.t > hintClearAt) {
    hintClearAt = -1;
    board.clearMarks();
  }
  if (silhouetteOn) {
    applySilhouette(); // meshes born since the toggle join the mode
    renderer.render(scene, rig.camera);
  } else {
    pipeline.render(dt);
  }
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
  pipeline.setSize(innerWidth, innerHeight, adaptive.dpr);
  rig.camera.aspect = innerWidth / innerHeight;
  rig.camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------------------
// __fx — capture/test API
// ---------------------------------------------------------------------------
let readyResolve: () => void;
const readyPromise = new Promise<void>((res) => (readyResolve = res));
requestAnimationFrame(() => requestAnimationFrame(() => readyResolve()));

const fx: FxApi = {
  ready: () => readyPromise,

  setPosition(fen) {
    controller.setPosition(fen);
  },
  async move(from, to, opts) {
    const targets = controller.legalTargets(from);
    if (!targets.includes(to)) throw new Error(`illegal move ${from}->${to}`);
    const move = { from, to, captured: -1 };
    if (opts?.animate === false) controller.snapMove(move);
    else await controller.playMove(move, false);
  },
  async aiMove() {
    await controller.aiTurn();
  },
  setDifficulty(d) {
    controller.difficulty = d;
  },
  forcePhase(phase) {
    controller.forcePhase(phase);
  },
  skipIntro() {
    bus.emit('ui:skipIntro', {});
  },
  newGame(difficulty = 'medium', opts) {
    startGame(difficulty, { intro: opts?.intro ?? false });
  },
  state() {
    const s = controller.state();
    return { fen: s.fen, moveCount: s.moveCount, phase: s.phase, result: s.result };
  },
  legalMoves(square) {
    return controller.legalTargets(square);
  },

  deterministic(seed) {
    clock.deterministic = true;
    visualRng.reseed(seed);
    // harness-driven sessions need a live match without menu interaction
    if (!debugMode && controller.records_().length === 0 && !controller.resultOf()) {
      controller.newGame('medium');
    }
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
  setHudVisible(on) {
    hud?.setVisible(on);
  },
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
(window as unknown as Record<string, unknown>).__sq = sq;

// performance-owner hooks: live renderer memory counts (leak checks) and
// the main adaptive-DPR governor (synthetic ladder verification)
fx.debug.perf = {
  memory: () => ({
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
  }),
  adaptive: {
    dpr: () => adaptive.dpr,
    ema: () => adaptive.emaMs,
    note: (ms: number) => adaptive.noteFrame(ms),
    history: () => adaptive.history.slice(),
  },
};

// HUD snapshot probe (fix verification: record timing, end-card gating)
fx.debug.hud = {
  state: () =>
    hud
      ? {
          screen: hud.state.screen,
          moves: hud.state.moves.map((m) => m.label),
          result: hud.state.result,
          codexTab: hud.state.codexTab,
          codexArmy: hud.state.codexArmy,
          rulesPage: hud.state.rulesPage,
        }
      : null,
  // harness drivers for flows that normally require pointer input
  menu: () => hud?.showMenu(controller.hasSave()),
  act: (action: string) => hud && handleHudAction(action as HudAction),
  hitTest: (x: number, y: number) => hud?.hitTest(x, y) ?? null,
  buttons: () => hud?.buttonRects() ?? [],
  /** move labels exactly as the record panel renders them (lang-aware) */
  recordLabels: () => hud?.recordLabels() ?? [],
};

// language probes (i18n verification: toggle + WXF record assertions)
fx.debug.i18n = {
  lang: () => getLang(),
  set: (l: Lang) => setLang(l),
};

// codex probes: showcase pose + engine-derived diagram verification
fx.debug.codex = {
  showcase: () => showcase.probe(),
  diagram: (key: string) => diagramProbe(key),
  diagramKeys: () => diagramKeys(),
};

// harness hooks for controller flows that normally require pointer input
fx.debug.game = {
  takeback: () => bus.emit('ui:takeback', {}),
  hint: () => bus.emit('ui:hint', {}),
  resume: () => controller.newGame('medium', { resume: true }),
  hasSave: () => controller.hasSave(),
  busy: () => controller.isBusy(),
  records: () => controller.records_().map((r) => ({ label: r.label, check: r.check })),
  searching: () => (controller as unknown as { searching: boolean }).searching,
  clickSquare: (s: number) => controller.clickSquare(s),
};

// behind the start menu, show the armies standing in formation
if (!debugMode) {
  units.setPieces(parseFen(START_FEN).pieces);
}
void RED;
