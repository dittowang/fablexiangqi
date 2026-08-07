/**
 * Pigment chip burst — capture disperse VFX. Hard-edged flat mineral-pigment
 * chips (beveled quad + pentagon variants) fly out, arc under gravity, take
 * ONE ground bounce with damping, settle flat on y=0, hold ~0.7 s, then
 * fade by SHRINKING (hard chips never soft-fade like fog).
 *
 * Pooled: two InstancedMeshes (quad 144 + pentagon 96 = 240 instances),
 * per-instance color from a burst palette via instanceColor, gongbi 'ivory'
 * ramp × instance tint so chips still band-shade. Deterministic: all
 * randomness from core/rng visualRng. Meshes are tagged silhouette:'hide'.
 */
import * as THREE from 'three';
import { makeGongbiMaterial } from '../render/GongbiMaterial';
import { visualRng } from '../core/rng';

export interface BurstOpts {
  count?: number;
  /** dominant fling direction (default up) */
  dir?: THREE.Vector3;
  /** 0..1 cone spread around dir */
  spread?: number;
  /** speed scale */
  speed?: number;
}

// wave-2 choreography tune: fewer, LARGER, faster chips that read as hard
// mineral shards (burst counts live in anim/choreography CHOREO_TUNE)
export const PARTICLE_TUNE = {
  // heavy fall: small hard debris reads right at faster-than-real gravity.
  // 5.4 sent chips ~2.8 units up and left them hanging near apex for ~1 s
  // after the victim had already collapsed (crit: "floaty confetti").
  gravity: 10.5, // world units / s² (world ≈ 2.7 m per unit)
  riseBoost: 0.16, // fraction of speed added to vel.y — chips POP, then DROP
  restitution: 0.24,
  tangentialDamp: 0.38,
  spinDamp: 0.25,
  settleHoldS: 0.55,
  shrinkS: 0.22,
  chipR: 0.042,
  chipThick: 0.013,
  speedMin: 1.5,
  speedMax: 3.1,
};

const enum Phase {
  Free = 0,
  Fly = 1,
  Settled = 2,
  Shrink = 3,
}

interface Chip {
  phase: Phase;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spinAxis: THREE.Vector3;
  spin: number; // rad/s
  scale: number;
  scale0: number;
  timer: number;
  bounced: boolean;
}

