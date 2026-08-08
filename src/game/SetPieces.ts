/**
 * Match set pieces — the opening formation march and the checkmate finale.
 *
 * runIntro: both armies march in from off-board in narrative wave order
 * (soldiers → cannons → horses/elephants → chariots from the wings →
 * advisors → generals last), 8–12 s, skippable. Unit roots are translated
 * by a dedicated intro mover here (gaits via animationDirector, same
 * pattern as UnitManager.animateMove); the camera sweeps low-wide → the
 * default whole-board read, damped only.
 *
 * runFinale: losing general falls (death clip, slowed), camera pushes
 * toward the losing palace then drifts ~20° of azimuth while the winning
 * army's victory wave ripples outward from the winning general. Draws get
 * a quiet mutual bow instead.
 */
import * as THREE from 'three';
import { animationDirector } from '../anim/AnimationDirector';
import { boardToWorld } from '../core/config';
import { bus } from '../core/events';
import { fxHooks } from '../core/hooks';
import {
  PieceType,
  RED,
  type GameResult,
  type Piece,
  type Side,
} from '../core/types';
import { gaitSpeed, type UnitManager } from './UnitManager';

type Managed = NonNullable<ReturnType<UnitManager['unit']>>;

/** army rest facing (duplicated from UnitManager's module-local helper) */
function restYaw(side: Side): number {
  return side === RED ? Math.PI : 0;
}

/** UnitManager's march ease: accel/decel ramps, near-constant middle */
function marchEase(k: number): number {
  const ramp = 0.18;
  const e =
    k < ramp
      ? (k * k) / (2 * ramp * (1 - ramp))
      : k > 1 - ramp
        ? 1 - ((1 - k) * (1 - k)) / (2 * ramp * (1 - ramp))
        : (k - ramp / 2) / (1 - ramp);
  return Math.min(1, Math.max(0, e));
}

function smoothstep01(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return t * t * (3 - 2 * t);
}

function allUnits(units: UnitManager): Managed[] {
  const out: Managed[] = [];
  for (let id = 0; id < 32; id++) {
    const u = units.unit(id);
    if (u) out.push(u);
  }
  return out;
}

/** register a capture-harness hook so finales can be staged directly */
function registerDebug(units: UnitManager): void {
  if (typeof window === 'undefined' || !window.__fx) return;
  (window.__fx.debug as Record<string, unknown>)['setpiece'] = {
    finale: (result: GameResult) => runFinale(units, result),
  };
}

// ---------------------------------------------------------------------------
// intro march
// ---------------------------------------------------------------------------

type FootKind = 'foot' | 'hoof' | 'heavy' | 'wheel';

interface WaveDef {
  /** wave start on the intro timeline, seconds */
  t0: number;
  /** parade speed, world units / s */
  speed: number;
  /** drum cadence while the wave is marching, seconds between footfalls */
  cadence: number;
  foot: FootKind;
}

/** March order tells the story: soldiers, cannons, cavalry+elephants,
 *  chariots sweeping from the wings, advisors, generals last. */
const WAVES: Record<PieceType, WaveDef> = {
  [PieceType.Soldier]: { t0: 0.3, speed: 1.5, cadence: 0.5, foot: 'foot' },
  [PieceType.Cannon]: { t0: 1.6, speed: 1.15, cadence: 0.62, foot: 'wheel' },
  // horses start after the cannons clear the shared file (1/7) — at 3.2 a
  // horse noses the trebuchet's tail to ~0.15 world units mid-march
  [PieceType.Horse]: { t0: 3.9, speed: 2.1, cadence: 0.3, foot: 'hoof' },
  [PieceType.Elephant]: { t0: 3.7, speed: 1.45, cadence: 0.78, foot: 'heavy' },
  [PieceType.Chariot]: { t0: 4.6, speed: 2.7, cadence: 0.42, foot: 'wheel' },
  [PieceType.Advisor]: { t0: 5.9, speed: 1.55, cadence: 0.56, foot: 'foot' },
  [PieceType.General]: { t0: 6.8, speed: 1.05, cadence: 0.72, foot: 'foot' },
};

/** small per-unit stagger inside a wave, seconds */
function staggerOf(p: Piece): number {
  const sideLag = p.side === RED ? 0 : 0.12;
  switch (p.type) {
    case PieceType.Soldier:
      return sideLag + Math.abs(p.x - 4) * 0.05; // line bows slightly at the wings
    case PieceType.Cannon:
      return sideLag + (p.x < 4 ? 0 : 0.1);
    case PieceType.Horse:
    case PieceType.Elephant:
    case PieceType.Advisor:
      return sideLag + (p.x < 4 ? 0 : 0.14);
    case PieceType.Chariot:
      return sideLag + (p.x < 4 ? 0 : 0.16);
    default:
      return sideLag;
  }
}

