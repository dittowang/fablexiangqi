/**
 * Spring-damped orbit camera. All motion — user orbit, zoom, event cuts,
 * capture push-ins — goes through the same spring targets; there are no
 * hard cuts anywhere. The scene/camera owner extends this with the event
 * cut language (capture OTS, check push, endgame low orbit); the spring
 * core and the public API stay stable.
 */
import * as THREE from 'three';
import { CAMERA, boardToWorld } from '../core/config';
import { isHandheld } from '../core/device';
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

/**
 * What the camera has to frame into: the viewport, minus the edges the HUD
 * paints opaque chrome over. Published by integration from the HUD layout —
 * the desktop chrome deliberately overlaps the board's empty corners and
 * reserves nothing, the portrait chrome owns real bands.
 */
export interface ViewFrame {
  w: number;
  h: number;
  reserve: { top: number; right: number; bottom: number; left: number };
}

const NO_RESERVE = { top: 0, right: 0, bottom: 0, left: 0 };

/** the point the default framing centres on: board centre, biased slightly
 *  toward the player (the historical default target) */
const SUBJECT = new THREE.Vector3(0, 0, 0.4);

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
  /** current view frame (viewport + HUD-reserved edges); null until published */
  private frame: ViewFrame | null = null;
  /** fitted distance + aim for the frame as it was last applied — a resize
   *  scales the player's own zoom by the ratio instead of yanking it */
  private appliedFit = 0;
  private appliedAim = SUBJECT.clone();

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
          /** aspect-fit framing probe (mobile framing verification) */
          frame: () => ({
            fit: this.fitDistance(),
            fitDefault: this.fitDistanceFor(0, this.defaultPitch()),
            defaultPitchDeg: this.defaultPitch() / DEG,
            aim: this.aimTarget(this.goal.azimuth, this.goal.pitch, this.fitDistance()).toArray(),
            reserve: { ...(this.frame?.reserve ?? NO_RESERVE) },
            maxDistance: this.maxDistance(),
          }),
        };
      });
    }
  }

  /**
   * Default framing pitch. A handheld PORTRAIT viewport steepens it: width
   * binds the fit there, so the shallow desktop pitch leaves most of the
   * height empty and the board reads as a thin band. Re-evaluated per call
   * (never latched) — a phone rotates mid-game.
   */
  private defaultPitch(): number {
    const steep = isHandheld() && innerHeight > innerWidth;
    return (steep ? CAMERA.portraitPitchDeg : CAMERA.defaultPitchDeg) * DEG;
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
    // whole-board presets frame to the CURRENT viewport (see fitDistanceFor):
    // on a wide window this reproduces the historical fixed distances, on a
    // narrow/portrait one it pulls back until the 9×10 board fits
    switch (preset) {
      case 'default': {
        const pitch = this.defaultPitch();
        const d = this.fitDistanceFor(0, pitch);
        const aim = this.aimTarget(0, pitch, d);
        this.goal = { azimuth: 0, pitch, distance: d, target: t.copy(aim) };
        break;
      }
      case 'low': {
        const pitch = CAMERA.endgamePitchDeg * DEG;
        const d = this.fitDistanceFor(0, pitch) * 0.82;
        const aim = this.aimTarget(0, pitch, d);
        this.goal = { azimuth: 0, pitch, distance: d, target: t.copy(aim).add(new THREE.Vector3(0, 0.3, -0.4)) };
        break;
      }
      case 'top': {
        // target biased toward Black's ranks: at 79° pitch the camera sits
        // south of center, so a (0,0,0) target clipped rank-9 banners while
        // wasting frame on the near apron (round-2 framing minor)
        const pitch = 79 * DEG;
        const d = this.fitDistanceFor(0, pitch);
        const aim = this.aimTarget(0, pitch, d);
        this.goal = { azimuth: 0, pitch, distance: d, target: t.copy(aim).add(new THREE.Vector3(0, 0, -0.95)) };
        break;
      }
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

  // -- aspect-aware framing --------------------------------------------------

  /**
   * Publish the viewport (and the edges the HUD paints over). Called on boot
   * and on every resize/orientationchange. Sets the DEFAULT framing and the
   * zoom clamps; it never fights the player — once `userInputCount()` has
   * advanced, a resize keeps the player's own zoom ratio and pan, re-scaled
   * to the new fit, instead of yanking the camera back to the default.
   */
  setViewFrame(f: ViewFrame, opts: { snap?: boolean } = {}): void {
    this.frame = { w: Math.max(1, f.w), h: Math.max(1, f.h), reserve: { ...f.reserve } };
    // an event cut / the codex showcase owns the pose: re-fit the clamps but
    // leave the held framing alone (the owner re-applies its own pose)
    const fit = this.fitDistanceFor(this.goal.azimuth, this.goal.pitch);
    const aim = this.aimTarget(this.goal.azimuth, this.goal.pitch, fit);
    if (!this.locked) {
      if (this.userInputCounter === 0) {
        this.goal.distance = fit;
        this.goal.target.copy(aim);
      } else if (this.appliedFit > 0) {
        // gentle re-fit: keep how far the player zoomed in/out relative to
        // the fit, and shift by however far the free rect's centre moved
        this.goal.distance = THREE.MathUtils.clamp(
          this.goal.distance * (fit / this.appliedFit),
          CAMERA.minDistance,
          this.maxDistance(fit),
        );
        // the screen-space pan scales with distance, so a player who has
        // zoomed in needs a proportionally smaller world-space shift
        const k = this.goal.distance / fit;
        this.goal.target.add(aim.clone().sub(this.appliedAim).multiplyScalar(k));
      }
      if (opts.snap) this.snap();
    }
    this.appliedFit = fit;
    this.appliedAim.copy(aim);
  }

  /** fitted distance for the current pose (public: framing verification) */
  fitDistance(): number {
    return this.fitDistanceFor(this.goal.azimuth, this.goal.pitch);
  }

  /** camera basis for an orbit pose (right / up / back; back points at the eye) */
  private basis(az: number, pitch: number): {
    right: THREE.Vector3;
    up: THREE.Vector3;
    back: THREE.Vector3;
  } {
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const back = new THREE.Vector3(
      Math.sin(az) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(az) * Math.cos(pitch),
    );
    const up = new THREE.Vector3().crossVectors(back, right);
    return { right, up, back };
  }

  /** half-tangents of the FREE rect (viewport minus the HUD's reserved edges),
   *  expressed in the full viewport's projection */
  private tangents(): { th: number; tv: number; freeW: number; freeH: number; W: number; H: number } {
    const W = this.frame?.w ?? (typeof window === 'undefined' ? 1500 : innerWidth);
    const H = this.frame?.h ?? (typeof window === 'undefined' ? 940 : innerHeight);
    const r = this.frame?.reserve ?? NO_RESERVE;
    const freeW = Math.max(64, W - r.left - r.right);
    const freeH = Math.max(64, H - r.top - r.bottom);
    const tanV = Math.tan((CAMERA.fov * DEG) / 2);
    // the full viewport's vertical half-angle spans H px, so a sub-rect of
    // freeH px spans tanV·freeH/H; the horizontal axis shares that scale
    return { th: (tanV * freeW) / H, tv: (tanV * freeH) / H, freeW, freeH, W, H };
  }

  /**
   * Distance at which the whole board box fits the free rect from this orbit
   * pose. Exact rather than a bounding-sphere guess: for every corner P of
   * the box, the camera-space lateral offsets are (P−S)·right and (P−S)·up
   * and the depth is D − (P−S)·back, so the horizontal constraint alone gives
   * D ≥ |(P−S)·right| / tanH + (P−S)·back — and likewise for the vertical.
   * The larger of the two, over every corner, is the fit.
   */
  fitDistanceFor(az: number, pitch: number): number {
    const { th, tv } = this.tangents();
    const { right, up, back } = this.basis(az, pitch);
    const rel = new THREE.Vector3();
    let d = CAMERA.minDistance;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (const y of [0, CAMERA.fitTop]) {
          rel.set(sx * CAMERA.fitHalfX, y, sz * CAMERA.fitHalfZ).sub(SUBJECT);
          const b = rel.dot(back);
          d = Math.max(d, Math.abs(rel.dot(right)) / th + b, Math.abs(rel.dot(up)) / tv + b);
        }
      }
    }
    const pad = isHandheld() ? CAMERA.fitPadHandheld : CAMERA.fitPad;
    return THREE.MathUtils.clamp(d * pad, CAMERA.minDistance, CAMERA.far * 0.5);
  }

  /**
   * Orbit target that puts the board centre in the middle of the free rect.
   * Shifting the target along the camera's own right/up axes moves target AND
   * eye together — a pure screen-space pan: the board never rotates and the
   * perspective is untouched.
   */
  private aimTarget(az: number, pitch: number, distance: number): THREE.Vector3 {
    const { freeW, freeH, W, H } = this.tangents();
    const r = this.frame?.reserve ?? NO_RESERVE;
    const nx = (r.left + freeW / 2 - W / 2) / (W / 2);
    const ny = -(r.top + freeH / 2 - H / 2) / (H / 2);
    const tanV = Math.tan((CAMERA.fov * DEG) / 2);
    const { right, up } = this.basis(az, pitch);
    const dx = THREE.MathUtils.clamp(
      -nx * tanV * (W / H) * distance,
      -CAMERA.fitAimMax,
      CAMERA.fitAimMax,
    );
    const dy = THREE.MathUtils.clamp(-ny * tanV * distance, -CAMERA.fitAimMax, CAMERA.fitAimMax);
    return SUBJECT.clone().addScaledVector(right, dx).addScaledVector(up, dy);
  }

  /**
   * Screen-space pan: move the goal target (and with it the eye — angles and
   * distance are untouched) so `subject` lands at the CSS-pixel point
   * (px, py). Integration uses it to seat the codex showcase unit inside the
   * HUD's window, which sits left of centre in the desktop three-column
   * layout and centred-and-high in the stacked portrait one. The default
   * subject keeps the current aim height and takes the world axis — the
   * showcase dais stands on it.
   */
  aimAtScreenPoint(px: number, py: number, subject?: THREE.Vector3): void {
    const W = this.frame?.w ?? (typeof window === 'undefined' ? 1500 : innerWidth);
    const H = this.frame?.h ?? (typeof window === 'undefined' ? 940 : innerHeight);
    const s = subject ?? new THREE.Vector3(0, this.goal.target.y, 0);
    const nx = (px - W / 2) / (W / 2);
    const ny = -(py - H / 2) / (H / 2);
    const tanV = Math.tan((CAMERA.fov * DEG) / 2);
    const d = this.goal.distance;
    const { right, up } = this.basis(this.goal.azimuth, this.goal.pitch);
    this.goal.target
      .copy(s)
      .addScaledVector(right, -nx * tanV * (W / H) * d)
      .addScaledVector(up, -ny * tanV * d);
  }

  /**
   * Dolly so a subject `worldHeight` tall spans `px` CSS pixels. The codex
   * showcase authors its distance from the unit's own height for the desktop
   * window; the portrait window is a different shape, so integration re-fits
   * the unit into it (the stage's zoom is folded into `px` by the caller, so
   * a pinch still scales the unit).
   */
  fitSubjectHeight(worldHeight: number, px: number): void {
    const H = this.frame?.h ?? (typeof window === 'undefined' ? 940 : innerHeight);
    const tanV = Math.tan((CAMERA.fov * DEG) / 2);
    this.goal.distance = THREE.MathUtils.clamp(
      (worldHeight * H) / (2 * tanV * Math.max(1, px)),
      1.2,
      CAMERA.far * 0.5,
    );
  }

  /** zoom-out clamp: never closer in than the whole board on a narrow screen */
  private maxDistance(fit = this.appliedFit): number {
    return Math.max(CAMERA.maxDistance, fit * CAMERA.fitMaxScale);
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
      this.maxDistance(),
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

  /** attach pointer/wheel/touch/keyboard controls to a canvas */
  attachInput(el: HTMLElement, opts: AttachInputOpts = {}): void {
    let dragging = false;
    /** the pointer that owns the orbit drag (a second finger never steers it) */
    let dragId: number | null = null;
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;
    // -- multi-touch bookkeeping ---------------------------------------------
    // Every pointer that is down, by id. Two of them = a pinch: the camera
    // dollies by the ratio of the finger spread and ORBIT IS SUPPRESSED for
    // the rest of the gesture (a two-finger drag must not also spin the
    // camera). pointercancel, a lost pointer or a lifted finger all unwind
    // through endPointer, so no dropped finger can leave a stuck pinch.
    const down = new Map<number, { x: number; y: number }>();
    let pinchSpan = 0;
    /** a multi-touch gesture is in progress (or is still unwinding): the
     *  leftover finger must not start orbiting from wherever it happens to
     *  be when its partner lifts */
    let multi = false;
    const spanOf = (): number => {
      const it = down.values();
      const a = it.next().value;
      const b = it.next().value;
      if (!a || !b) return 0;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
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
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort: a synthetic/already-captured id may refuse */
      }
      if (down.size >= 2) {
        // second finger: the gesture becomes a pinch, the orbit drag ends
        multi = true;
        dragging = false;
        dragId = null;
        velAz = velPitch = 0;
        pinchSpan = spanOf();
        return;
      }
      dragging = true;
      dragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
      velAz = velPitch = 0;
    });
    el.addEventListener('pointermove', (e) => {
      const rec = down.get(e.pointerId);
      if (rec) {
        rec.x = e.clientX;
        rec.y = e.clientY;
      }
      if (down.size >= 2) {
        // pinch: distance scales with the INVERSE of the finger spread —
        // spreading fingers pulls the camera in. Never orbits.
        const span = spanOf();
        if (pinchSpan > 0 && span > 0) {
          const ratio = THREE.MathUtils.clamp(
            pinchSpan / span,
            1 / CAMERA.pinchMaxStep,
            CAMERA.pinchMaxStep,
          );
          if (!(opts.pinch?.(ratio) ?? false)) this.zoom(ratio);
        }
        pinchSpan = span;
        return;
      }
      if (!dragging || (dragId !== null && e.pointerId !== dragId)) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      const dtS = Math.max(0.001, (e.timeStamp - lastT) / 1000);
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = e.timeStamp;
      // ANY single-pointer drag orbits — piece selection is a click (under
      // the slop main's pointerup applies: 6px for a mouse, 10px for a
      // finger), so plain left-drag is free for the camera. Requiring
      // right/shift-drag made the camera feel locked in playtest.
      const dAz = -dx * radPerPxX();
      const dPitch = dy * radPerPxY();
      this.orbit(dAz, dPitch);
      const blend = Math.min(1, dtS / 0.05);
      velAz += (dAz / dtS - velAz) * blend;
      velPitch += (dPitch / dtS - velPitch) * blend;
    });
    const endDrag = (e: PointerEvent): void => {
      const wasDown = down.delete(e.pointerId);
      if (down.size < 2) pinchSpan = 0;
      if (down.size === 0) multi = false;
      if (!dragging || (dragId !== null && e.pointerId !== dragId)) {
        // the lifted finger was not steering (pinch partner / stray pointer):
        // never let the survivor inherit the drag mid-gesture
        if (wasDown && down.size > 0) dragging = false;
        return;
      }
      dragging = false;
      dragId = null;
      // flick inertia: a release right after fast motion coasts a touch
      // further (goal nudge; the spring turns it into a soft glide-out).
      // A gesture that was ever multi-touch never flicks — the finger
      // positions jumped when its partner joined or left.
      if (!multi && e.timeStamp - lastT < 90) {
        const coast = (v: number): number =>
          THREE.MathUtils.clamp(v * CAMERA.flickCoastS, -CAMERA.flickMaxRad, CAMERA.flickMaxRad);
        this.orbit(coast(velAz), coast(velPitch));
      }
      velAz = velPitch = 0;
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    // a pointer the browser stops tracking (leaves the surface without a
    // cancel, capture lost on an OS gesture) must not stay in the map
    el.addEventListener('lostpointercapture', (e) => {
      if (down.has(e.pointerId)) endDrag(e);
    });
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
  /**
   * Pinch hand-off: called with the dolly ratio (>1 = fingers closing) before
   * the rig zooms. Return true to claim the gesture — the codex showcase owns
   * the pinch while it holds the rig lock, exactly as it owns the wheel.
   */
  pinch?: (ratio: number) => boolean;
}
