/**
 * CapturedRow — fallen figures along the table edges.
 *
 * When a unit's three-beat death resolves, its body is carried to the
 * victor's side of the table and laid down there: pieces Han captures
 * (Chu victims) line up along the right table edge from Red's POV (+X),
 * Han's own fallen lie along the left edge (−X). Rows of 8 with 0.55
 * spacing, slight deterministic scatter and alternating yaw so the row
 * reads as bodies carried off the field, not a rack of tokens.
 *
 * Poses: humanoids keep their death end pose (the death clip clamps on its
 * last frame — we never reset them to idle); mounts/machines lie in their
 * tipped pose scaled 0.92.
 *
 * This module deliberately does NOT touch UnitManager internals beyond its
 * public surface (unit(id) handles): UnitManager hides a dying unit at
 * dying > 2.05s; we re-show and place the root ourselves shortly after.
 */
import { bus } from '../core/events';
import { fxHooks } from '../core/hooks';
import { Rng } from '../core/rng';
import { animationDirector } from '../anim/AnimationDirector';
import { PieceType, RED, type Piece, type Side } from '../core/types';
import type { UnitManager } from './UnitManager';

const HUMANOID_TYPES = new Set([PieceType.Soldier, PieceType.Advisor, PieceType.General]);

/** moment (s after beat 3) at which we pick the body up — safely past the
 * UnitManager hide at dying > 2.05 so the two writers never race. */
const PLACE_DELAY_S = 2.2;
/** absolute ceiling on waiting for the choreographer to release a corpse */
const PLACE_HARD_CAP_S = 9;

// inset from the rim molding so bodies lie flat on the apron surface, not
// tilted across the rim profile (round-2 minor); overflow rows grow OUTWARD
// but stay on the tabletop (row 1 tops out at 4.77 < half-width 4.85)
const EDGE_X = 4.35;
const ROW_SPACING = 0.42;
const PER_ROW = 8;

export interface DeadEntry {
  id: number;
  side: Side;
}

interface Pending {
  id: number;
  side: Side;
  t: number;
  slot: number;
}

interface Placement {
  slot: number;
  side: Side;
  x: number;
  z: number;
}

export class CapturedRow {
  private pending: Pending[] = [];
  /** slot counters per victim side (RED victims → −X row, BLACK → +X row) */
  private counts: [number, number] = [0, 0];
  /** ids currently laid out in a row (so a re-sync knows whom to revive) */
  private placed = new Map<number, Placement>();
  private updater = (dt: number): void => this.update(dt);

  constructor(private units: UnitManager) {
    bus.on('capture:beat', ({ beat, victim }) => {
      if (beat !== 3) return;
      this.noteCapture(victim);
    });
    bus.on('game:new', () => this.reset());
    fxHooks.updaters.add(this.updater);
  }

  /** live flow: schedule a placement once the death choreography resolves */
  private noteCapture(victim: Piece): void {
    if (this.placed.has(victim.id)) return;
    if (this.pending.some((p) => p.id === victim.id)) return;
    const slot = this.counts[victim.side]++;
    this.pending.push({ id: victim.id, side: victim.side, t: 0, slot });
  }

  /** full re-sync from an ordered dead list (review stepping, takeback). */
  syncDead(dead: readonly DeadEntry[]): void {
    this.pending = [];
    const want = new Map<number, number>();
    const counts: [number, number] = [0, 0];
    const sides = new Map<number, Side>();
    for (const d of dead) {
      want.set(d.id, counts[d.side]++);
      sides.set(d.id, d.side);
    }
    // revive figures that are no longer dead at this ply
    for (const [id] of this.placed) {
      if (!want.has(id)) this.revive(id);
    }
    this.placed.clear();
    this.counts = counts;
    for (const [id, slot] of want) {
      this.place(id, sides.get(id)!, slot, { repose: true });
    }
  }

  reset(): void {
    this.pending = [];
    for (const [id] of this.placed) this.revive(id);
    this.placed.clear();
    this.counts = [0, 0];
  }

