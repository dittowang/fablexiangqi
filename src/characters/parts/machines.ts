/**
 * War machines.
 * Chariot: multi-spoke wheels ON wheel bones, armored cab with front rail,
 * canopy (Han square banner-canopy / Chu round parasol), draft pole + two
 * compact ponies.
 * Trebuchet 砲: traction trebuchet — Han A-frame / Chu X-frame on a heavy
 * sled, pivoting arm (own bone) with sling + pull-rope bundle, stone basket.
 * Machine sub-skeleton names (documented here, kept stable for anim):
 *   chariot: mRoot, wheelL, wheelR      trebuchet: tBase, tArm, tSling
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import { mkBone } from '../rig';
import { motifRing, motifStrip } from './armor';
import {
  bevelExtrude,
  chamferRect,
  facetedLathe,
  loftTube,
  mergeGeos,
  pebble,
  ring,
  shaft,
  slab,
  sweepTube,
  xf,
} from './common';

// ---------------------------------------------------------------------------
// chariot
// ---------------------------------------------------------------------------

export const CHARIOT = {
  wheelR: 0.3,
  axleY: 0.3,
  axleZ: -0.06,
  trackX: 0.33,
  floorY: 0.34,
  cabW: 0.46,
  cabD: 0.34,
  wallH: 0.22,
  poleTipZ: 0.5,
  canopyY: 1.22,
};

export interface ChariotBones {
  mRoot: THREE.Bone;
  wheelL: THREE.Bone;
  wheelR: THREE.Bone;
  list: THREE.Bone[];
}

export function makeChariotBones(): ChariotBones {
  const c = CHARIOT;
  const mRoot = mkBone('mRoot', null, new THREE.Vector3(0, 0, 0));
  const wheelL = mkBone('wheelL', mRoot, new THREE.Vector3(c.trackX, c.axleY, c.axleZ));
  const wheelR = mkBone('wheelR', mRoot, new THREE.Vector3(-c.trackX, c.axleY, c.axleZ));
  return { mRoot, wheelL, wheelR, list: [mRoot, wheelL, wheelR] };
}

/** One multi-spoke wheel in the YZ plane centered at origin (rolls about X). */
function wheelGeo(R: number): THREE.BufferGeometry {
  const geos: THREE.BufferGeometry[] = [];
  // rim — 12-facet ring, axis X
  const rim = ring(R, R * 0.075, 12, R * 0.14);
  xf(rim, { r: [0, 0, Math.PI / 2] });
  geos.push(rim);
  // hub — lathe along X
  const hub = facetedLathe(
    [[0, -R * 0.22], [R * 0.12, -R * 0.18], [R * 0.14, 0], [R * 0.12, R * 0.18], [0, R * 0.22]],
    8,
  );
  xf(hub, { r: [0, 0, Math.PI / 2] });
  geos.push(hub);
  // 8 spokes
  for (let i = 0; i < 8; i++) {
    const sp = shaft(R * 0.045, R * 0.95, 5, 1);
    xf(sp, { p: [0, R * 0.48, 0] });
    xf(sp, { r: [(i / 8) * Math.PI * 2, 0, 0] });
    geos.push(sp);
  }
  return mergeGeos(geos);
}