/**
 * March start for a piece — ON the table rim, not beyond it. The table is
 * an elevated 案 with visible legs: starts past the rim had units striding
 * on thin air at the staging camera (round-2 defect). Units materialize at
 * the rim edge as their wave begins and every step lands on timber.
 */
function marchStart(p: Piece, home: THREE.Vector3): THREE.Vector3 {
  if (p.type === PieceType.Chariot) {
    // chariots sweep in laterally from the wings
    return new THREE.Vector3(p.x < 4 ? -4.75 : 4.75, 0, home.z);
  }
  // everyone else marches straight down their file from the near/far rim
  return new THREE.Vector3(home.x, 0, p.side === RED ? 5.25 : -5.25);
}

interface IntroMover {
  u: Managed;
  from: THREE.Vector3;
  to: THREE.Vector3;
  dist: number;
  start: number;
  dur: number;
  /** 0 waiting (hidden), 1 marching, 2 arrived */
  phase: 0 | 1 | 2;
  prevTravel: number;
  waveKey: string;
  foot: FootKind;
  /** travel interval [liftFrom, liftTo] where the unit rides at liftH to
   *  clear the raised rim frame; null when the path never crosses it */
  rim: [number, number] | null;
  liftH: number;
  lift: number;
}

/**
 * The table's raised rim frame around the silk panel (scene/board.ts
 * buildTable): outer edge ≈ table half extents (4.85 / 5.35 + bevel),
 * inner edge ≈ panel hole (4.53 / 5.03 − bevel), top ≈ y 0.054. Entry
 * paths cross it at y 0 and would clip straight through — so marchers get
 * a step-up beat: they rise before the rim line, ride level across it and
 * settle onto the silk on the far side.
 */
const RIM = {
  xInner: 4.5,
  xOuter: 4.9,
  zInner: 5.0,
  zOuter: 5.4,
  /** ramp lengths along the travel axis, world units */
  rampUp: 0.55,
  rampDown: 0.5,
  /** post-arrival settle rate for units whose ramp-down outlives the march */
  settleRate: 0.4,
};
/** clearance above the rim top per foot kind */
const RIM_LIFT: Record<FootKind, number> = { foot: 0.085, hoof: 0.1, heavy: 0.11, wheel: 0.11 };
/** longitudinal half-extent — the WHOLE unit stays clear while its center
 *  crosses the rim band (trebuchet sled / chariot wheels trail the root) */
const RIM_HALF_EXT: Record<FootKind, number> = { foot: 0.25, hoof: 0.5, heavy: 0.65, wheel: 0.65 };

/** lift interval along an axis-aligned march (both entry paths are) */
function rimCrossing(from: THREE.Vector3, foot: FootKind): [number, number] | null {
  const ext = RIM_HALF_EXT[foot];
  if (Math.abs(from.x) > RIM.xOuter) {
    // lateral wing entry — crosses the x band
    return [Math.abs(from.x) - RIM.xOuter - ext, Math.abs(from.x) - RIM.xInner + ext];
  }
  if (Math.abs(from.z) > RIM.zOuter) {
    // file entry — crosses the z band
    return [Math.abs(from.z) - RIM.zOuter - ext, Math.abs(from.z) - RIM.zInner + ext];
  }
  return null;
}

/** step-up profile: rise → level ride over the rim → settle to the silk */
function rimLiftAt(m: IntroMover, travel: number): number {
  if (!m.rim) return 0;
  const [a0, a1] = m.rim;
  if (travel < a0) return m.liftH * smoothstep01((travel - (a0 - RIM.rampUp)) / RIM.rampUp);
  if (travel <= a1) return m.liftH;
  return m.liftH * (1 - smoothstep01((travel - a1) / RIM.rampDown));
}

const INTRO_CAM_FROM = {
  azimuthDeg: 26,
  pitchDeg: 21,
  distance: 16.5,
  target: { x: 0, y: 0.25, z: 0.2 },
};
const INTRO_CAM_TO = {
  azimuthDeg: 0,
  pitchDeg: 50,
  distance: 13.2,
  target: { x: 0, y: 0, z: 0.4 },
};
const INTRO_CAM_SWEEP_S = 8.4;
/** global footfall throttle: at most ~8 events/s during the march */
const FOOTFALL_MIN_GAP = 0.13;