  private update(dt: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t += dt;
      if (p.t < PLACE_DELAY_S) continue;
      // long-travel captures (trebuchet arcs) keep the corpse in the
      // choreographer's aftermath list well past PLACE_DELAY_S — placing
      // while that sink still writes root.y makes the body reverse and pop
      // (round-2 motion blocker). Wait until the choreographer releases the
      // root (it hides it when the sink completes); hard cap so a path that
      // never hides cannot orphan the body.
      const u = this.units.unit(p.id);
      const released = !u || !u.built.root.visible;
      if (!released && p.t < PLACE_HARD_CAP_S) continue;
      this.pending.splice(i, 1);
      // live path: the death pose is already clamped on the mixer — do not
      // repose, just carry the body to the edge.
      this.place(p.id, p.side, p.slot, { repose: false });
    }
    // guard: UnitManager.setPieces (snapped moves, takebacks) hides dead
    // units and resets their transforms/mixers. Re-assert any disturbed
    // placement — reposed, since the mixer may have been reset to idle.
    for (const [id, pl] of this.placed) {
      const u = this.units.unit(id);
      if (!u || u.piece.alive) continue; // resurrection is syncDead's job
      const root = u.built.root;
      if (
        !root.visible ||
        Math.abs(root.position.x - pl.x) > 1e-3 ||
        Math.abs(root.position.z - pl.z) > 1e-3
      ) {
        this.place(id, pl.side, pl.slot, { repose: true });
      }
    }
  }

  /**
   * Lay one fallen figure at its slot. `repose` re-freezes the death end
   * pose (needed after UnitManager.setPieces reset everyone to idle).
   */
  private place(id: number, side: Side, slot: number, opts: { repose: boolean }): void {
    const u = this.units.unit(id);
    if (!u) return;
    const root = u.built.root;
    const rng = new Rng(((id + 13) * 2654435761) >>> 0);
    const jx = rng.range(-0.07, 0.07);
    const jz = rng.range(-0.09, 0.09);
    const jy = rng.range(-0.22, 0.22);

    const sx = side === RED ? -1 : 1; // Han's fallen left (−X), Chu's right (+X)
    const row = Math.floor(slot / PER_ROW);
    const col = slot % PER_ROW;
    const x = sx * (EDGE_X + row * ROW_SPACING) + jx;
    // Han's collection starts near the Red end (+Z); Chu's near the Black end
    const z = sx > 0 ? 3.75 - col * ROW_SPACING + jz : -3.75 + col * ROW_SPACING - jz;

    const humanoid = HUMANOID_TYPES.has(u.piece.type);
    // heads toward the table, feet outward; alternate the yaw down the row
    const baseYaw = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    const yaw = baseYaw + (col % 2 === 0 ? -0.42 : 0.46) + jy;

    root.visible = true;
    root.position.set(x, 0, z);
    u.yaw = yaw;
    u.yawTarget = yaw;
    if (humanoid) {
      root.rotation.set(0, yaw, 0);
      root.scale.setScalar(1);
      if (opts.repose && animationDirector.has(String(id))) {
        // freeze the mixer on the death clip's final frame
        animationDirector.scrub(String(id), 'death', 0.9999);
      }
    } else {
      // mounts/machines lie in their tipped pose, slightly shrunk
      root.rotation.set(0, yaw, sx > 0 ? 0.5 : -0.5);
      root.scale.setScalar(0.92);
    }
    this.placed.set(id, { slot, side, x, z });
  }

  /**
   * A previously fallen figure is alive again (takeback / earlier review
   * ply). UnitManager.setPieces has already re-placed it, but a clamped
   * paused death action keeps applying its end pose at full weight — the
   * only public-API way to flush it is to re-enter death (reset() clears
   * paused) and immediately crossfade to idle.
   */
  private revive(id: number): void {
    const u = this.units.unit(id);
    if (!u) return;
    u.built.root.rotation.x = 0;
    u.built.root.rotation.z = 0;
    u.built.root.scale.setScalar(1);
    const key = String(id);
    if (HUMANOID_TYPES.has(u.piece.type) && animationDirector.has(key)) {
      animationDirector.setState(key, 'death', { restart: true, fade: 0 });
      animationDirector.setState(key, 'idle', { fade: 0.03 });
    }
  }
}