export function addChariot(asm: UnitAssembler, mb: ChariotBones, army: Army): void {
  const c = CHARIOT;
  // wheels on wheel bones
  for (const [bone, sx] of [[mb.wheelL, 1], [mb.wheelR, -1]] as [THREE.Bone, number][]) {
    const w = wheelGeo(c.wheelR);
    xf(w, { p: [sx * c.trackX, c.axleY, c.axleZ] });
    asm.rigid('timber', w, bone);
    const hubcap = facetedLathe([[0, 0], [c.wheelR * 0.09, c.wheelR * 0.03], [0, c.wheelR * 0.1]], 6);
    xf(hubcap, { r: [0, 0, sx * -Math.PI / 2] });
    xf(hubcap, { p: [sx * (c.trackX + c.wheelR * 0.12), c.axleY, c.axleZ] });
    asm.rigid('gold', hubcap, bone);
  }
  // axle
  const axle = shaft(0.03, c.trackX * 2.3, 6, 1);
  xf(axle, { r: [0, 0, Math.PI / 2] });
  xf(axle, { p: [0, c.axleY, c.axleZ] });
  asm.rigid('timber', axle, mb.mRoot);

  // cab floor + walls + front rail
  const floor = slab(c.cabW, c.cabD, 0.05, 0.02);
  xf(floor, { r: [Math.PI / 2, 0, 0] });
  xf(floor, { p: [0, c.floorY - 0.02, c.axleZ + 0.02] });
  asm.rigid('timber', floor, mb.mRoot);
  const wallT = 0.028;
  const square = army.line === 'square';
  // side walls (lacquered, chamfered panels)
  for (const s of [1, -1]) {
    const wall = bevelExtrude(chamferRect(c.cabD * 0.94, c.wallH, c.wallH * (square ? 0.12 : 0.3)), wallT, wallT * 0.35);
    xf(wall, { r: [0, Math.PI / 2, 0] });
    xf(wall, { p: [s * c.cabW * 0.48, c.floorY + c.wallH * 0.5, c.axleZ + 0.02] });
    asm.rigid(army.lacquer, wall, mb.mRoot);
    // the cab carries the army's own ornament, in gold on the lacquer: a
    // 回纹 key fret runs level along the Han car, a 卷云纹 roundel rolls on
    // the Chu one. Colour alone never told the two cars apart at range.
    if (square) {
      const strip = motifStrip(army, c.cabD * 0.78, c.wallH * 0.30, 0.010, 4);
      xf(strip, { r: [0, s * (Math.PI / 2), 0] });
      xf(strip, { p: [s * (c.cabW * 0.48 + wallT * 0.8), c.floorY + c.wallH * 0.46, c.axleZ + 0.02] });
      asm.rigid('gold', strip, mb.mRoot);
    } else {
      const roundel = motifRing(army, {
        radius: c.wallH * 0.34,
        height: c.wallH * 0.10,
        relief: 0.009,
        repeats: 5,
      });
      xf(roundel, { r: [0, s * (Math.PI / 2), 0] });
      xf(roundel, { p: [s * (c.cabW * 0.48 + wallT * 0.8), c.floorY + c.wallH * 0.48, c.axleZ + 0.02] });
      asm.rigid('gold', roundel, mb.mRoot);
    }
  }
  // rear wall
  const rear = bevelExtrude(chamferRect(c.cabW * 0.92, c.wallH * 0.85, c.wallH * (square ? 0.14 : 0.34)), wallT, wallT * 0.35);
  xf(rear, { p: [0, c.floorY + c.wallH * 0.42, c.axleZ + 0.02 - c.cabD * 0.48] });
  asm.rigid(army.lacquer, rear, mb.mRoot);
  // curved front rail — swept tube arc at hand height
  const railPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const x = Math.sin((t - 0.5) * Math.PI) * c.cabW * 0.46;
    const z = c.axleZ + 0.02 + Math.cos((t - 0.5) * Math.PI) * c.cabD * 0.52;
    railPts.push(new THREE.Vector3(x, c.floorY + c.wallH * 0.9, z));
  }
  asm.rigid('gold', sweepTube(railPts, 0.016, 6), mb.mRoot);
  // rail balusters
  for (const t of [0.2, 0.5, 0.8]) {
    const x = Math.sin((t - 0.5) * Math.PI) * c.cabW * 0.46;
    const z = c.axleZ + 0.02 + Math.cos((t - 0.5) * Math.PI) * c.cabD * 0.52;
    const bal = shaft(0.012, c.wallH * 0.9, 5, 1);
    xf(bal, { p: [x, c.floorY + c.wallH * 0.45, z] });
    asm.rigid(army.lacquer, bal, mb.mRoot);
  }

  // draft pole (辕) sweeping forward-up + crossbar (衡) + yokes
  const pole = sweepTube(
    [
      new THREE.Vector3(0, c.floorY - 0.04, c.axleZ - c.cabD * 0.3),
      new THREE.Vector3(0, c.floorY - 0.03, 0.2),
      new THREE.Vector3(0, c.floorY + 0.04, c.poleTipZ - 0.08),
      new THREE.Vector3(0, c.floorY + 0.09, c.poleTipZ),
    ],
    [0.028, 0.026, 0.022, 0.016],
    6,
  );
  asm.rigid('timber', pole, mb.mRoot);
  const bar = shaft(0.016, 0.54, 6, 1);
  xf(bar, { r: [0, 0, Math.PI / 2] });
  xf(bar, { p: [0, c.floorY + 0.07, c.poleTipZ - 0.02] });
  asm.rigid('timber', bar, mb.mRoot);
  for (const s of [1, -1]) {
    const yoke = sweepTube(
      [
        new THREE.Vector3(s * 0.225, c.floorY + 0.06, c.poleTipZ - 0.02),
        new THREE.Vector3(s * 0.225, c.floorY - 0.02, c.poleTipZ),
        new THREE.Vector3(s * 0.195, c.floorY - 0.09, c.poleTipZ + 0.01),
      ],
      [0.013, 0.012, 0.009],
      5,
    );
    asm.rigid('timber', yoke, mb.mRoot);
  }

  // canopy — pole at the cab rear (clear of the driver) + army-specific roof
  const postZ = c.axleZ - c.cabD * 0.34;
  const post = shaft(0.018, c.canopyY - c.floorY + 0.05, 6, 1);
  xf(post, { p: [0, (c.canopyY + c.floorY) / 2, postZ] });
  asm.rigid(army.lacquer, post, mb.mRoot);
  if (army.square) {
    // Han: square banner-canopy — flat pyramid, 4-seg lathe
    const roof = facetedLathe(
      [[0.3, 0], [0.315, 0.018], [0.1, 0.105], [0.03, 0.12], [0, 0.12]],
      4,
      Math.PI / 4,
    );
    xf(roof, { p: [0, c.canopyY, postZ] });
    asm.rigid(army.clothAlt, roof, mb.mRoot);
    // hanging cloth valance strips under the 4 eaves
    for (let i = 0; i < 4; i++) {
      const phi = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const val = slab(0.3, 0.055, 0.012, 0.008);
      xf(val, { r: [0, phi + Math.PI / 2, 0] });
      xf(val, { p: [Math.sin(phi) * 0.18, c.canopyY - 0.022, postZ + Math.cos(phi) * 0.18] });
      asm.rigid(army.clothAlt, val, mb.mRoot);
    }
  } else {
    // Chu: round parasol 伞盖 with drooping faceted rim
    const roof = facetedLathe(
      [[0.27, 0], [0.28, 0.02], [0.2, 0.09], [0.08, 0.13], [0, 0.14]],
      9,
    );
    xf(roof, { p: [0, c.canopyY, postZ] });
    asm.rigid(army.clothAlt, roof, mb.mRoot);
    // rim tassels
    for (let i = 0; i < 6; i++) {
      const phi = (i / 6) * Math.PI * 2;
      const tas = shaft(0.007, 0.05, 4, 1);
      xf(tas, { p: [Math.sin(phi) * 0.27, c.canopyY - 0.03, postZ + Math.cos(phi) * 0.27] });
      asm.rigid('gold', tas, mb.mRoot);
    }
  }
  const finial = facetedLathe([[0, 0], [0.025, 0.02], [0.02, 0.05], [0, 0.075]], 6);
  xf(finial, { p: [0, c.canopyY + 0.12, postZ] });
  asm.rigid('gold', finial, mb.mRoot);
}

