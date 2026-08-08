/**
 * CapturedRow v2 — the fallen leave the field ENTIRELY. Two low stone
 * display grounds stand beside the table (see capturedGround.ts); every
 * captured figure is carried off and laid there in neat rows of 8 with 0.5
 * spacing, frozen in its death pose with a slight alternating yaw, so each
 * flank reads as a battlefield cairn: Han's fallen on the right ground
 * (from the default camera, +X), Chu's on the left (−X).
 *
 * Correctness contract — zero corpses on the playfield:
 *
 *  - Live captures: the victim lingers where it fell (the choreographer's
 *    intended aftermath), then leaves. The choreographer only hides a
 *    corpse itself when a sequence survives past its hide timer (long
 *    trebuchet arcs); fast melee sequences resolve FIRST and are dropped
 *    from the update list, so their sink never runs. We take over: once
 *    the linger elapses and no choreography is active, this module plays
 *    the same sink (0.4 s, quadratic) and then lays the body on its slot.
 *  - Sweep invariant: on every move:animEnd / move:undone / review enter /
 *    review exit, any dead-but-visible unit inside the playfield bounds
 *    (|x| ≤ 4.6, |z| ≤ 5.1) is carried off — sink at animEnd (the game is
 *    live, a blink would read as a glitch), instantly on snap contexts.
 *  - Adoption: snap paths (resume replay, takeback, harness FENs) never
 *    fire capture beats; any hidden dead unit with no record here is
 *    placed on the ground directly, so the daises always match the score.
 *  - update() re-asserts every placement each frame — UnitManager.setPieces
 *    (snapped moves) hides dead units and resets transforms/mixers; a
 *    disturbed body is immediately re-laid and re-posed.
 *
 * Poses: units with a death clip (humanoids, horses, elephants) are frozen
 * on the clip's final frame via animationDirector.scrub; machines (chariot,
 * trebuchet) are re-posed to their procedural keel-over end pose.
 *
 * This module touches UnitManager only through its public surface
 * (unit(id), choreo.active, root).
 */
import { bus } from '../core/events';
import { fxHooks } from '../core/hooks';
import { Rng } from '../core/rng';
import { animationDirector } from '../anim/AnimationDirector';
import { PieceType, RED, type Piece, type Side } from '../core/types';
import type { UnitManager } from './UnitManager';
import {
  GROUND_PER_ROW,
  GROUND_TOP_Y,
  buildCapturedGrounds,
  groundSlot,
} from './capturedGround';

/** linger in the field after beat 3 before we carry the body off — matches
 * the choreographer's own hideAfter (2.1 s) + sink margin */
const PLACE_DELAY_S = 2.2;
/** our owned sink: same depth/shape as the choreographer's aftermath */
const SINK_S = 0.4;
const SINK_DEPTH = 0.8;
/** absolute ceiling — past this the body is carried off no matter what */
const PLACE_HARD_CAP_S = 9;
/** playfield bounds: a dead unit inside this box is a defect */
const FIELD_X = 4.6;
const FIELD_Z = 5.1;
/** piece ids are stable 0..31 (core/notation parseFen) */
const MAX_UNITS = 32;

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

interface Sink {
  side: Side;
  slot: number;
  s: number;
  y0: number;
}

interface Placement {
  slot: number;
  side: Side;
  x: number;
  y: number;
  z: number;
}

export class CapturedRow {
  /** victims waiting out their field linger (live captures) */
  private pending: Pending[] = [];
  /** bodies mid-sink on their way off the field */
  private sinking = new Map<number, Sink>();
  /** bodies laid out on the grounds */
  private placed = new Map<number, Placement>();
  /** slot counters per victim side (RED → +X ground, BLACK → −X) */
  private counts: [number, number] = [0, 0];
  private updater = (dt: number): void => this.update(dt);

  constructor(private units: UnitManager) {
    this.units.root.add(buildCapturedGrounds());
    bus.on('capture:beat', ({ beat, victim }) => {
      if (beat !== 3) return;
      this.noteCapture(victim);
    });
    bus.on('game:new', () => this.reset());
    // sweep invariant — zero corpses on the field at every settle point
    bus.on('move:animEnd', () => this.sweep('sink'));
    bus.on('move:undone', () => this.sweep('place'));
    bus.on('review:enter', () => this.sweep('place'));
    bus.on('review:exit', () => this.sweep('place'));
    fxHooks.updaters.add(this.updater);
    this.registerDebug();
  }

  /** live flow: track the victim from beat 3 until it leaves the field */
  private noteCapture(victim: Piece): void {
    if (this.placed.has(victim.id) || this.sinking.has(victim.id)) return;
    if (this.pending.some((p) => p.id === victim.id)) return;
    const slot = this.counts[victim.side]++;
    this.pending.push({ id: victim.id, side: victim.side, t: 0, slot });
  }

