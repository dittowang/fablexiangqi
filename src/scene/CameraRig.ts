/**
 * Spring-damped orbit camera. All motion — user orbit, zoom, event cuts,
 * capture push-ins — goes through the same spring targets; there are no
 * hard cuts anywhere. The scene/camera owner extends this with the event
 * cut language (capture OTS, check push, endgame low orbit); the spring
 * core and the public API stay stable.
 */
import * as THREE from 'three';
import { CAMERA } from '../core/config';
import { visualRng } from '../core/rng';
import type { CameraPose, CameraPreset } from '../core/testApi';

const DEG = Math.PI / 180;

interface SpringState {
  azimuth: number; // radians
  pitch: number;
  distance: number;
  target: THREE.Vector3;
}

export interface CutOptions {
  /** auto-release (spring back to the previous pose) after this many seconds */
  holdS?: number;
  /** while held, user orbit/zoom input is ignored */
  lock?: boolean;
}

function cloneState(s: SpringState): SpringState {
  return { azimuth: s.azimuth, pitch: s.pitch, distance: s.distance, target: s.target.clone() };
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  /** spring goal */
  private goal: SpringState;
  /** spring current + velocity */
  private cur: SpringState;
  private vel = { azimuth: 0, pitch: 0, distance: 0, target: new THREE.Vector3() };
  /** while an event cut holds the camera, user input is ignored */
  private locked = false;
  /** previous-pose stack for cutTo/pushPose (spring return, never a hard cut) */
  private poseStack: SpringState[] = [];
  /** pending timed callbacks (cut holds, push-in returns), ticked by update */
  private timers: { t: number; fn: () => void }[] = [];

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, aspect, CAMERA.near, CAMERA.far);
    const init: SpringState = {
      azimuth: 0,
      pitch: CAMERA.defaultPitchDeg * DEG,
      distance: CAMERA.defaultDistance,
      target: new THREE.Vector3(0, 0, 0.4),
    };
    this.goal = { ...init, target: init.target.clone() };
    this.cur = { ...init, target: init.target.clone() };
    this.apply();
    // debug hooks for capture choreography verification (__fx.debug.camera)
    if (typeof window !== 'undefined') {
      queueMicrotask(() => {
        const w = window as Window & { __fx?: { debug: Record<string, unknown> } };
        if (!w.__fx) return;
        w.__fx.debug.camera = {
          cutTo: (pose: CameraPreset | CameraPose, opts?: CutOptions) => {
            this.cutTo(pose, opts);
          },
          focusOn: (p: { x: number; y: number; z: number }, d?: number) => this.focusOn(p, d),
          pushIn: (a: number, s: number) => this.pushIn(a, s),
          shake: (m: number) => this.shake(m),
          pushPose: () => this.pushPose(),
          popPose: () => this.popPose(),
        };
      });
    }
  }

  setPreset(preset: CameraPreset | CameraPose): void {
    if (typeof preset === 'object') {
      this.goal.azimuth = preset.azimuthDeg * DEG;
      this.goal.pitch = preset.pitchDeg * DEG;
      this.goal.distance = preset.distance;
      if (preset.target) this.goal.target.set(preset.target.x, preset.target.y, preset.target.z);
      return;
    }
    const t = this.goal.target;
    switch (preset) {
      case 'default':
        this.goal = { azimuth: 0, pitch: CAMERA.defaultPitchDeg * DEG, distance: CAMERA.defaultDistance, target: t.set(0, 0, 0.4) };
        break;
      case 'low':
        this.goal = { azimuth: 0, pitch: CAMERA.endgamePitchDeg * DEG, distance: CAMERA.defaultDistance * 0.82, target: t.set(0, 0.3, 0) };
        break;
      case 'top':
        // target biased toward Black's ranks: at 79° pitch the camera sits
        // south of center, so a (0,0,0) target clipped rank-9 banners while
        // wasting frame on the near apron (round-2 framing minor)
        this.goal = { azimuth: 0, pitch: 79 * DEG, distance: CAMERA.defaultDistance, target: t.set(0, 0, -0.55) };
        break;
      case 'ots-red':
        this.goal = { azimuth: 12 * DEG, pitch: 26 * DEG, distance: 6.4, target: t.set(0, 0.5, 0.8) };
        break;
      case 'ots-black':
        this.goal = { azimuth: (180 - 12) * DEG, pitch: 26 * DEG, distance: 6.4, target: t.set(0, 0.5, -0.8) };
        break;
      case 'portrait':
        this.goal = { azimuth: 18 * DEG, pitch: 14 * DEG, distance: 3.2, target: t.set(0, 0.55, 0) };
        break;
    }
  }

  /** immediate snap (initialization / setPosition in tests) */
  snap(): void {
    this.cur.azimuth = this.goal.azimuth;
    this.cur.pitch = this.goal.pitch;
    this.cur.distance = this.goal.distance;
    this.cur.target.copy(this.goal.target);
    this.vel.azimuth = this.vel.pitch = this.vel.distance = 0;
    this.vel.target.set(0, 0, 0);
    this.apply();
  }

  /** user orbit input (radians delta) */
  orbit(dAz: number, dPitch: number): void {
    if (this.locked) return;
    this.goal.azimuth += dAz;
    this.goal.pitch = THREE.MathUtils.clamp(
      this.goal.pitch + dPitch,
      CAMERA.minPitchDeg * DEG,
      CAMERA.maxPitchDeg * DEG,
    );
  }

  zoom(factor: number): void {
    if (this.locked) return;
    this.goal.distance = THREE.MathUtils.clamp(
      this.goal.distance * factor,
      CAMERA.minDistance,
      CAMERA.maxDistance,
    );
  }

  setLocked(l: boolean): void {
    this.locked = l;
  }
  isLocked(): boolean {
    return this.locked;
  }
  /** current (sprung) focus point — the cascade shadow near-box follows this */
  get targetWorld(): THREE.Vector3 {
    return this.cur.target.clone();
  }

  // --- event-cut language (all damped through the spring; zero hard cuts) --

  /** remember the current goal pose on the stack */
  pushPose(): void {
    this.poseStack.push(cloneState(this.goal));
  }

  /** spring back to the most recently pushed pose */
  popPose(): void {
    const p = this.poseStack.pop();
    if (p) this.goal = cloneState(p);
  }

  /**
   * Cut (spring) to a pose, remembering the current one. Returns a release
   * function that springs back; opts.holdS auto-releases after that long,
   * opts.lock ignores user input until release. Release is idempotent.
   */
  cutTo(pose: CameraPreset | CameraPose, opts: CutOptions = {}): () => void {
    this.pushPose();
    this.setPreset(pose);
    if (opts.lock) this.locked = true;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      if (opts.lock) this.locked = false;
      this.popPose();
    };
    if (opts.holdS !== undefined) this.timers.push({ t: Math.max(0, opts.holdS), fn: release });
    return release;
  }

  /** aim the spring target at a world position (optionally set distance) */
  focusOn(worldPos: { x: number; y: number; z: number } | THREE.Vector3, distance?: number): void {
    this.goal.target.set(worldPos.x, worldPos.y, worldPos.z);
    if (distance !== undefined) {
      this.goal.distance = THREE.MathUtils.clamp(distance, 1.5, CAMERA.maxDistance);
    }
  }

  /**
   * Temporary push-in: springs the distance in by up to ~42% (amount01=1),
   * then springs back out after durS seconds.
   */
  pushIn(amount01: number, durS: number): void {
    const a = THREE.MathUtils.clamp(amount01, 0, 1);
    const base = this.goal.distance;
    this.goal.distance = Math.max(1.5, base * (1 - 0.42 * a));
    this.timers.push({
      t: Math.max(0.05, durS),
      fn: () => {
        this.goal.distance = base;
      },
    });
  }

  /** impact shake — a damped spring impulse, magnitude clamped to 0.05 */
  shake(mag: number): void {
    const m = Math.min(0.05, Math.abs(mag));
    this.vel.target.x += (visualRng.next() - 0.5) * m * 16;
    this.vel.target.y += (visualRng.next() - 0.5) * m * 10;
    this.vel.target.z += (visualRng.next() - 0.5) * m * 16;
    this.vel.pitch += (visualRng.next() - 0.5) * m * 1.5;
    this.vel.azimuth += (visualRng.next() - 0.5) * m * 1.5;
  }

  update(dt: number): void {
    if (dt <= 0) {
      this.apply();
      return;
    }
    // timed holds/returns
    for (let i = this.timers.length - 1; i >= 0; i--) {
      this.timers[i].t -= dt;
      if (this.timers[i].t <= 0) {
        const fn = this.timers[i].fn;
        this.timers.splice(i, 1);
        fn();
      }
    }
    const k = CAMERA.stiffness;
    const c = CAMERA.damping;
    const stepScalar = (cur: number, goal: number, vel: number): [number, number] => {
      const acc = k * (goal - cur) - c * vel;
      const nv = vel + acc * dt;
      return [cur + nv * dt, nv];
    };
    // shortest-path azimuth
    let dAz = this.goal.azimuth - this.cur.azimuth;
    dAz = ((dAz + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (dAz < -Math.PI) dAz += Math.PI * 2;
    const [az, azV] = stepScalar(0, dAz, this.vel.azimuth);
    this.cur.azimuth += az;
    this.vel.azimuth = azV;
    [this.cur.pitch, this.vel.pitch] = stepScalar(this.cur.pitch, this.goal.pitch, this.vel.pitch);
    [this.cur.distance, this.vel.distance] = stepScalar(this.cur.distance, this.goal.distance, this.vel.distance);
    for (const axis of ['x', 'y', 'z'] as const) {
      const [p, v] = stepScalar(this.cur.target[axis], this.goal.target[axis], this.vel.target[axis]);
      this.cur.target[axis] = p;
      this.vel.target[axis] = v;
    }
    this.apply();
  }

  private apply(): void {
    const { azimuth, pitch, distance, target } = this.cur;
    const y = Math.sin(pitch) * distance;
    const r = Math.cos(pitch) * distance;
    this.camera.position.set(
      target.x + Math.sin(azimuth) * r,
      target.y + y,
      target.z + Math.cos(azimuth) * r,
    );
    this.camera.lookAt(target);
  }

  /** attach pointer/wheel controls to a canvas */
  attachInput(el: HTMLElement): void {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      // ANY drag orbits — piece selection is a click (≤6px travel, handled
      // in main's pointerup), so plain left-drag is free for the camera.
      // Requiring right/shift-drag made the camera feel locked in playtest.
      this.orbit(-dx * 0.005, dy * 0.004);
    });
    el.addEventListener('pointerup', () => (dragging = false));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(e.deltaY * 0.0012));
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
