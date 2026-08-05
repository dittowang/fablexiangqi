/**
 * The __fx test/capture API — the contract between the game and
 * tools/capture.mjs. main.ts installs an implementation on window.__fx.
 * EVERY visual claim in this project is verified through this API against
 * real captured frames, never against assumptions about the code.
 *
 * Determinism: `deterministic(seed)` reseeds all Rngs, freezes wall-clock
 * inputs and switches the main loop to explicit stepping. After it, only
 * `stepFrames` advances time. Springs, mixers, shaders (time uniforms),
 * particles all advance from core/clock.
 */
import type { Difficulty, MatchPhase, Move } from './types';

export interface CameraPose {
  /** degrees, 0 = looking from Red side toward Black */
  azimuthDeg: number;
  pitchDeg: number;
  distance: number;
  /** board-frame target, world coords */
  target?: { x: number; y: number; z: number };
}

export type CameraPreset =
  | 'default' // 50° pitch, whole-board read
  | 'low' // endgame low angle
  | 'ots-red' // over-the-shoulder from red side
  | 'ots-black'
  | 'top' // near-top-down
  | 'portrait'; // close single-piece framing (with target)

export interface FxApi {
  /** resolves when scene + first frame are ready */
  ready(): Promise<void>;

  // --- state control ---
  /** Set a position instantly (no animation). Also clears move history. */
  setPosition(fen: string): void;
  /** Play a move. animate=false snaps. Resolves when animation completes. */
  move(from: number, to: number, opts?: { animate?: boolean }): Promise<void>;
  /** Ask the AI to move now (current side). Resolves after anim. */
  aiMove(): Promise<void>;
  setDifficulty(d: Difficulty): void;
  /** Force match phase (light rig, camera language) regardless of heuristics. */
  forcePhase(phase: MatchPhase | null): void;
  skipIntro(): void;
  newGame(difficulty?: Difficulty, opts?: { intro?: boolean }): void;
  state(): { fen: string; moveCount: number; phase: MatchPhase; result: string | null };
  legalMoves(square: number): number[];

  // --- time control ---
  deterministic(seed: number): void;
  /** advance N frames of dtMs each (default 16.667), render each frame */
  stepFrames(n: number, dtMs?: number): Promise<void>;
  setTimeScale(s: number): void;

  // --- camera / render modes ---
  setCamera(pose: CameraPreset | CameraPose): void;
  /** silhouette mode: units flat black, ground paper-white, HUD hidden */
  setSilhouette(on: boolean): void;
  setHudVisible(on: boolean): void;
  /** returns current renderer stats for perf checks */
  perf(): { fps: number; frameMsP95: number; drawCalls: number; triangles: number; pixelRatio: number };
  /** begin/end frame-time sampling window */
  perfBegin(): void;
  perfEnd(): { avgMs: number; p95Ms: number; worstMs: number; frames: number };

  // --- choreography scrubbing ---
  /**
   * Set up a capture (attacker must legally capture victim square) and
   * scrub to a normalized time inside a beat. Deterministic-mode only.
   */
  scrubCapture(from: number, to: number, beat: 1 | 2 | 3, t01: number): Promise<void>;

  // --- audio probe ---
  /** offline-render a named cue, return waveform stats for verification */
  audioProbe(cue: string): Promise<{ durationS: number; rms: number[]; peak: number }>;

  /** free-form debug hooks added by subsystems (namespaced: 'anim.pose', ...) */
  debug: Record<string, unknown>;
}

declare global {
  interface Window {
    __fx: FxApi;
  }
}
