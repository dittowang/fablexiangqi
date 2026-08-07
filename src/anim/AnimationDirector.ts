/**
 * AnimationDirector — per-unit animation controller for every unit on the
 * board. Owns each unit's AnimationMixer, applies the crossfade rules of
 * the motion language, runs the IK post-pass (foot plant, hand-on-prop)
 * after mixers, and emits clip marker events (windupEnd / strike / recover
 * / finished).
 *
 * Crossfade rules:
 *  - idle ↔ walk: 0.18 s crossfade (weight shifts, no teleport)
 *  - attack / hit / death: interrupt — the new action starts at full
 *    weight instantly (windup is NEVER blended in), old actions fade 70 ms
 *  - attack / hit auto-return to idle on finish; death clamps on its last
 *    frame; victory loops
 *
 * Markers: wave 2 wires these to the bus capture:beat choreography — for
 * now every marker is appended to window.__fx.debug['anim:marker'] (ring
 * of the last 64) and pushed to onMarker() subscribers.
 *
 * update(dt) must be driven from core/clock only (fxHooks updater or the
 * game loop) — the director itself never reads wall time.
 */
import * as THREE from 'three';
import type { AnimState } from '../core/types';
import type {} from '../core/testApi'; // window.__fx global declaration
import type { FootPlantController, HandOnPropController } from './ik';

export type UnitAnimKind = 'humanoid' | 'horse' | 'elephant' | 'chariot' | 'trebuchet';

/** AnimState plus free extra clip names (e.g. 'canter'). */
export type ClipName = AnimState | (string & Record<never, never>);

export interface RegisterUnitOpts {
  /** object the mixer binds to — bones must be findable under it by name */
  root: THREE.Object3D;
  clips: Partial<Record<ClipName, THREE.AnimationClip>>;
  kind: UnitAnimKind;
  /** additive layers (breath) always on except during death */
  additive?: THREE.AnimationClip[];
  footPlant?: FootPlantController;
  handOnProp?: HandOnPropController;
  /** per-state hand-on-prop IK weight (default 1; death defaults 0) */
  handPropWeight?: Partial<Record<ClipName, number>>;
}

export interface SetStateOpts {
  /** override crossfade seconds */
  fade?: number;
  /** restart even if already in this state */
  restart?: boolean;
  timeScale?: number;
}

export type MarkerName = 'windupEnd' | 'strike' | 'recover' | 'finished';

export interface MarkerEvent {
  unitId: string;
  state: ClipName;
  marker: MarkerName;
  /** clip-local seconds at which the marker fired */
  time: number;
}

interface UnitEntry {
  opts: RegisterUnitOpts;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  additiveActions: THREE.AnimationAction[];
  state: ClipName;
  prevClipTime: number;
  /** markers already fired for the current action run */
  fired: Set<MarkerName>;
}

const LOOPING: ReadonlySet<string> = new Set(['idle', 'walk', 'victory', 'canter']);
const INTERRUPTS: ReadonlySet<string> = new Set(['attack', 'hit', 'death']);
const AUTO_IDLE: ReadonlySet<string> = new Set(['attack', 'hit']);

export class AnimationDirector {
  private units = new Map<string, UnitEntry>();
  private markerSubs = new Set<(e: MarkerEvent) => void>();

  registerUnit(id: string, opts: RegisterUnitOpts): void {
    this.unregisterUnit(id);
    const mixer = new THREE.AnimationMixer(opts.root);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const [name, clip] of Object.entries(opts.clips)) {
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      if (LOOPING.has(name) || clip.userData?.loop) action.setLoop(THREE.LoopRepeat, Infinity);
      else {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(name, action);
    }
    const additiveActions: THREE.AnimationAction[] = [];
    for (const clip of opts.additive ?? []) {
      const a = mixer.clipAction(clip);
      a.blendMode = THREE.AdditiveAnimationBlendMode;
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.play();
      additiveActions.push(a);
    }
    const entry: UnitEntry = {
      opts,
      mixer,
      actions,
      additiveActions,
      state: 'idle',
      prevClipTime: 0,
      fired: new Set(),
    };
    mixer.addEventListener('finished', (e) => {
      const evAction = (e as unknown as { action: THREE.AnimationAction }).action;
      const cur = entry.actions.get(entry.state as string);
      if (evAction !== cur) return;
      this.emitMarker({ unitId: id, state: entry.state, marker: 'finished', time: evAction.getClip().duration });
      if (AUTO_IDLE.has(entry.state as string) && entry.actions.has('idle')) {
        this.setState(id, 'idle', { fade: 0.25 });
      }
    });
    this.units.set(id, entry);
    const idle = actions.get('idle');
    if (idle) idle.play();
  }

  unregisterUnit(id: string): void {
    const e = this.units.get(id);
    if (!e) return;
    e.mixer.stopAllAction();
    e.mixer.uncacheRoot(e.opts.root);
    this.units.delete(id);
  }

  has(id: string): boolean {
    return this.units.has(id);
  }

  getState(id: string): ClipName | null {
    return this.units.get(id)?.state ?? null;
  }

  clipOf(id: string, state: ClipName): THREE.AnimationClip | null {
    return this.units.get(id)?.actions.get(state as string)?.getClip() ?? null;
  }

