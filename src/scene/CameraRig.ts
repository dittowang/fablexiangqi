/**
 * Spring-damped orbit camera. All motion — user orbit, zoom, event cuts,
 * capture push-ins — goes through the same spring targets; there are no
 * hard cuts anywhere. The scene/camera owner extends this with the event
 * cut language (capture OTS, check push, endgame low orbit); the spring
 * core and the public API stay stable.
 */
import * as THREE from 'three';
import { CAMERA, boardToWorld } from '../core/config';
import { bus } from '../core/events';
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
  /** lock watchdog: seconds the current lock has been held; a lock older
   *  than CAMERA.lockWatchdogS auto-releases — a stuck lock (missed release
   *  in a set piece / capture cut) must be impossible */
  private lockAgeS = 0;
  private lockWarned = false;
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
    // defensive lock release: whatever a set piece / capture cut left behind,
    // the end of a game or leaving review must always hand input back
    bus.on('game:end', () => this.setLocked(false));
    bus.on('ui:exitReview', () => this.setLocked(false));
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
          // free-look verification probes
          pose: () => ({
            azimuthDeg: this.cur.azimuth / DEG,
            pitchDeg: this.cur.pitch / DEG,
            distance: this.cur.distance,
            goalAzimuthDeg: this.goal.azimuth / DEG,
            goalPitchDeg: this.goal.pitch / DEG,
            goalDistance: this.goal.distance,
            locked: this.locked,
          }),
          /** board square → CSS-pixel screen point (for synthetic pointers) */
          screenOf: (bx: number, by: number) => {
            const w = boardToWorld(bx, by);
            const v = new THREE.Vector3(w.x, 0, w.z).project(this.camera);
            return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
          },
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

  /** monotonically-increasing count of user inputs — guided sweeps (intro,
   *  finale) yield to the player the moment this advances */
  private userInputCounter = 0;
  userInputCount(): number {
    return this.userInputCounter;
  }

  /** user orbit input (radians delta) */
  orbit(dAz: number, dPitch: number): void {
    if (this.locked) return;
    this.userInputCounter++;
    this.goal.azimuth += dAz;
    this.goal.pitch = THREE.MathUtils.clamp(
      this.goal.pitch + dPitch,
      CAMERA.minPitchDeg * DEG,
      CAMERA.maxPitchDeg * DEG,
    );
  }

  zoom(factor: number): void {
    if (this.locked) return;
    this.userInputCounter++;
    this.goal.distance = THREE.MathUtils.clamp(
      this.goal.distance * factor,
      CAMERA.minDistance,
      CAMERA.maxDistance,
    );
  }

  setLocked(l: boolean): void {
    if (l && !this.locked) {
      this.lockAgeS = 0;
      this.lockWarned = false;
    }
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
    if (opts.lock) this.setLocked(true);
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      if (opts.lock) this.setLocked(false);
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
    // lock watchdog — a stuck lock must be impossible: any lock held longer
    // than CAMERA.lockWatchdogS hands input back (framing goals are kept;
    // a still-running set piece keeps steering, the player just isn't frozen)
    if (this.locked) {
      this.lockAgeS += dt;
      if (this.lockAgeS > CAMERA.lockWatchdogS) {
        this.locked = false;
        if (!this.lockWarned) {
          this.lockWarned = true;
          console.warn(
            `[camera] lock watchdog: auto-released an input lock older than ${CAMERA.lockWatchdogS}s`,
          );
        }
      }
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

  /** attach pointer/wheel/keyboard controls to a canvas */
  attachInput(el: HTMLElement, opts: AttachInputOpts = {}): void {
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    // smoothed drag velocity (rad/s) for the release flick
    let velAz = 0;
    let velPitch = 0;
    // screen-relative sensitivity: a full canvas-width drag is always
    // orbitDegPerScreenX degrees regardless of window size (half-screen ≈ 120°)
    const radPerPxX = (): number =>
      (CAMERA.orbitDegPerScreenX * DEG) / Math.max(1, el.clientWidth || innerWidth);
    const radPerPxY = (): number =>
      (CAMERA.orbitDegPerScreenY * DEG) / Math.max(1, el.clientHeight || innerHeight);
    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
      velAz = velPitch = 0;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      const dtS = Math.max(0.001, (e.timeStamp - lastT) / 1000);
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
      // ANY drag orbits — piece selection is a click (≤6px travel, handled
      // in main's pointerup), so plain left-drag is free for the camera.
      // Requiring right/shift-drag made the camera feel locked in playtest.
      const dAz = -dx * radPerPxX();
      const dPitch = dy * radPerPxY();
      this.orbit(dAz, dPitch);
      const blend = Math.min(1, dtS / 0.05);
      velAz += (dAz / dtS - velAz) * blend;
      velPitch += (dPitch / dtS - velPitch) * blend;
    });
    const endDrag = (e: PointerEvent): void => {
      if (!dragging) return;
      dragging = false;
      // flick inertia: a release right after fast motion coasts a touch
      // further (goal nudge; the spring turns it into a soft glide-out)
      if (e.timeStamp - lastT < 90) {
        const coast = (v: number): number =>
          THREE.MathUtils.clamp(v * CAMERA.flickCoastS, -CAMERA.flickMaxRad, CAMERA.flickMaxRad);
        this.orbit(coast(velAz), coast(velPitch));
      }
      velAz = velPitch = 0;
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    // double-click on EMPTY space (no board square, no HUD control — the
    // host supplies the hit test) springs back to the default framing;
    // dblclick on a piece square keeps meaning plain select
    el.addEventListener('dblclick', (e) => {
      if (this.locked) return;
      if (opts.hitTest?.(e.clientX, e.clientY)) return;
      this.setPreset('default');
    });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      // normalize: line-mode wheels (Firefox) report ~3 lines per notch;
      // clamp per-event delta so trackpad momentum bursts can't teleport
      const raw = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const d = THREE.MathUtils.clamp(raw, -CAMERA.zoomMaxStep, CAMERA.zoomMaxStep);
      this.zoom(Math.exp(d * CAMERA.zoomExp));
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // keyboard presets: 1 = default, 2 = low, 3 = top (spring, no cut).
    // No text inputs exist in the game, but guard anyway.
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (this.locked) return;
      if (e.key === '1') this.setPreset('default');
      else if (e.key === '2') this.setPreset('low');
      else if (e.key === '3') this.setPreset('top');
    });
  }
}

export interface AttachInputOpts {
  /** returns true when a dblclick at client (x, y) landed on something —
   *  a board square or HUD control — that must keep its own meaning; the
   *  reset-to-default only fires when the dblclick hit nothing */
  hitTest?: (x: number, y: number) => boolean;
}