/** Beveled flat chip: bottom ring radius r, top ring pulled in (bevel). */
function chipGeometry(sides: number, r: number, thick: number): THREE.BufferGeometry {
  const topR = r * 0.62;
  const h = thick / 2;
  const bot: number[][] = [];
  const top: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + (sides === 4 ? Math.PI / 4 : Math.PI / 2);
    bot.push([Math.cos(a) * r, -h, Math.sin(a) * r]);
    top.push([Math.cos(a) * topR, h, Math.sin(a) * topR]);
  }
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // bevel side (two tris, flat facet)
    tri(bot[i], bot[j], top[j]);
    tri(bot[i], top[j], top[i]);
  }
  for (let i = 1; i < sides - 1; i++) {
    tri(top[0], top[i + 1], top[i]); // top cap (up)
    tri(bot[0], bot[i], bot[i + 1]); // bottom cap (down)
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // constant white vertex color so USE_COLOR path is valid; instanceColor tints
  const colors = new Float32Array(pos.length).fill(1);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

class ChipPool {
  mesh: THREE.InstancedMesh;
  chips: Chip[];
  private cursor = 0;
  private dummy = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();

  constructor(sides: number, capacity: number, material: THREE.Material) {
    const geo = chipGeometry(sides, PARTICLE_TUNE.chipR, PARTICLE_TUNE.chipThick);
    this.mesh = new THREE.InstancedMesh(geo, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.userData.silhouette = 'hide';
    this.mesh.count = capacity;
    this.chips = Array.from({ length: capacity }, () => ({
      phase: Phase.Free,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      quat: new THREE.Quaternion(),
      spinAxis: new THREE.Vector3(0, 1, 0),
      spin: 0,
      scale: 0,
      scale0: 1,
      timer: 0,
      bounced: false,
    }));
    // park everything at scale 0
    for (let i = 0; i < capacity; i++) this.writeInstance(i);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
  }

  alloc(): number {
    // ring allocation — oldest chip is recycled under pool pressure
    for (let k = 0; k < this.chips.length; k++) {
      const i = (this.cursor + k) % this.chips.length;
      if (this.chips[i].phase === Phase.Free) {
        this.cursor = (i + 1) % this.chips.length;
        return i;
      }
    }
    const i = this.cursor;
    this.cursor = (i + 1) % this.chips.length;
    return i;
  }

  writeInstance(i: number): void {
    const c = this.chips[i];
    this.s.setScalar(Math.max(1e-5, c.scale));
    this.dummy.compose(c.pos, c.quat, this.s);
    this.mesh.setMatrixAt(i, this.dummy);
  }

  update(dt: number): void {
    const T = PARTICLE_TUNE;
    const chips = this.chips;
    let any = false;
    for (let i = 0; i < chips.length; i++) {
      const c = chips[i];
      if (c.phase === Phase.Free) continue;
      any = true;
      if (c.phase === Phase.Fly) {
        c.vel.y -= T.gravity * dt;
        c.pos.addScaledVector(c.vel, dt);
        c.quat.premultiply(this.q.setFromAxisAngle(c.spinAxis, c.spin * dt));
        const floor = T.chipThick;
        if (c.pos.y <= floor && c.vel.y < 0) {
          if (!c.bounced) {
            c.bounced = true;
            c.pos.y = floor;
            c.vel.y = -c.vel.y * T.restitution;
            c.vel.x *= T.tangentialDamp;
            c.vel.z *= T.tangentialDamp;
            c.spin *= T.spinDamp;
          } else {
            // second touch: settle flat
            c.phase = Phase.Settled;
            c.pos.y = floor * 0.75;
            c.vel.set(0, 0, 0);
            c.spin = 0;
            // lie flat with a random yaw + a hair of tilt (hand-laid pigment)
            const yaw = visualRng.range(0, Math.PI * 2);
            const tilt = visualRng.range(-0.08, 0.08);
            c.quat.setFromEuler(new THREE.Euler(tilt, yaw, tilt * 0.7));
            c.timer = T.settleHoldS + visualRng.range(0, 0.25);
          }
        }
      } else if (c.phase === Phase.Settled) {
        c.timer -= dt;
        if (c.timer <= 0) {
          c.phase = Phase.Shrink;
          c.timer = T.shrinkS;
          c.scale0 = c.scale;
        }
      } else if (c.phase === Phase.Shrink) {
        c.timer -= dt;
        const u = Math.max(0, c.timer / T.shrinkS);
        c.scale = c.scale0 * u * u; // hard chips shrink away, never soft-fade
        if (c.timer <= 0) {
          c.phase = Phase.Free;
          c.scale = 0;
        }
      }
      this.writeInstance(i);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export class PigmentBurstSystem {
  readonly group = new THREE.Group();
  private pools: ChipPool[];
  private color = new THREE.Color();

  constructor() {
    const mat = makeGongbiMaterial('ivory', { vertexColors: true });
    this.pools = [new ChipPool(4, 144, mat), new ChipPool(5, 96, mat)];
    this.group.name = 'pigment-bursts';
    for (const p of this.pools) this.group.add(p.mesh);
  }

  /**
   * Fire a burst. colors = pigment hexes (core/palette) sampled per chip.
   */
  burst(origin: THREE.Vector3, colors: number[], opts: BurstOpts = {}): void {
    const T = PARTICLE_TUNE;
    const count = Math.min(opts.count ?? 26, 200);
    const dir = (opts.dir ?? UP).clone().normalize();
    const spread = opts.spread ?? 0.65;
    const speedScale = opts.speed ?? 1;
    for (let n = 0; n < count; n++) {
      const pool = this.pools[n % 2 === 0 ? 0 : 1];
      const i = pool.alloc();
      const c = pool.chips[i];
      c.phase = Phase.Fly;
      c.bounced = false;
      c.pos.copy(origin).add(
        _tmp.set(visualRng.noise() * 0.03, visualRng.noise() * 0.03, visualRng.noise() * 0.03),
      );
      // cone around dir
      const speed = visualRng.range(T.speedMin, T.speedMax) * speedScale;
      _tmp
        .set(visualRng.noise() * spread, visualRng.noise() * spread * 0.6, visualRng.noise() * spread)
        .add(dir)
        .normalize();
      c.vel.copy(_tmp).multiplyScalar(speed);
      c.vel.y = Math.abs(c.vel.y) * 0.9 + speed * T.riseBoost; // some rise — chips POP
      c.spinAxis
        .set(visualRng.noise(), visualRng.noise(), visualRng.noise())
        .normalize();
      if (!isFinite(c.spinAxis.x)) c.spinAxis.set(0, 1, 0);
      c.spin = visualRng.range(6, 18) * (visualRng.next() < 0.5 ? -1 : 1);
      c.scale = visualRng.range(0.75, 1.5);
      c.timer = 0;
      c.quat.setFromEuler(new THREE.Euler(visualRng.range(0, 3), visualRng.range(0, 3), visualRng.range(0, 3)));
      this.color.set(colors[visualRng.int(0, colors.length)]);
      pool.mesh.setColorAt(i, this.color);
      pool.writeInstance(i);
    }
    for (const p of this.pools) {
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
  }

  update(dt: number): void {
    for (const p of this.pools) p.update(dt);
  }

  /** debug probe: per-active-chip [phase, y, |vel|] rows */
  probeChips(): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const p of this.pools)
      for (const c of p.chips)
        if (c.phase !== 0) out.push([c.phase, +c.pos.y.toFixed(3), +c.vel.length().toFixed(3)]);
    return out;
  }

  /** active chip count (for tests/debug) */
  activeCount(): number {
    let n = 0;
    for (const p of this.pools) for (const c of p.chips) if (c.phase !== Phase.Free) n++;
    return n;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const _tmp = new THREE.Vector3();
