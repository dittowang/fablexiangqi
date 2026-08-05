/**
 * Animation debug stage (?anim=1) — owned by the animation system.
 *
 * Mounts a debug rig (humanoid / horse / elephant) on a line grid, plays
 * clips through the shared AnimationDirector, and translates the rig across
 * the grid at the clip's own cadence during walk/canter so foot-plant vs
 * ground-travel consistency is VISIBLE (planted feet must hold their grid
 * line — zero slide).
 *
 * URL params:
 *   &kind=humanoid|horse|elephant   (default humanoid)
 *   &clip=idle|walk|attack|hit|death|victory|canter   (default idle)
 *   &stride=<mult>   stride-length multiplier on the gait defaults
 *   &burst=1         fire a pigment burst every 1.5 s
 *   &travel=0        disable the walk translation (treadmill in place)
 *
 * Debug API (capture harness): window.__fx.debug.anim =
 *   { set(kind, clip), scrub(clip, t01), state(), burstNow(), markers }
 */
import * as THREE from 'three';
import { fxHooks, type MountContext } from '../core/hooks';
import type {} from '../core/testApi'; // window.__fx global declaration
import { AZURITE, CINNABAR, GOLD, INK, MALACHITE_PALE, SHELL_WHITE } from '../core/palette';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import { animationDirector, type ClipName } from './AnimationDirector';
import { rigFromObject } from './clips';
import { buildDebugHumanoid, buildDebugQuadruped, type DebugRig } from './debugRigs';
import { humanoidClipSet, makeBreathLayer, DEFAULT_WALK } from './humanoidClips';
import {
  ELEPHANT_WALK,
  HORSE_CANTER,
  HORSE_WALK,
  elephantWalkClip,
  horseCanterClip,
  horseWalkClip,
  quadIdleClip,
  type GaitParams,
} from './quadrupedClips';
import { FootPlantController, HandOnPropController, type FootChain } from './ik';
import { PigmentBurstSystem } from './particles';

type Kind = 'humanoid' | 'horse' | 'elephant';

const UNIT_ID = 'debug';
const GRID_HALF_X = 5;
const BURST_COLORS = [CINNABAR, GOLD, AZURITE, SHELL_WHITE, MALACHITE_PALE];

interface StageUnit {
  kind: Kind;
  mover: THREE.Group;
  rig: DebugRig;
  footPlant: FootPlantController;
  travelSpeedFor(clip: ClipName): { dist: number; t: number } | null;
}

