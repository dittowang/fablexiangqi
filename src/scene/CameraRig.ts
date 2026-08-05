/**
 * Spring-damped orbit camera. All motion — user orbit, zoom, event cuts,
 * capture push-ins — goes through the same spring targets; there are no
 * hard cuts anywhere. The scene/camera owner extends this with the event
 * cut language (capture OTS, check push, endgame low orbit); the spring
 * core and the public API stay stable.
 */
import * as THREE from 'three';
import { CAMERA } from '../core/config';
import type { CameraPose, CameraPreset } from '../core/testApi';

const DEG = Math.PI / 180;

interface SpringState {
  azimuth: number; // radians
  pitch: number;
  distance: number;
  target: THREE.Vector3;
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
        this.goal = { azimuth: 0, pitch: 79 * DEG, distance: CAMERA.defaultDistance, target: t.set(0, 0, 0) };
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

  update(dt: number): void {
    if (dt <= 0) {
      this.apply();
      return;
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
      // right-drag or shift-drag orbits; plain drag reserved for picking
      if ((e.buttons & 2) !== 0 || e.shiftKey || (e.buttons & 4) !== 0) {
        this.orbit(-dx * 0.005, dy * 0.004);
      }
    });
    el.addEventListener('pointerup', () => (dragging = false));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(e.deltaY * 0.0012));
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