/**
 * March both armies in from off-board to their formation squares.
 * Resolves when the formation is set (or immediately when skipped via the
 * returned handle / ui:skipIntro).
 */
export function runIntro(
  units: UnitManager,
  pieces: readonly Piece[],
): { done: Promise<void>; skip: () => void } {
  registerDebug(units);
  const cam = fxHooks.cameraRig;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));

  // stage: formation snap, then push every unit off-board and hide it
  units.setPieces(pieces);
  const movers: IntroMover[] = [];
  for (const p of pieces) {
    const u = units.unit(p.id);
    if (!u) continue;
    const w = boardToWorld(p.x, p.y);
    const to = new THREE.Vector3(w.x, 0, w.z);
    const from = marchStart(p, to);
    const wave = WAVES[p.type];
    const dist = from.distanceTo(to);
    movers.push({
      u,
      from,
      to,
      dist,
      start: wave.t0 + staggerOf(p),
      dur: dist / wave.speed,
      phase: 0,
      prevTravel: 0,
      waveKey: `${p.side}-${p.type}`,
      foot: wave.foot,
      rim: rimCrossing(from, wave.foot),
      liftH: RIM_LIFT[wave.foot],
      lift: 0,
    });
    u.built.root.position.copy(from);
    u.built.root.visible = false;
  }
  const endT = movers.reduce((m, x) => Math.max(m, x.start + x.dur), 0) + 0.45;

  // no input lock: the guided sweep yields to the player's first orbit/zoom
  // (a hard multi-second lock fought the CameraRig watchdog and made the
  // camera feel dead — playtest feedback)
  const inputMark = cam?.userInputCount?.() ?? 0;
  cam?.setPreset({ ...INTRO_CAM_FROM, target: { ...INTRO_CAM_FROM.target } });

  let t = 0;
  let sweepDone = false;
  let lastFootfall = -1;
  const cadenceAcc = new Map<string, number>();
  let finished = false;

  const finish = (snapFormation: boolean): void => {
    if (finished) return;
    finished = true;
    fxHooks.updaters.delete(update);
    if (snapFormation) units.setPieces(pieces); // snap: positions, yaw, idle, visible
    // only steer back to the default read if the player never took over
    if ((cam?.userInputCount?.() ?? 0) === inputMark) cam?.setPreset('default');
    resolveDone();
  };

  const update = (dt: number): void => {
    t += dt;

    // the moment the player orbits/zooms, the guided sweep stands down
    if (!sweepDone && (cam?.userInputCount?.() ?? 0) !== inputMark) sweepDone = true;

    // camera: guided damped sweep low-wide → default whole-board read
    if (!sweepDone) {
      const s = smoothstep01(t / INTRO_CAM_SWEEP_S);
      cam?.setPreset({
        azimuthDeg: INTRO_CAM_FROM.azimuthDeg + (INTRO_CAM_TO.azimuthDeg - INTRO_CAM_FROM.azimuthDeg) * s,
        pitchDeg: INTRO_CAM_FROM.pitchDeg + (INTRO_CAM_TO.pitchDeg - INTRO_CAM_FROM.pitchDeg) * s,
        distance: INTRO_CAM_FROM.distance + (INTRO_CAM_TO.distance - INTRO_CAM_FROM.distance) * s,
        target: {
          x: 0,
          y: INTRO_CAM_FROM.target.y + (INTRO_CAM_TO.target.y - INTRO_CAM_FROM.target.y) * s,
          z: INTRO_CAM_FROM.target.z + (INTRO_CAM_TO.target.z - INTRO_CAM_FROM.target.z) * s,
        },
      });
      if (t >= INTRO_CAM_SWEEP_S) {
        sweepDone = true;
        cam?.setPreset('default');
      }
    }

    // movers
    const marchingWaves = new Map<string, IntroMover>();
    let allArrived = true;
    for (const m of movers) {
      if (m.phase === 2) {
        // ramp-down can outlive the march (targets near the rim) — settle
        // the residual lift in place; runs after units.update so it wins
        if (m.lift > 0.0005) {
          allArrived = false;
          m.lift = Math.max(0, m.lift - RIM.settleRate * dt);
          m.u.built.root.position.y = m.lift;
        }
        continue;
      }
      allArrived = false;
      const local = t - m.start;
      if (local < 0) continue;
      const u = m.u;
      const id = String(u.piece.id);
      if (m.phase === 0) {
        m.phase = 1;
        u.built.root.visible = true;
        // face travel direction ourselves; keep UnitManager's yaw spring quiet
        const dir = m.to.clone().sub(m.from);
        const yaw = Math.atan2(dir.x, dir.z);
        u.yaw = u.yawTarget = yaw;
        u.built.root.rotation.y = yaw;
        if (u.animKind === 'humanoid') {
          // parade speeds exceed the natural gait — scale the clip so foot
          // cadence matches translation (zero skate, hurried-march read)
          const wave = WAVES[u.piece.type];
          const ts = Math.max(0.7, Math.min(2.6, wave.speed / gaitSpeed(u.piece.type)));
          animationDirector.setState(id, 'walk', { fade: 0.12, timeScale: ts });
        } else if (u.animKind === 'horse' || u.animKind === 'elephant')
          animationDirector.setState(id, 'walk', { fade: 0.16 });
      }
      const k = Math.min(1, local / m.dur);
      const travel = marchEase(k) * m.dist;
      u.built.root.position.copy(m.from).lerp(m.to, travel / m.dist);
      m.lift = rimLiftAt(m, travel);
      u.built.root.position.y = m.lift;
      for (const wheel of u.wheels) wheel.updateFromTravel(travel - m.prevTravel);
      m.prevTravel = travel;
      if (k >= 1) {
        m.phase = 2;
        u.built.root.position.copy(m.to);
        u.built.root.position.y = m.lift;
        u.yawTarget = restYaw(u.piece.side); // spring turns to rest facing
        if (u.animKind !== 'none') animationDirector.setState(id, 'idle', { fade: 0.25 });
      } else if (!marchingWaves.has(m.waveKey)) {
        marchingWaves.set(m.waveKey, m);
      }
    }

    // sparse footfalls per marching wave, globally throttled for the drums
    for (const [key, rep] of marchingWaves) {
      const wave = WAVES[rep.u.piece.type];
      const acc = (cadenceAcc.get(key) ?? wave.cadence * 0.6) + dt;
      if (acc >= wave.cadence && t - lastFootfall >= FOOTFALL_MIN_GAP) {
        cadenceAcc.set(key, 0);
        lastFootfall = t;
        bus.emit('unit:footfall', { pieceId: rep.u.piece.id, kind: rep.foot });
      } else {
        cadenceAcc.set(key, acc);
      }
    }

    if (allArrived && t >= endT) finish(false);
  };

  fxHooks.updaters.add(update);
  return { done, skip: () => finish(true) };
}

