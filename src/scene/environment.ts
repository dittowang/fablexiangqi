/**
 * LightRig — match-phase lighting language.
 *
 *  development / middlegame (and opening): warm high key (KEY_LIGHT_WARM)
 *    from front-left-high, crisp shadows, light mist.
 *  endgame: LOW sun, cool KEY_LIGHT_COOL (月白 moonlight), longer softer
 *    shadows, mist density up, background dims slightly.
 *
 * setPhase() lerps sun direction / colors / mood smoothly over ~2.5 s.
 * It drives render/GongbiMaterial's shared key light, the board + backdrop
 * mood uniforms, and — if the render agent's shadow module is present —
 * the CascadeSun, via a guarded lazy dynamic import so this file never
 * depends on mid-wave render work (falls back to setKeyLight only).
 */
import * as THREE from 'three';
import { KEY_LIGHT_COOL, KEY_LIGHT_WARM } from '../core/palette';
import type { MatchPhase } from '../core/types';
import * as Gongbi from '../render/GongbiMaterial';
import type { Backdrop } from './backdrop';
import type { BoardObject } from './board';

interface PhaseState {
  dir: THREE.Vector3; // surface → light, world
  color: THREE.Color;
  mist: number;
  dim: number;
  cool: number;
  softness: number; // 0 crisp … 1 long/soft (consumed by CascadeSun if present)
}

const WARM: PhaseState = {
  dir: new THREE.Vector3(-0.45, 1.0, 0.55).normalize(),
  color: new THREE.Color(KEY_LIGHT_WARM),
  mist: 0.3,
  dim: 0,
  cool: 0,
  softness: 0,
};
const COOL: PhaseState = {
  dir: new THREE.Vector3(-0.88, 0.3, 0.42).normalize(),
  color: new THREE.Color(KEY_LIGHT_COOL),
  mist: 0.85,
  dim: 0.55,
  cool: 1,
  softness: 1,
};

function cloneState(s: PhaseState): PhaseState {
  return { ...s, dir: s.dir.clone(), color: s.color.clone() };
}

const LERP_S = 2.5;

export class LightRig {
  private from = cloneState(WARM);
  private to = cloneState(WARM);
  private t = 1;
  private cur = cloneState(WARM);
  private cascadeSetDir: ((dir: THREE.Vector3) => void) | null = null;
  private cascadeSetSoftness: ((s: number) => void) | null = null;
  private cascadeTried = false;

  constructor(private opts: { backdrop?: Backdrop; board?: BoardObject } = {}) {
    this.apply();
  }

  setPhase(phase: MatchPhase, instant = false): void {
    const target = phase === 'endgame' ? COOL : WARM;
    this.from = cloneState(this.cur);
    this.to = cloneState(target);
    this.t = instant ? 1 : 0;
    this.probeCascade();
    if (instant) {
      this.cur = cloneState(target);
      this.apply();
    }
  }

  update(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / LERP_S);
    const e = this.t * this.t * (3 - 2 * this.t); // smoothstep ease
    this.cur.dir.lerpVectors(this.from.dir, this.to.dir, e).normalize();
    this.cur.color.lerpColors(this.from.color, this.to.color, e);
    this.cur.mist = THREE.MathUtils.lerp(this.from.mist, this.to.mist, e);
    this.cur.dim = THREE.MathUtils.lerp(this.from.dim, this.to.dim, e);
    this.cur.cool = THREE.MathUtils.lerp(this.from.cool, this.to.cool, e);
    this.cur.softness = THREE.MathUtils.lerp(this.from.softness, this.to.softness, e);
    this.apply();
  }

  private apply(): void {
    Gongbi.setKeyLight(this.cur.dir);
    // forward key color if the render agent has added a color hook
    const g = Gongbi as unknown as Record<string, unknown>;
    if (typeof g.setKeyLightColor === 'function') {
      (g.setKeyLightColor as (c: THREE.Color) => void)(this.cur.color);
    }
    this.opts.board?.setLightDir(this.cur.dir);
    this.opts.board?.setMood(this.cur.cool, this.cur.dim * 0.7);
    this.opts.backdrop?.setMood(this.cur.mist, this.cur.dim, this.cur.cool);
    if (this.cascadeSetDir) this.cascadeSetDir(this.cur.dir);
    if (this.cascadeSetSoftness) this.cascadeSetSoftness(this.cur.softness);
  }

  /** best-effort optional hookup to render/shadows CascadeSun (mid-wave safe) */
  private probeCascade(): void {
    if (this.cascadeTried) return;
    this.cascadeTried = true;
    void (async () => {
      try {
        const spec = '../render/shadows';
        const m = (await import(/* @vite-ignore */ spec)) as Record<string, unknown>;
        const cand = (m.cascadeSun ?? m.sun ?? m.default) as Record<string, unknown> | undefined;
        if (cand && typeof cand.setDirection === 'function') {
          this.cascadeSetDir = (d) => (cand.setDirection as (d: THREE.Vector3) => void)(d);
          if (typeof cand.setSoftness === 'function') {
            this.cascadeSetSoftness = (s) => (cand.setSoftness as (s: number) => void)(s);
          }
        } else if (typeof m.setSunDirection === 'function') {
          this.cascadeSetDir = m.setSunDirection as (d: THREE.Vector3) => void;
        }
        if (this.cascadeSetDir) this.cascadeSetDir(this.cur.dir);
      } catch {
        // shadow module not landed yet — setKeyLight fallback is already active
      }
    })();
  }
}
