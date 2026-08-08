/**
 * showcase — the codex's live 3D unit stage. While the 图鉴 screen is open
 * the game world (board, backdrop, armies, captured grounds) is hidden and
 * ONE freshly built unit stands on a small stone dais at the origin, still
 * rendered through the full gongbi pipeline (materials, outlines, Sobel,
 * shadows — nothing is swapped out).
 *
 * Interaction contract (input is routed here by main.ts):
 *  - dragging rotates the UNIT around +Y (root.rotation.y += dx), the
 *    camera itself stays put; a slow 0.25 rad/s idle spin resumes ~1 s
 *    after the last touch
 *  - wheel zooms by scaling the portrait camera distance within limits
 *  - the camera rig is LOCKED while the stage is active so plain drags
 *    stop orbiting; the rig's stuck-lock watchdog (CAMERA.lockWatchdogS)
 *    would auto-release a long-lived lock, so the per-frame updater
 *    re-arms it (setLocked(false) → setLocked(true) resets the watchdog
 *    age — deliberate, documented workaround, not a bug)
 *
 * Units play their idle clip through the shared animationDirector under
 * the reserved id 'codex' (piece ids are numeric strings — no collision).
 * The chariot has no idle clip and stands in its authored stance.
 */
import * as THREE from 'three';
import { animationDirector } from '../anim/AnimationDirector';
import { rigFromObject } from '../anim/clips';
import {
  DEFAULT_WALK,
  humanoidClipSet,
  makeBreathLayer,
  type HumanoidMeasure,
} from '../anim/humanoidClips';
import { quadIdleClip, trebuchetIdleUnitClip, type QuadMeasure } from '../anim/quadrupedClips';
import { buildUnit, type BuiltUnit } from '../characters/units';
import { attachOutlines } from '../render/outlines';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import { BOARD, UNIT_SCALE, type UnitSizeKey } from '../core/config';
import { bus } from '../core/events';
import { fxHooks } from '../core/hooks';
import { PieceType, type UnitKind } from '../core/types';
import { WALK_PARAMS } from './UnitManager';

const ANIM_ID = 'codex';
const SPIN_RATE = 0.25; // rad/s idle auto-spin
const SPIN_RESUME_S = 1.0;
const ZOOM_MIN = 0.6;
const ZOOM_MAX = 1.8;
/** initial three-quarter view */
const START_YAW = -0.42;

const TYPE_KEY: Record<string, UnitSizeKey> = {
  general: 'general',
  advisor: 'advisor',
  elephant: 'elephant',
  horse: 'horse',
  chariot: 'chariot',
  cannon: 'cannon',
  soldier: 'soldier',
};

const KIND_TYPE: Record<string, PieceType> = {
  general: PieceType.General,
  advisor: PieceType.Advisor,
  elephant: PieceType.Elephant,
  horse: PieceType.Horse,
  chariot: PieceType.Chariot,
  cannon: PieceType.Cannon,
  soldier: PieceType.Soldier,
};

/** chamfered-corner rectangle (faceted, matches capturedGround language) */
function chamferShape(hw: number, hd: number, c: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-hw + c, -hd);
  s.lineTo(hw - c, -hd);
  s.lineTo(hw, -hd + c);
  s.lineTo(hw, hd - c);
  s.lineTo(hw - c, hd);
  s.lineTo(-hw + c, hd);
  s.lineTo(-hw, hd - c);
  s.lineTo(-hw, -hd + c);
  s.closePath();
  return s;
}