// ---------------------------------------------------------------------------
// trebuchet 砲
// ---------------------------------------------------------------------------

export const TREB = {
  axleY: 0.55,
  axleZ: -0.02,
  frameX: 0.19,
  armLen: 0.88,
  /** fraction of arm on the pull (front/+Z) side */
  shortFrac: 0.32,
  // lowered from 0.72: at 0.72 the resting arm tip crossed a general's
  // crown when a cannon parks directly in front of the palace (the most
  // common central-cannon formation) — round-2 scene defect
  armPitch: 0.55, // radians above horizontal, long end up toward -Z
  sledL: 0.88,
  /** runner center x — runners flank the central plinth medallion */
  runnerX: 0.33,
  /** cross planks clear the plinth top (BOARD.baseHeight) */
  plankY: 0.12,
};

export interface TrebBones {
  tBase: THREE.Bone;
  tArm: THREE.Bone;
  tSling: THREE.Bone;
  list: THREE.Bone[];
}

export function makeTrebuchetBones(): TrebBones {
  const t = TREB;
  const tBase = mkBone('tBase', null, new THREE.Vector3(0, 0, 0));
  const tArm = mkBone('tArm', tBase, new THREE.Vector3(0, t.axleY, t.axleZ));
  const tipLocal = armTip();
  const tSling = mkBone('tSling', tArm, tipLocal);
  return { tBase, tArm, tSling, list: [tBase, tArm, tSling] };
}

