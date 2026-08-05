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

export interface FxHooks {
  /** per-frame updaters, called with scaled dt before camera update */
  updaters: Set<(dt: number) => void>;
  audioProbe?: (cue: string) => Promise<{ durationS: number; rms: number[]; peak: number }>;
  scrubCapture?: (from: number, to: number, beat: 1 | 2 | 3, t01: number) => Promise<void>;
}

export const fxHooks: FxHooks = {
  updaters: new Set(),
};