// ---------------------------------------------------------------------------
// finale
// ---------------------------------------------------------------------------

const FINALE = {
  fallDelayS: 0.28,
  fallTimeScale: 0.65,
  shakeAtS: 1.55,
  driftStartS: 1.6,
  driftDurS: 4.0,
  driftDeg: 20,
  releaseAtS: 5.9,
  endS: 6.3,
  /** wave starts just after the fall thuds (shakeAtS) so it reads while the
   *  camera is still close and drifting */
  rippleBaseS: 1.7,
  ripplePerSquareS: 0.17,
};

/** The terminal set piece: losing general falls, winners raise weapons. */
export function runFinale(units: UnitManager, result: GameResult): Promise<void> {
  registerDebug(units);
  if (result.winner === -1) return runDrawBow(units);
  return runVictoryFall(units, result.winner);
}

function runVictoryFall(units: UnitManager, winner: Side): Promise<void> {
  const cam = fxHooks.cameraRig;
  const all = allUnits(units);
  const loserGen =
    all.find((u) => u.piece.alive && u.piece.side !== winner && u.piece.type === PieceType.General) ??
    null;
  const winGen =
    all.find((u) => u.piece.alive && u.piece.side === winner && u.piece.type === PieceType.General) ??
    null;

  // slow push toward the losing palace — a guided cut, NOT an input lock:
  // the player may orbit during the finale (locks past 4s trip the rig
  // watchdog and read as a dead camera — playtest feedback)
  const gp = loserGen ? loserGen.built.root.position : new THREE.Vector3(0, 0, -3.5);
  const loserSide: Side = winner === RED ? 1 : 0;
  // wide enough that nearby winners stay in frame for the victory ripple,
  // target nudged toward mid-board off the fallen general
  const pose = {
    azimuthDeg: loserSide === RED ? 164 : 16,
    pitchDeg: 33,
    distance: 9.4,
    target: { x: gp.x, y: 0.45, z: gp.z * 0.74 },
  };
  const release = cam?.cutTo(pose, { lock: false }) ?? ((): void => {});

  // the winning army resets to idle so the victory wave can ripple outward
  // (GameController.endPose already flipped them all to victory at once)
  interface RippleEntry {
    u: Managed;
    at: number;
    fired: boolean;
  }
  const ripple: RippleEntry[] = [];
  for (const u of all) {
    if (!u.piece.alive || u.piece.side !== winner || u.animKind !== 'humanoid') continue;
    animationDirector.setState(String(u.piece.id), 'idle', { fade: 0.08, restart: true });
    const d = winGen
      ? Math.hypot(u.piece.x - winGen.piece.x, u.piece.y - winGen.piece.y)
      : 0;
    ripple.push({ u, at: FINALE.rippleBaseS + d * FINALE.ripplePerSquareS, fired: false });
  }

  return new Promise<void>((resolve) => {
    let t = 0;
    let fallFired = false;
    let shakeFired = false;
    let released = false;
    const update = (dt: number): void => {
      t += dt;
      if (!fallFired && t >= FINALE.fallDelayS) {
        fallFired = true;
        if (loserGen && loserGen.animKind === 'humanoid') {
          animationDirector.setState(String(loserGen.piece.id), 'death', {
            timeScale: FINALE.fallTimeScale,
          });
        }
      }
      if (!shakeFired && t >= FINALE.shakeAtS) {
        shakeFired = true;
        cam?.shake(0.025);
      }
      for (const r of ripple) {
        if (!r.fired && t >= r.at) {
          r.fired = true;
          animationDirector.setState(String(r.u.piece.id), 'victory', {
            restart: true,
            fade: 0.18,
          });
        }
      }
      // gentle orbital drift while the wave ripples
      if (t >= FINALE.driftStartS && t < FINALE.driftStartS + FINALE.driftDurS) {
        const k = (t - FINALE.driftStartS) / FINALE.driftDurS;
        cam?.setPreset({ ...pose, azimuthDeg: pose.azimuthDeg + FINALE.driftDeg * smoothstep01(k) });
      }
      if (!released && t >= FINALE.releaseAtS) {
        released = true;
        release(); // popPose — the HUD end panel sits over the sprung-back read
      }
      if (t >= FINALE.endS) {
        fxHooks.updaters.delete(update);
        resolve();
      }
    };
    fxHooks.updaters.add(update);
  });
}

