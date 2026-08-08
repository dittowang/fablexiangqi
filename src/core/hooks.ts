/**
 * Runtime hook registry — lets subsystem debug stages and later the real
 * game modules plug into main.ts without main importing them eagerly.
 * main.ts mounts debug stages from URL params (?gallery=1, ?anim=1,
 * ?hud=1, ?audio=1) via dynamic import; each stage's mount() receives the
 * MountContext and may register an updater and __fx delegates here.
 */
import type * as THREE from 'three';

export interface MountContext {
  scene: THREE.Scene;
  /** the placeholder/game world root group */
  worldRoot: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
  setCameraPreset: (pose: unknown) => void;
  renderer: THREE.WebGLRenderer;
}

/** structural handle onto scene/CameraRig — avoids a core→scene import */
export interface CameraHandle {
  setPreset(pose: unknown): void;
  /** advances on every user orbit/zoom; guided sweeps yield when it moves */
  userInputCount?(): number;
  cutTo(pose: unknown, opts?: { holdS?: number; lock?: boolean }): () => void;
  focusOn(p: { x: number; y: number; z: number }, distance?: number): void;
  pushIn(amount01: number, durS: number): void;
  shake(mag: number): void;
  setLocked(l: boolean): void;
  pushPose(): void;
  popPose(): void;
}

export interface FxHooks {
  /** per-frame updaters, called with scaled dt before camera update */
  updaters: Set<(dt: number) => void>;
  audioProbe?: (cue: string) => Promise<{ durationS: number; rms: number[]; peak: number }>;
  scrubCapture?: (from: number, to: number, beat: 1 | 2 | 3, t01: number) => Promise<void>;
  /** the live camera rig, registered by main for choreography/set-pieces */
  cameraRig?: CameraHandle;
}

export const fxHooks: FxHooks = {
  updaters: new Set(),
};