/** unit-space arm tip (long/sling end) */
export function armTip(): THREE.Vector3 {
  const t = TREB;
  const L = t.armLen * (1 - t.shortFrac);
  return new THREE.Vector3(
    0,
    t.axleY + Math.sin(t.armPitch) * L,
    t.axleZ - Math.cos(t.armPitch) * L,
  );
}

/** unit-space short (pull) end */
export function armButt(): THREE.Vector3 {
  const t = TREB;
  const L = t.armLen * t.shortFrac;
  return new THREE.Vector3(
    0,
    t.axleY - Math.sin(t.armPitch) * L,
    t.axleZ + Math.cos(t.armPitch) * L,
  );
}

export function addTrebuchet(asm: UnitAssembler, tb: TrebBones, army: Army): void {
  const t = TREB;
  // sled base — two tall runners flanking the plinth + cross planks above it
  for (const s of [1, -1]) {
    const runner = slab(0.07, 0.1, t.sledL, 0.025);
    xf(runner, { p: [s * t.runnerX, 0.052, 0] });
    asm.rigid('timber', runner, tb.tBase);
    // upturned sled nose
    const nose = sweepTube(
      [
        new THREE.Vector3(s * t.runnerX, 0.05, t.sledL * 0.5),
        new THREE.Vector3(s * t.runnerX, 0.09, t.sledL * 0.58),
        new THREE.Vector3(s * t.runnerX, 0.16, t.sledL * 0.62),
      ],
      [0.032, 0.026, 0.012],
      5,
    );
    asm.rigid('timber', nose, tb.tBase);
  }
  for (const z of [-t.sledL * 0.38, 0, t.sledL * 0.38]) {
    const plank = slab(t.runnerX * 2 + 0.1, 0.1, 0.045, 0.015);
    xf(plank, { r: [Math.PI / 2, 0, 0] });
    xf(plank, { p: [0, t.plankY, z] });
    asm.rigid('timber', plank, tb.tBase);
  }

  // frame: Han A-frame / Chu X-frame
  const legR = 0.026;
  if (army.square) {
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const a = new THREE.Vector3(sx * t.frameX, t.plankY, sz * 0.24 + t.axleZ);
        const b = new THREE.Vector3(sx * t.frameX, t.axleY + 0.02, t.axleZ);
        const leg = shaft(legR, a.distanceTo(b) + 0.05, 6, 1);
        const dir = b.clone().sub(a).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        leg.applyQuaternion(q);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        xf(leg, { p: [mid.x, mid.y, mid.z] });
        asm.rigid('timber', leg, tb.tBase);
      }
      // A-frame tie bar
      const tie = slab(0.05, 0.035, 0.36, 0.01);
      xf(tie, { p: [sx * t.frameX, t.axleY * 0.5, t.axleZ] });
      asm.rigid('timber', tie, tb.tBase);
    }
  } else {
    // X-frame: legs cross, tips rise above the axle
    for (const sx of [1, -1]) {
      for (const sz of [1, -1]) {
        const a = new THREE.Vector3(sx * t.frameX, t.plankY, sz * 0.26 + t.axleZ);
        const b = new THREE.Vector3(sx * t.frameX, t.axleY + 0.13, -sz * 0.13 + t.axleZ);
        const leg = shaft(legR, a.distanceTo(b) + 0.04, 6, 1);
        const dir = b.clone().sub(a).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        leg.applyQuaternion(q);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        xf(leg, { p: [mid.x, mid.y, mid.z] });
        asm.rigid('timber', leg, tb.tBase);
      }
      // gold cross-boss at the intersection
      const boss = facetedLathe([[0, 0], [0.032, 0.012], [0.032, 0.03], [0, 0.042]], 6);
      xf(boss, { r: [0, 0, Math.PI / 2] });
      xf(boss, { p: [sx * (t.frameX + 0.015), t.axleY - 0.135, t.axleZ + 0.045] });
      asm.rigid('gold', boss, tb.tBase);
    }
  }
  // axle beam
  const axle = shaft(0.024, t.frameX * 2 + 0.14, 6, 1);
  xf(axle, { r: [0, 0, Math.PI / 2] });
  xf(axle, { p: [0, t.axleY, t.axleZ] });
  asm.rigid('timber', axle, tb.tBase);

  // pivoting arm — tapered beam through the axle, rigid to tArm
  const tip = armTip();
  const butt = armButt();
  const armDir = tip.clone().sub(butt).normalize();
  const armGeo = facetedLathe(
    [
      [0, 0],
      [0.034, 0.03],
      [0.03, t.armLen * 0.35],
      [0.022, t.armLen * 0.8],
      [0.016, t.armLen - 0.02],
      [0, t.armLen],
    ],
    6,
  );
  {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), armDir);
    armGeo.applyQuaternion(q);
    armGeo.translate(butt.x, butt.y, butt.z);
  }
  asm.rigid('timber', armGeo, tb.tArm);
  // axle collar on arm
  const collar = ring(0.045, 0.014, 6);
  xf(collar, { r: [0, 0, Math.PI / 2] });
  xf(collar, { p: [0, t.axleY, t.axleZ] });
  asm.rigid('gold', collar, tb.tArm);

  // Sling — two ropes + pouch, rigid to tSling (own bone at arm tip).
  // Ropes are LOFTED with a taper and a real hang: a 4-sided constant-radius
  // sweep is a wire, and the one part of this machine the eye follows when
  // it fires is exactly this rope.
  const pouchAt = tip.clone().add(new THREE.Vector3(0, -0.3, -0.06));
  for (const s of [1, -1]) {
    const rope = loftTube(
      [
        tip.clone().add(new THREE.Vector3(s * 0.010, 0.004, 0)),
        tip.clone().add(new THREE.Vector3(s * 0.030, -0.10, -0.026)),
        tip.clone().add(new THREE.Vector3(s * 0.036, -0.19, -0.050)),
        pouchAt.clone().add(new THREE.Vector3(s * 0.014, 0.02, 0)),
      ],
      [0.0050, 0.0068, 0.0068, 0.0046],
      5,
      { smooth: 1 },
    );
    asm.rigid('leather', rope, tb.tSling);
  }
  // pouch — a slack leather bag closing round the stone
  const pouch = facetedLathe(
    [[0, 0], [0.032, 0.004], [0.052, 0.020], [0.058, 0.048], [0.048, 0.072], [0.050, 0.086], [0.022, 0.092], [0, 0.088]],
    9,
  );
  xf(pouch, { p: [pouchAt.x, pouchAt.y - 0.02, pouchAt.z] });
  asm.rigid('leather', pouch, tb.tSling);
  // a stone waiting in the sling pouch
  const load = pebble(0.034, 0.8, 1.7);
  xf(load, { p: [pouchAt.x, pouchAt.y + 0.035, pouchAt.z] });
  asm.rigid('stone', load, tb.tSling);

  // pull-rope bundle from the short end down to a grab bar (crew grip height)
  const barAt = butt.clone().add(new THREE.Vector3(0, -0.06, 0.13));
  for (const k of [-1, 0, 1]) {
    const rope = loftTube(
      [
        butt.clone().add(new THREE.Vector3(k * 0.014, 0.004, 0)),
        butt.clone().add(new THREE.Vector3(k * 0.026, -0.09, 0.028)),
        butt.clone().add(new THREE.Vector3(k * 0.038, -0.17, 0.062)),
        barAt.clone().add(new THREE.Vector3(k * 0.05, 0.02, 0)),
      ],
      [0.0044, 0.0064, 0.0064, 0.0044],
      5,
      { smooth: 1 },
    );
    asm.rigid('leather', rope, tb.tArm);
  }
  const grab = shaft(0.013, 0.2, 5, 1);
  xf(grab, { r: [0, 0, Math.PI / 2] });
  xf(grab, { p: [barAt.x, barAt.y, barAt.z] });
  asm.rigid('timber', grab, tb.tArm);

  // stone basket on the rear cross plank + ammo
  const bx = t.runnerX * 0.62;
  const bz = -t.sledL * 0.38;
  const tub = facetedLathe(
    [[0.02, 0.0], [0.1, 0.01], [0.115, 0.09], [0.1, 0.095], [0.085, 0.04], [0.02, 0.035]],
    8,
  );
  xf(tub, { p: [bx, t.plankY + 0.02, bz] });
  asm.rigid('timber', tub, tb.tBase);
  for (const [dx, dz, ph] of [[0, 0, 0.3], [0.045, 0.02, 2.1], [-0.03, 0.04, 4.2]] as [number, number, number][]) {
    const st = pebble(0.032, 0.85, ph);
    xf(st, { p: [bx + dx, t.plankY + 0.06, bz + dz] });
    asm.rigid('stone', st, tb.tBase);
  }
}