// --- draw: both generals lower weapons and exchange a quiet bow ------------

const BOW = {
  upStartS: 0.5,
  upEndS: 1.6,
  downStartS: 3.2,
  downEndS: 4.2,
  endS: 4.7,
};

function bow01(t: number): number {
  if (t < BOW.upStartS) return 0;
  if (t < BOW.upEndS) return smoothstep01((t - BOW.upStartS) / (BOW.upEndS - BOW.upStartS));
  if (t < BOW.downStartS) return 1;
  if (t < BOW.downEndS)
    return 1 - smoothstep01((t - BOW.downStartS) / (BOW.downEndS - BOW.downStartS));
  return 0;
}

function runDrawBow(units: UnitManager): Promise<void> {
  const cam = fxHooks.cameraRig;
  const gens = allUnits(units).filter(
    (u) => u.piece.alive && u.piece.type === PieceType.General && u.animKind === 'humanoid',
  );
  // quiet side-on framing, auto-releases; no input lock (short bow, but the
  // player keeps the camera — consistent with the finale)
  cam?.cutTo(
    { azimuthDeg: 78, pitchDeg: 22, distance: 10.5, target: { x: 0, y: 0.5, z: 0 } },
    { holdS: BOW.downEndS, lock: false },
  );
  return new Promise<void>((resolve) => {
    let t = 0;
    const update = (dt: number): void => {
      t += dt;
      // post-mixer additive offsets (our updater runs after units.update)
      const b = bow01(t);
      if (b > 0) {
        for (const g of gens) {
          const B = g.built.bones;
          B.spine1.rotation.x += b * 0.3;
          B.spine2.rotation.x += b * 0.26;
          B.head.rotation.x += b * 0.2;
          B.upperArmR.rotation.x += b * 0.42; // weapon lowers with the arm
        }
      }
      if (t >= BOW.endS) {
        fxHooks.updaters.delete(update);
        resolve();
      }
    };
    fxHooks.updaters.add(update);
  });
}