export function mount(ctx: MountContext): void {
  const params = new URLSearchParams(location.search);
  const strideMult = parseFloat(params.get('stride') ?? '1') || 1;
  const travelOn = params.get('travel') !== '0';

  // the placeholder board would bury the debug rig — hide it for this stage
  ctx.worldRoot.visible = false;

  const stage = new THREE.Group();
  stage.name = 'anim-debug-stage';
  ctx.scene.add(stage);

  // ---- ground + line grid -------------------------------------------------
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * GRID_HALF_X + 4, 10), makeGongbiMaterial('stone'));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.012;
  ground.userData.silhouette = 'ground';
  stage.add(ground);

  const gridPts: number[] = [];
  for (let x = -GRID_HALF_X; x <= GRID_HALF_X; x++) gridPts.push(x, 0.004, -4, x, 0.004, 4);
  for (let z = -4; z <= 4; z++) gridPts.push(-GRID_HALF_X, 0.004, z, GRID_HALF_X, 0.004, z);
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
  // flat ink line material — debug-only measuring grid (gongbi line language)
  const grid = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: INK }));
  grid.userData.silhouette = 'hide';
  stage.add(grid);

  // ---- particles ----------------------------------------------------------
  const particles = new PigmentBurstSystem();
  stage.add(particles.group);

  // ---- unit building ------------------------------------------------------
  let unit: StageUnit | null = null;
  let currentClip: ClipName = 'idle';

  function walkGait(base: GaitParams): GaitParams {
    return { cadenceHz: base.cadenceHz, strideLen: base.strideLen * strideMult };
  }

  function buildUnit(kind: Kind): StageUnit {
    const mover = new THREE.Group();
    mover.name = 'debug-mover';

    if (kind === 'humanoid') {
      const rig = buildDebugHumanoid(0.62);
      mover.add(rig.root);
      stage.add(mover);
      const m = rig.humanoid!;
      const clipRig = rigFromObject(rig.root);
      const walkP = { ...DEFAULT_WALK, strideLen: DEFAULT_WALK.strideLen * strideMult };
      const clips = humanoidClipSet(m, clipRig, walkP);
      const B = rig.bones;
      const feet: FootChain[] = [
        { a: B.get('thighL')!, b: B.get('shinL')!, foot: B.get('footL')!, poleLocal: new THREE.Vector3(0, 0, 1) },
        { a: B.get('thighR')!, b: B.get('shinR')!, foot: B.get('footR')!, poleLocal: new THREE.Vector3(0, 0, 1) },
      ];
      const footPlant = new FootPlantController(rig.root, feet);
      // left hand grips the spear haft above the right hand — never detaches
      const handOnProp = new HandOnPropController(rig.root, [
        {
          a: B.get('upperArmL')!,
          b: B.get('forearmL')!,
          hand: B.get('handL')!,
          prop: B.get('prop')!,
          gripOffset: new THREE.Vector3(0, 0.18 * m.height, 0),
          poleLocal: new THREE.Vector3(0.4, -0.5, -1).normalize(),
        },
      ]);
      animationDirector.registerUnit(UNIT_ID, {
        root: rig.root,
        clips,
        kind: 'humanoid',
        additive: [makeBreathLayer(m, clipRig)],
        footPlant,
        handOnProp,
        // walk: left arm swings free (counter-swing shows); attack: authored
        // lead-arm sweep, rear grip would out-reach the thrust
        handPropWeight: { death: 0, hit: 0.6, walk: 0, attack: 0 },
      });
      const travel = clips.walk.userData as { travel?: { cycleDist: number; cycleT: number } };
      return {
        kind,
        mover,
        rig,
        footPlant,
        travelSpeedFor: (c) => (c === 'walk' && travel.travel ? { dist: travel.travel.cycleDist, t: travel.travel.cycleT } : null),
      };
    }

    const rig = buildDebugQuadruped(kind);
    mover.add(rig.root);
    stage.add(mover);
    const m = rig.quad!;
    const clipRig = rigFromObject(rig.root);
    const clips: Partial<Record<ClipName, THREE.AnimationClip>> = { idle: quadIdleClip(kind, m, clipRig) };
    if (kind === 'horse') {
      clips.walk = horseWalkClip(m, clipRig, walkGait(HORSE_WALK));
      clips.canter = horseCanterClip(m, clipRig, walkGait(HORSE_CANTER));
    } else {
      clips.walk = elephantWalkClip(m, clipRig, walkGait(ELEPHANT_WALK));
    }
    const B = rig.bones;
    const feet: FootChain[] = ['legFL', 'legFR', 'legBL', 'legBR'].map((leg) => ({
      a: B.get(`${leg}1`)!,
      b: B.get(`${leg}2`)!,
      foot: B.get(`${leg}3`)!,
      poleLocal: new THREE.Vector3(0, 0, 1),
      maxReachFrac: 0.999, // columnar leg — near-full extension is its rest
    }));
    const footPlant = new FootPlantController(rig.root, feet);
    animationDirector.registerUnit(UNIT_ID, { root: rig.root, clips, kind, footPlant });
    return {
      kind,
      mover,
      rig,
      footPlant,
      travelSpeedFor: (c) => {
        const clip = clips[c];
        const tr = (clip?.userData as { travel?: { cycleDist: number; cycleT: number } } | undefined)?.travel;
        return tr ? { dist: tr.cycleDist, t: tr.cycleT } : null;
      },
    };
  }

  function disposeUnit(): void {
    if (!unit) return;
    animationDirector.unregisterUnit(UNIT_ID);
    stage.remove(unit.mover);
    unit = null;
  }

  function setUnit(kind: Kind, clip: ClipName): void {
    if (!unit || unit.kind !== kind) {
      disposeUnit();
      unit = buildUnit(kind);
    }
    currentClip = clip;
    unit.footPlant.reset();
    const traveling = travelOn && unit.travelSpeedFor(clip) !== null;
    unit.mover.rotation.y = traveling ? Math.PI / 2 : 0; // face +X when marching
    unit.mover.position.set(traveling ? -GRID_HALF_X + 0.5 : 0, 0, 0);
    animationDirector.setState(UNIT_ID, clip, { restart: true });
  }

  // ---- initial state from URL --------------------------------------------
  const kindParam = (params.get('kind') ?? 'humanoid') as Kind;
  const clipParam = (params.get('clip') ?? 'idle') as ClipName;
  setUnit(['humanoid', 'horse', 'elephant'].includes(kindParam) ? kindParam : 'humanoid', clipParam);

  // ---- per-frame update (clocked from core/clock via fxHooks) -------------
  const burstEvery = params.has('burst') ? 1.5 : 0;
  let burstTimer = 0.4; // first burst early so short captures see it

  function update(dt: number): void {
    if (unit) {
      const tr = travelOn ? unit.travelSpeedFor(currentClip) : null;
      if (tr) {
        unit.mover.position.x += (tr.dist / tr.t) * dt;
        if (unit.mover.position.x > GRID_HALF_X - 0.5) {
          unit.mover.position.x = -GRID_HALF_X + 0.5;
          unit.footPlant.reset(); // teleport wrap — drop stale plants
        }
      }
    }
    animationDirector.update(dt);
    if (burstEvery > 0) {
      burstTimer -= dt;
      if (burstTimer <= 0) {
        burstTimer = burstEvery;
        const x = unit?.mover.position.x ?? 0;
        particles.burst(new THREE.Vector3(x, 0.42, 0.15), BURST_COLORS, { count: 30 });
      }
    }
    particles.update(dt);
  }
  fxHooks.updaters.add(update);

  // ---- debug API ----------------------------------------------------------
  const markers: unknown[] = [];
  animationDirector.onMarker((e) => {
    markers.push(e);
    if (markers.length > 64) markers.shift();
  });

  const dbg = {
    set(kind: Kind, clip: ClipName): void {
      setUnit(kind, clip);
    },
    scrub(clip: ClipName, t01: number): void {
      if (!unit) return;
      currentClip = clip;
      animationDirector.scrub(UNIT_ID, clip, t01);
    },
    state: () => ({ kind: unit?.kind, clip: currentClip, x: unit?.mover.position.x ?? 0 }),
    /** pin-state probe: per-foot plant weight + world error vs plant point */
    probePin: () => unit?.footPlant.debugState() ?? [],
    /** world position of a named bone — numeric foot-slide verification */
    probe: (bone: string): [number, number, number] | null => {
      const b = unit?.rig.bones.get(bone);
      if (!b) return null;
      const v = new THREE.Vector3();
      b.getWorldPosition(v);
      return [v.x, v.y, v.z];
    },
    burstNow: (x = 0, y = 0.42, z = 0) =>
      particles.burst(new THREE.Vector3(x, y, z), BURST_COLORS, { count: 30 }),
    markers,
    particles,
  };
  // main.ts installs __fx before dynamic stage imports resolve
  window.__fx.debug.anim = dbg;
}