  setState(id: string, state: ClipName, opts: SetStateOpts = {}): void {
    const e = this.units.get(id);
    if (!e) return;
    const next = e.actions.get(state as string);
    if (!next) return;
    if (e.state === state && !opts.restart) return;
    const prev = e.actions.get(e.state as string);

    e.state = state;
    e.prevClipTime = 0;
    e.fired.clear();
    next.enabled = true;
    next.setEffectiveTimeScale(opts.timeScale ?? 1);

    if (INTERRUPTS.has(state as string)) {
      // hard interrupt: full weight NOW — the windup must not be diluted.
      // Clamp-finished one-shots (paused on their last frame) still carry
      // weight, so they fade too.
      for (const [, a] of e.actions)
        if (a !== next && (a.isRunning() || a.getEffectiveWeight() > 0)) a.fadeOut(opts.fade ?? 0.07);
      next.reset().setEffectiveWeight(1).play();
    } else {
      const fade = opts.fade ?? (isWalkIdlePair(e, state) ? 0.18 : 0.25);
      next.reset().setEffectiveWeight(1);
      if (prev && prev !== next && prev.isRunning()) {
        next.crossFadeFrom(prev, fade, false);
      }
      next.play();
      // stale clamp-finished one-shots must not keep bleeding into the pose
      for (const [, a] of e.actions)
        if (a !== next && !a.isRunning() && a.getEffectiveWeight() > 0) a.fadeOut(fade);
    }
    // breath dies with the unit
    const addW = state === 'death' ? 0 : 1;
    for (const a of e.additiveActions) a.setEffectiveWeight(addW);
  }

  /**
   * Hard snap back to clean idle: every action stopped dead (clamped death
   * poses included), additive layers restarted. Used by UnitManager.setPieces
   * so position snaps never inherit half-faded combat poses.
   */
  reset(id: string): void {
    const e = this.units.get(id);
    if (!e) return;
    e.mixer.stopAllAction();
    for (const a of e.additiveActions) a.reset().setEffectiveWeight(1).play();
    e.state = 'idle';
    e.prevClipTime = 0;
    e.fired.clear();
    const idle = e.actions.get('idle');
    if (idle) idle.reset().setEffectiveWeight(1).play();
    e.mixer.update(0);
  }

  /** Pause the current (or given) clip at normalized t01 — capture scrubbing. */
  scrub(id: string, state: ClipName, t01: number): void {
    const e = this.units.get(id);
    if (!e) return;
    const action = e.actions.get(state as string);
    if (!action) return;
    if (e.state !== state) this.setState(id, state, { restart: true, fade: 0 });
    const clip = action.getClip();
    action.paused = false;
    action.play();
    action.time = Math.max(0, Math.min(0.9999, t01)) * clip.duration;
    action.paused = true;
    e.mixer.update(0);
    this.postPass(id, e);
  }

  /** harness probe: state + per-action time/weight/timescale */
  debugActions(id: string): Record<string, unknown> | null {
    const e = this.units.get(id);
    if (!e) return null;
    const actions: Record<string, unknown> = {};
    for (const [name, a] of e.actions) {
      actions[name] = {
        time: +a.time.toFixed(3),
        weight: +a.getEffectiveWeight().toFixed(3),
        timeScale: a.getEffectiveTimeScale(),
        running: a.isRunning(),
      };
    }
    return { state: e.state, actions };
  }

  onMarker(cb: (e: MarkerEvent) => void): () => void {
    this.markerSubs.add(cb);
    return () => this.markerSubs.delete(cb);
  }

  private emitMarker(ev: MarkerEvent): void {
    for (const cb of [...this.markerSubs]) cb(ev);
    // wave-2 bus wiring lands later; for now mirror onto __fx.debug
    if (typeof window !== 'undefined' && window.__fx) {
      const dbg = window.__fx.debug as Record<string, unknown>;
      const ring = (dbg['anim:marker'] as MarkerEvent[] | undefined) ?? [];
      ring.push(ev);
      if (ring.length > 64) ring.shift();
      dbg['anim:marker'] = ring;
    }
  }

  update(dt: number): void {
    for (const [id, e] of this.units) {
      e.mixer.update(dt);
      this.postPass(id, e);
      this.checkMarkers(id, e);
    }
  }

  private postPass(id: string, e: UnitEntry): void {
    const { footPlant, handOnProp, handPropWeight } = e.opts;
    if (!footPlant && !handOnProp) return;
    e.opts.root.updateMatrixWorld(true);
    if (footPlant) {
      const action = e.actions.get(e.state as string);
      const clip = action?.getClip() ?? null;
      footPlant.apply(clip, action?.time ?? 0);
    }
    if (handOnProp) {
      const w = handPropWeight?.[e.state as string] ?? (e.state === 'death' ? 0 : 1);
      handOnProp.apply(w);
    }
  }

  private checkMarkers(id: string, e: UnitEntry): void {
    const action = e.actions.get(e.state as string);
    if (!action) return;
    const clip = action.getClip();
    const ud = clip.userData as Partial<Record<'windupEnd' | 'strike' | 'recover', number>>;
    if (ud.windupEnd === undefined && ud.strike === undefined && ud.recover === undefined) return;
    const t = action.time;
    for (const m of ['windupEnd', 'strike', 'recover'] as const) {
      const mt = ud[m];
      if (mt === undefined || e.fired.has(m)) continue;
      if (t >= mt && e.prevClipTime <= mt) {
        e.fired.add(m);
        this.emitMarker({ unitId: id, state: e.state, marker: m, time: mt });
      }
    }
    e.prevClipTime = t;
  }
}

function isWalkIdlePair(e: UnitEntry, next: ClipName): boolean {
  const pair = new Set(['idle', 'walk', 'canter']);
  return pair.has(e.state as string) && pair.has(next as string);
}

/** Shared singleton — scene/game integration and debug stages use this. */
export const animationDirector = new AnimationDirector();