  /** full re-sync from an ordered dead list (review stepping, takeback). */
  syncDead(dead: readonly DeadEntry[]): void {
    this.pending = [];
    this.sinking.clear();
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
      this.place(id, sides.get(id)!, slot);
    }
  }

  reset(): void {
    this.pending = [];
    this.sinking.clear();
    for (const [id] of this.placed) this.revive(id);
    this.placed.clear();
    this.counts = [0, 0];
  }

  private inField(x: number, z: number): boolean {
    return Math.abs(x) <= FIELD_X && Math.abs(z) <= FIELD_Z;
  }

  private update(dt: number): void {
    // 1. pending — wait for the choreographer, then take the body over
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      const u = this.units.unit(p.id);
      if (!u || u.piece.alive) {
        this.pending.splice(i, 1); // resurrected (takeback) or torn down
        continue;
      }
      p.t += dt;
      if (!u.built.root.visible) {
        // choreographer finished its own sink+hide (long arcs) — lay it out
        this.pending.splice(i, 1);
        this.place(p.id, p.side, p.slot);
        continue;
      }
      // Fast sequences resolve before their own hide timer and are dropped
      // from the choreographer's update list — their sink never runs. Once
      // the linger elapses and no choreography is writing to unit roots,
      // we own the corpse: play the same sink, then carry it off. Hard cap
      // guards pathological paths (e.g. a scrub-frozen sequence).
      if ((p.t >= PLACE_DELAY_S && !this.units.choreo.active) || p.t >= PLACE_HARD_CAP_S) {
        this.pending.splice(i, 1);
        this.sinking.set(p.id, { side: p.side, slot: p.slot, s: 0, y0: u.built.root.position.y });
      }
    }

    // 2. sinking — quadratic descent, then placement on the ground
    for (const [id, s] of this.sinking) {
      const u = this.units.unit(id);
      if (!u || u.piece.alive) {
        this.sinking.delete(id);
        continue;
      }
      const root = u.built.root;
      if (!root.visible) {
        // something else (choreographer, setPieces) hid it first — done
        this.sinking.delete(id);
        this.place(id, s.side, s.slot);
        continue;
      }
      s.s += dt;
      const k = Math.min(1, s.s / SINK_S);
      root.position.y = s.y0 - SINK_DEPTH * k * k;
      if (k >= 1) {
        this.sinking.delete(id);
        this.place(id, s.side, s.slot);
      }
    }

    // 3. guard — setPieces (snapped moves, takebacks) hides dead units and
    // resets transforms/mixers; re-assert any disturbed placement.
    for (const [id, pl] of this.placed) {
      const u = this.units.unit(id);
      if (!u || u.piece.alive) continue; // resurrection is syncDead's job
      const root = u.built.root;
      if (
        !root.visible ||
        Math.abs(root.position.x - pl.x) > 1e-3 ||
        Math.abs(root.position.y - pl.y) > 1e-3 ||
        Math.abs(root.position.z - pl.z) > 1e-3
      ) {
        this.place(id, pl.side, pl.slot);
      }
    }

    // 4. adoption — dead units nobody tracks. Snap paths (resume replay,
    // harness FENs, takeback forward-replays) never fire capture beats:
    // their dead are hidden by setPieces and would otherwise never reach
    // the grounds. A VISIBLE untracked corpse on the field is the invariant
    // breach the player reported — carry it off with the sink language.
    for (let id = 0; id < MAX_UNITS; id++) {
      if (this.placed.has(id) || this.sinking.has(id)) continue;
      if (this.pending.some((p) => p.id === id)) continue;
      const u = this.units.unit(id);
      if (!u || u.piece.alive) continue;
      const root = u.built.root;
      if (!root.visible || !this.inField(root.position.x, root.position.z)) {
        this.place(id, u.piece.side, this.counts[u.piece.side]++);
      } else if (!this.units.choreo.active) {
        this.sinking.set(id, {
          side: u.piece.side,
          slot: this.counts[u.piece.side]++,
          s: 0,
          y0: root.position.y,
        });
      }
    }
  }

  /**
   * Sweep the playfield: every dead-but-visible unit inside the bounds is
   * carried off — 'sink' plays the 0.4 s descent first (live contexts, a
   * blink mid-recording reads as a glitch), 'place' is immediate (snap
   * contexts where the board just re-laid itself).
   */
  private sweep(mode: 'sink' | 'place'): void {
    for (let id = 0; id < MAX_UNITS; id++) {
      const u = this.units.unit(id);
      if (!u || u.piece.alive) continue;
      const root = u.built.root;
      if (!root.visible || !this.inField(root.position.x, root.position.z)) continue;
      if (this.sinking.has(id)) {
        if (mode === 'sink') continue; // already on its way out
        const s = this.sinking.get(id)!;
        this.sinking.delete(id);
        this.place(id, s.side, s.slot);
        continue;
      }
      let side: Side;
      let slot: number;
      const pi = this.pending.findIndex((p) => p.id === id);
      if (pi >= 0) {
        side = this.pending[pi].side;
        slot = this.pending[pi].slot;
        this.pending.splice(pi, 1);
      } else if (this.placed.has(id)) {
        const pl = this.placed.get(id)!;
        side = pl.side;
        slot = pl.slot;
      } else {
        side = u.piece.side;
        slot = this.counts[side]++;
      }
      if (mode === 'sink') {
        this.sinking.set(id, { side, slot, s: 0, y0: root.position.y });
      } else {
        this.place(id, side, slot);
      }
    }
  }

  /**
   * Lay one fallen figure on its ground slot, re-posed deterministically:
   * death-clip units frozen on the final frame, machines keeled over.
   */
  private place(id: number, side: Side, slot: number): void {
    const u = this.units.unit(id);
    if (!u) return;
    const root = u.built.root;
    const rng = new Rng(((id + 13) * 2654435761) >>> 0);
    const jx = rng.range(-0.06, 0.06);
    const jz = rng.range(-0.07, 0.07);
    const jy = rng.range(-0.2, 0.2);

    const sx: 1 | -1 = side === RED ? 1 : -1; // Han right (+X), Chu left (−X)
    const gs = groundSlot(sx, slot);
    const x = gs.x + jx;
    const z = gs.z + jz;
    const col = slot % GROUND_PER_ROW;
    const humanoid =
      u.piece.type === PieceType.Soldier ||
      u.piece.type === PieceType.Advisor ||
      u.piece.type === PieceType.General;
    // humanoids: heads toward the table, feet outward, alternating yaw down
    // the row. Quads/machines lie ALONG the row (parallel to the table
    // edge) so their long bodies never poke under the table apron.
    const yaw = humanoid
      ? (sx > 0 ? -Math.PI / 2 : Math.PI / 2) + (col % 2 === 0 ? -0.42 : 0.46) + jy
      : (sx > 0 ? 0 : Math.PI) + (col % 2 === 0 ? -0.16 : 0.2) + jy * 0.6;

    root.visible = true;
    u.yaw = yaw;
    u.yawTarget = yaw;
    const key = String(id);
    const hasDeathClip = animationDirector.has(key) && animationDirector.clipOf(key, 'death') !== null;
    let y: number;
    if (hasDeathClip) {
      // humanoids / horses / elephants: freeze the death clip's last frame
      y = GROUND_TOP_Y;
      root.position.set(x, y, z);
      root.rotation.set(0, yaw, 0);
      root.scale.setScalar(humanoid ? 1 : 0.92);
      animationDirector.scrub(key, 'death', 0.9999);
    } else {
      // machines: keel them over HARDER than the field pose — with their
      // crews reset to idle a lightly tipped wreck reads as a parked
      // vehicle, so on the ground the chariot lies rolled onto its side
      // and the trebuchet flat on its back, both seated into the slab
      const chariot = u.piece.type === PieceType.Chariot;
      y = GROUND_TOP_Y - (chariot ? 0.1 : 0.08); // seat the tipped frame
      root.position.set(x, y, z);
      root.rotation.set(chariot ? -0.25 : -0.95, yaw, (chariot ? 0.85 : 0.18) * sx);
      root.scale.setScalar(0.92);
      if (chariot && u.built.mount?.wheelL) u.built.mount.wheelL.rotation.z = 0.85;
    }
    this.placed.set(id, { slot, side, x, y, z });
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
    const root = u.built.root;
    root.rotation.x = 0;
    root.rotation.z = 0;
    root.position.y = 0;
    root.scale.setScalar(1);
    if (u.built.mount?.wheelL) u.built.mount.wheelL.rotation.z = 0;
    const key = String(id);
    if (animationDirector.has(key) && animationDirector.clipOf(key, 'death') !== null) {
      animationDirector.setState(key, 'death', { restart: true, fade: 0 });
      animationDirector.setState(key, 'idle', { fade: 0.03 });
    }
  }

  /** harness probes: __fx.debug.captured */
  private registerDebug(): void {
    if (typeof window === 'undefined') return;
    queueMicrotask(() => {
      const w = window as Window & { __fx?: { debug: Record<string, unknown> } };
      if (!w.__fx) return;
      w.__fx.debug.captured = {
        state: () => ({
          pending: this.pending.map((p) => ({ id: p.id, t: +p.t.toFixed(2), slot: p.slot })),
          sinking: [...this.sinking.keys()],
          placed: [...this.placed.entries()].map(([id, p]) => ({
            id,
            side: p.side,
            slot: p.slot,
            x: +p.x.toFixed(2),
            z: +p.z.toFixed(2),
          })),
          counts: [...this.counts],
        }),
        /** dead units whose visible root sits inside the playfield bounds */
        fieldCorpses: () => {
          const out: { id: number; x: number; z: number }[] = [];
          for (let id = 0; id < MAX_UNITS; id++) {
            const u = this.units.unit(id);
            if (!u || u.piece.alive || !u.built.root.visible) continue;
            const { x, z } = u.built.root.position;
            if (this.inField(x, z)) out.push({ id, x: +x.toFixed(2), z: +z.toFixed(2) });
          }
          return out;
        },
      };
    });
  }
}