function slab(hw: number, hd: number, h: number, c: number, y0: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(chamferShape(hw, hd, c), {
    depth: h,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y0;
  mesh.userData.silhouette = 'ground';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** dais footprint scale per unit family (chariot needs the full slab) */
const DAIS_SCALE: Record<UnitSizeKey, number> = {
  soldier: 0.62,
  advisor: 0.62,
  general: 0.78,
  horse: 0.78,
  elephant: 0.98,
  chariot: 1.05,
  cannon: 1.0,
};

export class ShowcaseStage {
  private stage = new THREE.Group();
  private dais = new THREE.Group();
  private built: BuiltUnit | null = null;
  private kindShown: UnitKind | null = null;
  private activeFlag = false;
  private worldWasVisible = true;
  private yaw = START_YAW;
  private zoom = 1;
  private dragging = false;
  private lastDragX = 0;
  private sinceTouch = 10;

  constructor(
    private scene: THREE.Scene,
    private world: THREE.Object3D,
  ) {
    this.stage.name = 'codex-showcase';
    const stone = makeGongbiMaterial('stone');
    // small display dais: footing + resting slab, top face at y = 0 so the
    // unit's own plinth sits on the stone exactly like on the board table.
    // XZ-scaled per unit family so it stays a pedestal, never a stage.
    this.dais.add(slab(0.88, 0.88, 0.08, 0.18, -0.2, stone));
    this.dais.add(slab(0.72, 0.72, 0.12, 0.12, -0.12, stone));
    this.stage.add(this.dais);
    fxHooks.updaters.add((dt) => this.tick(dt));
    // safety net: a new game (harness newGame, menu flows) must never leave
    // the world hidden behind a dead showcase
    bus.on('game:new', () => this.exit());
  }

  get active(): boolean {
    return this.activeFlag;
  }

  /** debug probe for the capture harness */
  probe(): { active: boolean; kind: UnitKind | null; yaw: number; zoom: number } {
    return { active: this.activeFlag, kind: this.kindShown, yaw: this.yaw, zoom: this.zoom };
  }

  enter(kind: UnitKind): void {
    if (this.activeFlag) {
      this.show(kind);
      return;
    }
    this.activeFlag = true;
    this.worldWasVisible = this.world.visible;
    this.world.visible = false;
    this.scene.add(this.stage);
    this.yaw = START_YAW;
    this.zoom = 1;
    this.sinceTouch = 10;
    fxHooks.cameraRig?.pushPose();
    fxHooks.cameraRig?.setLocked(true);
    this.show(kind);
  }

  exit(): void {
    if (!this.activeFlag) return;
    this.activeFlag = false;
    this.dragging = false;
    this.disposeUnit();
    this.scene.remove(this.stage);
    this.world.visible = this.worldWasVisible;
    fxHooks.cameraRig?.setLocked(false);
    fxHooks.cameraRig?.popPose();
  }

  /** build (or swap to) the given design; zoom persists, yaw resets so
   *  every unit is revealed at the canonical three-quarter angle */
  show(kind: UnitKind): void {
    if (!this.activeFlag || kind === this.kindShown) return;
    this.disposeUnit();
    const built = buildUnit(kind);
    attachOutlines(built.root);
    this.yaw = START_YAW;
    this.sinceTouch = 10;
    built.root.rotation.y = this.yaw;
    this.stage.add(built.root);
    this.built = built;
    this.kindShown = kind;
    const ds = DAIS_SCALE[TYPE_KEY[kind.split('-')[1]]];
    this.dais.scale.set(ds, 1, ds);
    this.registerIdle(built, kind);
    this.applyCamera();
  }

  // -- input (routed from main.ts) ------------------------------------------

  beginDrag(x: number): void {
    if (!this.activeFlag) return;
    this.dragging = true;
    this.lastDragX = x;
    this.sinceTouch = 0;
  }

  dragMove(x: number): void {
    if (!this.activeFlag || !this.dragging) return;
    const dx = x - this.lastDragX;
    this.lastDragX = x;
    this.sinceTouch = 0;
    this.yaw += dx * ((Math.PI * 1.5) / Math.max(1, innerWidth));
    if (this.built) this.built.root.rotation.y = this.yaw;
  }

  endDrag(): void {
    this.dragging = false;
  }

  wheel(deltaY: number, deltaMode: number): void {
    if (!this.activeFlag) return;
    const raw = deltaMode === 1 ? deltaY * 33 : deltaY;
    const d = Math.max(-240, Math.min(240, raw));
    this.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, this.zoom * Math.exp(d * 0.0012)));
    this.sinceTouch = 0;
    this.applyCamera();
  }

  // -- internals ------------------------------------------------------------

  private tick(dt: number): void {
    if (!this.activeFlag) return;
    // re-arm the camera lock every frame (see header: watchdog workaround)
    fxHooks.cameraRig?.setLocked(false);
    fxHooks.cameraRig?.setLocked(true);
    this.sinceTouch += dt;
    if (!this.dragging && this.sinceTouch > SPIN_RESUME_S && this.built) {
      this.yaw += SPIN_RATE * dt;
      this.built.root.rotation.y = this.yaw;
    }
  }

  private applyCamera(): void {
    if (!this.kindShown) return;
    const t = TYPE_KEY[this.kindShown.split('-')[1]];
    const h = UNIT_SCALE[t];
    // deep assemblies (team + machine) need extra pull-back; the trebuchet
    // is low and long, so it also frames lower
    const deep = t === 'chariot' ? 0.6 : t === 'cannon' ? 0.4 : 0;
    const ty = t === 'cannon' ? 0.42 : h * 0.55;
    const distance = (1.78 + h * 1.4 + deep) * this.zoom;
    fxHooks.cameraRig?.setPreset({
      azimuthDeg: 0,
      pitchDeg: 13,
      distance,
      // +x nudge: the HUD's showcase window sits left of screen center
      // (the info panel owns the right edge) — biasing the orbit target
      // keeps the unit centered INSIDE the window
      target: { x: 0.115 * distance, y: ty, z: 0 },
    });
  }

  private registerIdle(built: BuiltUnit, kind: UnitKind): void {
    const type = KIND_TYPE[kind.split('-')[1]];
    const idStr = ANIM_ID;
    if (type === PieceType.Soldier || type === PieceType.Advisor || type === PieceType.General) {
      const B = built.bones;
      const rootY = (B.root.userData.rest as THREE.Vector3).y;
      const headY = (B.head.userData.rest as THREE.Vector3).y;
      const pelvisY = (B.pelvis.userData.rest as THREE.Vector3).y;
      const m: HumanoidMeasure = {
        height: (headY - rootY) * 1.17,
        legLen: pelvisY - rootY,
      };
      const clipRig = rigFromObject(built.root);
      const clips = humanoidClipSet(m, clipRig, WALK_PARAMS[type] ?? DEFAULT_WALK, 'thrust');
      animationDirector.registerUnit(idStr, {
        root: built.root,
        clips: { idle: clips.idle },
        kind: 'humanoid',
        additive: [makeBreathLayer(m, clipRig)],
      });
    } else if ((type === PieceType.Horse || type === PieceType.Elephant) && built.mount) {
      const M = built.mount;
      const gaitM: QuadMeasure = {
        shoulderH: (M.qChest.userData.rest as THREE.Vector3).y - BOARD.baseHeight,
        legLen: (M.legFL1.userData.rest as THREE.Vector3).y - BOARD.baseHeight,
      };
      const clipRig = rigFromObject(built.root);
      const quadKind = type === PieceType.Horse ? 'horse' : 'elephant';
      animationDirector.registerUnit(idStr, {
        root: built.root,
        clips: { idle: quadIdleClip(quadKind, gaitM, clipRig) },
        kind: quadKind,
      });
    } else if (type === PieceType.Cannon && built.mount) {
      const clipRig = rigFromObject(built.root);
      animationDirector.registerUnit(idStr, {
        root: built.root,
        clips: { idle: trebuchetIdleUnitClip(clipRig) },
        kind: 'trebuchet',
      });
    }
    // chariot: authored stance, no idle clip (matches the board behaviour)
  }

  private disposeUnit(): void {
    if (!this.built) return;
    animationDirector.unregisterUnit(ANIM_ID);
    this.stage.remove(this.built.root);
    this.built.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    this.built = null;
    this.kindShown = null;
  }
}
