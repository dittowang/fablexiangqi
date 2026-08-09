/**
 * Mounts — horse and elephant on the quadruped rig.
 *
 * Same rebuild as the humanoids: legs are ONE lofted surface per chain
 * flowing through knee and hock instead of two cones butted at a joint,
 * necks and heads are lofted with a real muscle profile, and hide takes the
 * assembler's 分染 smooth-shading policy (`horsePale`/`horseDark`/
 * `elephantHide` are all smooth families) so the pigment bands sweep round
 * the barrel as contours. Tack, barding and howdah timber stay struck.
 *
 * ARMY LANGUAGE ON THE ANIMALS TOO, and not merely as colour: Han barding
 * is SQUARE PLATE cut from the army's own lamellar module in level courses
 * with a 回纹 band; Chu barding is the small pointed SCALE in staggered
 * diagonal overlap with 卷云纹 scrollwork and curled terminations. A Han
 * elephant and a Chu elephant differ in what their armour is MADE OF.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { QuadrupedRig } from '../rig';
import { course, motifBand, motifRing } from './armor';
import {
  authored,
  bevelExtrude,
  facetedLathe,
  lamellarRow,
  loftTube,
  mirrorX,
  ring,
  sectionRing,
  slab,
  stitchRings,
  sweepTube,
  xf,
} from './common';

/** Lathe around the Z axis (rotateX maps profile axis +Y → +Z). */
function latheZ(
  profile: [number, number][],
  seg: number,
  phiStart = 0,
  phiLength = Math.PI * 2,
): THREE.BufferGeometry {
  const g = facetedLathe(profile, seg, phiStart, phiLength);
  xf(g, { r: [Math.PI / 2, 0, 0] });
  return g;
}

/**
 * A quadruped barrel as a stack of vertical sections along Z — deep through
 * the girth, tucked at the flank, dropping away at chest and rump. A lathe
 * can only give a spindle; an animal's ribcage is an egg squashed
 * side-to-side with the mass carried low, and that is what reads as a
 * living body once shading is smooth.
 */
function barrelStack(
  L: number,
  bands: [number, number, number, number][],
  n = 14,
): THREE.BufferGeometry {
  // bands: [z/L, lateral half-width, height above the axis, depth below it].
  // Authored TAIL→NOSE because that is the readable order, and stitched
  // NOSE→TAIL because it has to be: `sectionRing` puts index 0 at the
  // section's front and advances toward −X, and that winding only comes out
  // outward-facing when the stack marches in −Z.
  const rings = [...bands].reverse().map(([zf, halfW, top, bot]) => {
    const r = sectionRing(0, {
      halfW,
      front: top,
      back: Math.abs(bot),
      kFront: 0.94,
      kBack: 0.86,
    }, n);
    // the ring is authored in XZ; stand it up in XY at z = zf·L
    return r.map((v) => new THREE.Vector3(v.x, v.z, zf * L));
  });
  return stitchRings(rings, { capStart: true, capEnd: true });
}

export interface HorseOpts {
  barding?: boolean;
  saddle?: boolean;
  mane?: 'pale' | 'dark';
  /** chariot draft team: smaller tack, no barding, plainer mane */
  pony?: boolean;
}

export function addHorse(asm: UnitAssembler, rig: QuadrupedRig, army: Army, opts: HorseOpts = {}): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const square = army.line === 'square';
  const bones = rig.bones as unknown as Record<string, THREE.Bone>;
  // Mane and tail need a VALUE break against the hide, not a name: Han's
  // pale dun takes a dark bay mane, but Chu's hide is already `horseDark`
  // and a horseDark mane on it is invisible — the Chu team read as bare
  // wooden hobby-horses. Ink lacquer is a step below the hide and is
  // already on every Chu unit, so it costs no new draw call.
  const maneFam = opts.mane === 'pale' ? 'horsePale' : square ? 'horseDark' : 'lacquerBlack';
  // A chariot brings TWO of these, and they stand behind the car with the
  // driver and the canopy in front of them. They get a coarser tier — two
  // sides off every loft, no jaw mass, no haunch swell, no forelock — which
  // is invisible at the framing where a 車 is ever read and worth ~1.5k
  // triangles a car.
  const pony = !!opts.pony;
  const SIDES = pony
    ? { barrel: 9, neck: 8, head: 7, mane: 5, tail: 6, leg: 6 }
    : { barrel: 12, neck: 10, head: 9, mane: 6, tail: 7, leg: 7 };

  // barrel — deep girth, tucked flank, dropped chest
  const barrel = barrelStack(L, [
    [-0.50, B * 0.10, B * 0.14, -B * 0.10],
    [-0.44, B * 0.62, B * 0.82, -B * 0.54],
    [-0.30, B * 0.86, B * 1.02, -B * 0.86],
    [-0.10, B * 0.90, B * 0.98, -B * 0.94],
    [0.06, B * 0.86, B * 0.96, -B * 1.00], // girth: deepest, narrowest
    [0.22, B * 0.90, B * 1.00, -B * 0.94],
    [0.36, B * 0.80, B * 0.98, -B * 0.72],
    [0.46, B * 0.44, B * 0.72, -B * 0.36],
    [0.50, B * 0.08, B * 0.20, -B * 0.06],
  ], SIDES.barrel);
  xf(barrel, { p: [0, q.bodyY, 0.01] });
  asm.organic(army.horse, barrel, bones, { qRoot: B * 0.75, qChest: B * 0.75 });

  // neck — ONE lofted surface from the withers to the poll, crested along
  // the top line and flattened side to side, so a head turn bends a neck
  // instead of swinging a cone
  const nb = rig.pos('qNeck');
  const hb = rig.pos('qHead');
  const neckDir = hb.clone().sub(nb).normalize();
  const neck = loftTube(
    [
      nb.clone().addScaledVector(neckDir, -B * 0.62),
      nb.clone().addScaledVector(neckDir, -B * 0.18),
      nb.clone().lerp(hb, 0.42),
      nb.clone().lerp(hb, 0.78),
      hb.clone().addScaledVector(neckDir, B * 0.16),
    ],
    [B * 0.72, B * 0.60, B * 0.46, B * 0.36, B * 0.30],
    SIDES.neck,
    { section: [0.70, 1.06], smooth: 1 },
  );
  asm.organic(army.horse, neck, bones, { qChest: B * 0.8, qNeck: B * 0.45, qHead: B * 0.32 });

  // head — poll → cheek mass → muzzle as one loft; the cheek is the swell
  // that tells a horse skull from a tapered peg
  const headDir = new THREE.Vector3(0, -0.34, 0.94).normalize();
  const muzzle = hb.clone().addScaledVector(headDir, q.headLen);
  const head = loftTube(
    [
      hb.clone().addScaledVector(headDir, -q.headLen * 0.20),
      hb.clone().addScaledVector(headDir, q.headLen * 0.10),
      hb.clone().addScaledVector(headDir, q.headLen * 0.34),
      hb.clone().addScaledVector(headDir, q.headLen * 0.68),
      muzzle.clone().addScaledVector(headDir, -q.headLen * 0.08),
      muzzle.clone(),
    ],
    [B * 0.29, B * 0.34, B * 0.30, B * 0.22, B * 0.20, B * 0.15],
    SIDES.head,
    { section: [0.78, 1.02], smooth: 1 },
  );
  asm.rigid(army.horse, head, rig.bones.qHead);
  if (!pony) {
    // jaw/cheek plate under the poll
    const jaw = loftTube(
      [
        hb.clone().addScaledVector(headDir, q.headLen * 0.06).add(new THREE.Vector3(0, -B * 0.14, 0)),
        hb.clone().addScaledVector(headDir, q.headLen * 0.26).add(new THREE.Vector3(0, -B * 0.16, 0)),
        hb.clone().addScaledVector(headDir, q.headLen * 0.46).add(new THREE.Vector3(0, -B * 0.12, 0)),
      ],
      [B * 0.20, B * 0.22, B * 0.10],
      7,
      { section: [0.86, 1], smooth: 1 },
    );
    asm.rigid(army.horse, jaw, rig.bones.qHead);
  }

  // crest mane — a lofted ridge riding the neck's OWN top line, so it stays
  // on the crest through a head turn. Section is thin across and tall
  // vertically: a mane is a blade of hair standing on the neck, and a
  // separately-placed extruded strip just sat on the withers as a wedge.
  {
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(neckDir, -neckDir.y).normalize();
    const at = (t: number, lift: number): THREE.Vector3 =>
      nb.clone().lerp(hb, t).addScaledVector(up, B * lift);
    // The crest must taper at BOTH ends and sit only a little proud of the
    // neck. Swelling straight from nothing to a third of the barrel radius
    // one station in gives a shark fin at the withers, which is what the
    // first pass shipped: from the profile camera the horse grew a horn.
    const k = square ? 1 : 1.12;
    const mane = loftTube(
      [
        nb.clone().addScaledVector(neckDir, -B * 0.50).addScaledVector(up, B * 0.34),
        at(0.10, 0.48), at(0.36, 0.40), at(0.62, 0.33), at(0.86, 0.27),
        hb.clone().addScaledVector(neckDir, B * 0.12).addScaledVector(up, B * 0.20),
      ],
      [B * 0.05, B * 0.22 * k, B * 0.23 * k, B * 0.20 * k, B * 0.15 * k, B * 0.03],
      SIDES.mane,
      { section: [0.34, 1], smooth: 1 },
    );
    asm.organic(maneFam, mane, bones, { qNeck: B * 0.6, qHead: B * 0.3, qChest: B * 0.6 });
  }
  // forelock tuft
  if (!pony) {
    const tuft = loftTube(
      [
        hb.clone().add(new THREE.Vector3(0, B * 0.36, 0)),
        hb.clone().add(new THREE.Vector3(0, B * 0.52, B * 0.24)),
        hb.clone().add(new THREE.Vector3(0, B * 0.42, B * 0.48)),
      ],
      [B * 0.13, B * 0.09, B * 0.01],
      6,
      { section: [0.7, 1], smooth: 1 },
    );
    asm.rigid(maneFam, tuft, rig.bones.qHead);
  }

  // ears — authored wedges
  const earG = authored(
    [
      [0, 0, 0], [B * 0.1, 0, -B * 0.06], [B * 0.02, B * 0.28, -B * 0.1], [B * 0.1, 0.02, B * 0.05],
    ],
    [[0, 1, 2], [1, 3, 2], [3, 0, 2], [0, 3, 1]],
  );
  for (const s of [1, -1]) {
    const e = s === 1 ? earG.clone() : mirrorX(earG);
    xf(e, { r: [-0.3, 0, s * -0.25] });
    xf(e, { p: [hb.x + s * B * 0.2, hb.y + B * 0.32, hb.z - B * 0.05] });
    asm.rigid(army.horse, e, rig.bones.qHead);
  }
  earG.dispose();
  // eyes — small ink almond wedges on the skull sides (gongbi dot-eye)
  for (const s of [1, -1]) {
    const eye = authored(
      [
        [0, 0, -B * 0.06], [0, B * 0.05, 0.0], [0, -B * 0.02, B * 0.05], [s * B * 0.03, 0.01, 0],
      ],
      [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
    );
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.24).add(new THREE.Vector3(s * B * 0.20, B * 0.11, 0));
    xf(eye, { p: [at.x, at.y, at.z] });
    asm.rigid('lacquerBlack', eye, rig.bones.qHead);
  }

  // bridle — muzzle band + browband, in leather (a wrap, so it stays smooth)
  const nose = ring(B * 0.22, B * 0.032, 8);
  {
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), headDir);
    nose.applyQuaternion(qq);
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.72);
    nose.translate(at.x, at.y, at.z);
  }
  asm.rigid('leather', nose, rig.bones.qHead);
  const brow = ring(B * 0.31, B * 0.028, 8);
  {
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), headDir);
    brow.applyQuaternion(qq);
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.16);
    brow.translate(at.x, at.y, at.z);
  }
  asm.rigid('leather', brow, rig.bones.qHead);
  if (!pony) {
    // cheek boss — Han a square stud, Chu a curled cloud plate
    for (const s of [1, -1]) {
      const boss = square
        ? slab(B * 0.11, B * 0.11, B * 0.04, B * 0.02)
        : facetedLathe([[0, 0], [B * 0.07, B * 0.012], [B * 0.05, B * 0.035], [0, B * 0.045]], 8);
      const at = hb.clone().addScaledVector(headDir, q.headLen * 0.42)
        .add(new THREE.Vector3(s * B * 0.20, 0, 0));
      if (!square) xf(boss, { r: [0, 0, s * (Math.PI / 2)] });
      xf(boss, { p: [at.x, at.y, at.z] });
      asm.rigid('gold', boss, rig.bones.qHead);
    }
  }

  addQuadLegs(asm, rig, army.horse, {
    upperR: B * 0.36,
    kneeR: B * 0.18,
    cannonR: B * 0.13,
    hoofR: B * 0.17,
    sides: SIDES.leg,
    smooth: pony ? 0 : 1,
  });

  // haunch — a swell against the rear barrel rather than a flat plate
  for (const s of pony ? [] : [1, -1]) {
    const haunch = loftTube(
      [
        new THREE.Vector3(s * B * 0.30, q.bodyY + B * 0.34, -L * 0.24),
        new THREE.Vector3(s * B * 0.72, q.bodyY + B * 0.18, -L * 0.30),
        new THREE.Vector3(s * B * 0.80, q.bodyY - B * 0.22, -L * 0.34),
        new THREE.Vector3(s * B * 0.58, q.bodyY - B * 0.56, -L * 0.30),
      ],
      [B * 0.22, B * 0.40, B * 0.38, B * 0.16],
      8,
      { section: [1, 1.25], smooth: 1 },
    );
    asm.organic(army.horse, haunch, bones, { qRoot: B * 0.9 });
  }

  // tail — a dock swinging back off the croup and then a brush that FALLS.
  // Carried straight out behind (the old two-point sweep) it read as a
  // black scythe blade in profile, which is the one silhouette a horse
  // must not have.
  const t1 = rig.pos('tail1');
  const t2 = rig.pos('tail2');
  const tail = loftTube(
    [
      t1.clone().add(new THREE.Vector3(0, B * 0.10, 0.01)),
      t1,
      t1.clone().lerp(t2, 0.55).add(new THREE.Vector3(0, 0.01, -0.01)),
      t2,
      t2.clone().add(new THREE.Vector3(0, -q.tailLen * 0.34, -q.tailLen * 0.05)),
      t2.clone().add(new THREE.Vector3(0, -q.tailLen * 0.70, q.tailLen * 0.02)),
    ],
    [B * 0.08, B * 0.16, B * 0.21, B * 0.22, B * 0.16, B * 0.03],
    SIDES.tail,
    { section: [0.86, 1], smooth: 1 },
  );
  asm.organic(maneFam, tail, bones, { tail1: B * 0.22, tail2: B * 0.24 });

  if (opts.saddle !== false) {
    // saddle blanket — Han squares off its corners, Chu rounds them
    const blanket = latheZ(
      [
        [B * 1.06, -L * 0.17],
        [B * 1.10, -L * 0.15],
        [B * 1.06, 0],
        [B * 1.10, L * 0.13],
        [B * 1.06, L * 0.15],
      ],
      square ? 6 : 10,
      Math.PI - 1.65,
      3.3,
    );
    xf(blanket, { s: [0.92, 1.05, 1] });
    xf(blanket, { p: [0, q.bodyY + B * 0.02, 0.02] });
    asm.rigid(army.clothAlt, blanket, rig.bones.qRoot);
    // saddle seat — a DISHED pad, not a chest. Six lathe segments across a
    // 1.7-radian arc with a 25% profile step is a box with a lid; the seat
    // now dips in the middle, rises smoothly to pommel and cantle, and gets
    // enough segments that the dish is a curve.
    const seat = latheZ(
      square
        ? [
          [B * 1.40, -L * 0.115], [B * 1.30, -L * 0.100], [B * 1.19, -L * 0.060],
          [B * 1.15, 0], [B * 1.19, L * 0.055], [B * 1.31, L * 0.095], [B * 1.42, L * 0.110],
        ]
        : [
          [B * 1.46, -L * 0.120], [B * 1.33, -L * 0.098], [B * 1.18, -L * 0.055],
          [B * 1.14, 0], [B * 1.18, L * 0.050], [B * 1.34, L * 0.092], [B * 1.48, L * 0.114],
        ],
      square ? 9 : 12,
      Math.PI - 0.80,
      1.6,
    );
    xf(seat, { s: [0.86, 1.02, 1] });
    xf(seat, { p: [0, q.bodyY + B * 0.02, 0.02] });
    asm.rigid('leather', seat, rig.bones.qRoot, { shade: 'hard' });
    // pommel and cantle arches — Han squares them off, Chu curls them
    for (const [z, lean] of [[-L * 0.125, -0.5], [L * 0.120, 0.5]] as [number, number][]) {
      const arch = latheZ(
        square
          ? [[B * 1.40, 0], [B * 1.52, B * 0.10], [B * 1.46, B * 0.16]]
          : [[B * 1.44, 0], [B * 1.58, B * 0.09], [B * 1.44, B * 0.20]],
        square ? 7 : 10,
        Math.PI - 0.62,
        1.24,
      );
      xf(arch, { s: [0.80, 1.0, 1] });
      xf(arch, { r: [lean * 0.34, 0, 0] });
      xf(arch, { p: [0, q.bodyY + B * 0.02, 0.02 + z] });
      asm.rigid('leather', arch, rig.bones.qRoot, { shade: 'hard' });
    }
    // girth strap + a stirrup leather each side so the rider's boot lands
    const girth = ring(B * 1.02, B * 0.05, 8);
    xf(girth, { r: [Math.PI / 2, 0, 0] });
    xf(girth, { s: [0.9, 1.08, 1] });
    xf(girth, { p: [0, q.bodyY, 0.03] });
    asm.rigid('leather', girth, rig.bones.qRoot);
    for (const s of [1, -1]) {
      const strap = loftTube(
        [
          new THREE.Vector3(s * B * 0.90, q.bodyY + B * 0.86, 0.02),
          new THREE.Vector3(s * B * 1.02, q.bodyY + B * 0.20, 0.02),
          new THREE.Vector3(s * B * 1.02, q.bodyY - B * 0.34, 0.02),
        ],
        [B * 0.05, B * 0.055, B * 0.05],
        6,
        { section: [0.30, 1], smooth: 1 },
      );
      asm.rigid('leather', strap, rig.bones.qRoot);
      const stirrup = ring(B * 0.13, B * 0.028, square ? 4 : 8, B * 0.05);
      xf(stirrup, { r: [0, 0, Math.PI / 2] });
      xf(stirrup, { p: [s * B * 1.02, q.bodyY - B * 0.44, 0.02] });
      asm.rigid('gold', stirrup, rig.bones.qRoot);
    }
  }

  if (opts.barding) {
    // 马甲 shoulder barding — the SAME plate module the rider's cuirass
    // uses, so horse and man are armoured out of one language. The courses
    // hang over the SHOULDERS on side arcs, following the barrel; hung off
    // the chest front instead they float clear of the body and read as
    // saddlebags strapped to the neck.
    const pl = army.plate;
    const scale = q.bodyY * 1.35; // stand-in for "figure height" at this size
    for (const s of [1, -1]) {
      for (let i = 0; i < 2; i++) {
        const rad = B * (0.80 + i * 0.05);
        const arc = Math.PI * 0.46;
        const cs = course(pl, rad, scale, arc);
        const row = lamellarRow({
          radius: rad,
          y: q.bodyY + B * (0.52 - i * 0.46),
          plateW: cs.plateW,
          plateH: pl.height * scale,
          plateT: 0.005 * scale,
          count: cs.count,
          phiStart: s * (Math.PI / 2) - arc / 2,
          phiLength: arc,
          flare: 0.06 + i * 0.12,
          taper: pl.taper,
          chamfer: pl.chamfer,
          roll: pl.roll,
          stagger: pl.stagger * pl.height * scale,
          bevel: false,
          tip: pl.tip,
        });
        xf(row, { s: [1.16, 1, 1] });
        xf(row, { p: [0, 0, L * 0.24] });
        asm.rigid(army.lacquer, row, rig.bones.qChest);
      }
    }
    // breast strap carrying them, across the front of the chest
    const breast = loftTube(
      [
        new THREE.Vector3(-B * 0.86, q.bodyY + B * 0.54, L * 0.24),
        new THREE.Vector3(-B * 0.42, q.bodyY + B * 0.18, L * 0.40),
        new THREE.Vector3(0, q.bodyY + B * 0.06, L * 0.44),
        new THREE.Vector3(B * 0.42, q.bodyY + B * 0.18, L * 0.40),
        new THREE.Vector3(B * 0.86, q.bodyY + B * 0.54, L * 0.24),
      ],
      [B * 0.05, B * 0.07, B * 0.075, B * 0.07, B * 0.05],
      6,
      { section: [1, 0.42], smooth: 1 },
    );
    asm.rigid('leather', breast, rig.bones.qChest);
    // 当卢 chanfron down the face
    const chanfron = square
      ? slab(B * 0.34, q.headLen * 0.66, B * 0.07, B * 0.05)
      : bevelExtrude((() => {
        const sh = new THREE.Shape();
        sh.moveTo(0, q.headLen * 0.33);
        sh.quadraticCurveTo(B * 0.20, q.headLen * 0.10, B * 0.15, -q.headLen * 0.33);
        sh.quadraticCurveTo(0, -q.headLen * 0.44, -B * 0.15, -q.headLen * 0.33);
        sh.quadraticCurveTo(-B * 0.20, q.headLen * 0.10, 0, q.headLen * 0.33);
        return sh;
      })(), B * 0.06, B * 0.02, 4);
    {
      const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), headDir);
      chanfron.applyQuaternion(qq);
      const at = hb.clone().addScaledVector(headDir, q.headLen * 0.36).add(new THREE.Vector3(0, B * 0.32, B * 0.14));
      chanfron.translate(at.x, at.y, at.z);
    }
    asm.rigid(army.lacquer, chanfron, rig.bones.qHead);
    // crest plume on the poll — Han a level gold comb, Chu a curling horn
    const plume = square
      ? slab(B * 0.035, B * 0.24, B * 0.16, B * 0.02)
      : loftTube(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, B * 0.26, -B * 0.10),
          new THREE.Vector3(0, B * 0.40, -B * 0.34),
        ],
        [B * 0.06, B * 0.045, B * 0.004],
        6,
        { smooth: 1 },
      );
    xf(plume, { p: [hb.x, hb.y + B * (square ? 0.48 : 0.36), hb.z - B * 0.04] });
    asm.rigid('gold', plume, rig.bones.qHead);
  }
}

interface LegOpts {
  upperR: number;
  kneeR: number;
  cannonR: number;
  hoofR: number;
  column?: boolean;
  /** loft resolution — dropped for the chariot's draft ponies */
  sides?: number;
  /** Catmull-Rom subdivision between leg stations (0 for draft ponies) */
  smooth?: number;
}

/**
 * Legs: ONE lofted surface per chain, organically bound across the three
 * leg bones so the knee/hock is a bend in a skin. The radius list carries
 * the profile that reads as an animal leg — the heavy gaskin at the top,
 * the pinch at the joint, the thin cannon bone, the flare at the fetlock —
 * and none of that survives being modelled as two truncated cones.
 */
export function addQuadLegs(
  asm: UnitAssembler,
  rig: QuadrupedRig,
  hide: Army['horse'] | 'elephantHide',
  o: LegOpts,
): void {
  const legs = ['legFL', 'legFR', 'legBL', 'legBR'] as const;
  const bones = rig.bones as unknown as Record<string, THREE.Bone>;
  for (const leg of legs) {
    const l1 = rig.pos(`${leg}1` as 'legFL1');
    const l2 = rig.pos(`${leg}2` as 'legFL2');
    const l3 = rig.pos(`${leg}3` as 'legFL3');
    const rec = {
      [`${leg}1`]: bones[`${leg}1`],
      [`${leg}2`]: bones[`${leg}2`],
      [`${leg}3`]: bones[`${leg}3`],
    } as Record<string, THREE.Bone>;
    const radii = {
      [`${leg}1`]: o.upperR * 1.4,
      [`${leg}2`]: o.kneeR * 1.6,
      [`${leg}3`]: o.cannonR * 2.0,
    };
    const spine = [
      l1.clone().add(new THREE.Vector3(0, o.upperR * 1.05, 0)),
      l1.clone().lerp(l2, 0.34),
      l1.clone().lerp(l2, 0.74),
      l2.clone(),
      l2.clone().lerp(l3, 0.42),
      l3.clone().add(new THREE.Vector3(0, o.hoofR * 0.55, 0)),
    ];
    const rad = o.column
      // an elephant leg is a column: it barely tapers and never pinches
      ? [o.upperR * 1.02, o.upperR, o.kneeR * 1.12, o.kneeR, o.cannonR * 1.05, o.hoofR * 1.02]
      : [o.upperR * 0.72, o.upperR, o.kneeR * 1.35, o.kneeR * 0.95, o.cannonR, o.cannonR * 1.25];
    const legGeo = loftTube(spine, rad, o.sides ?? (o.column ? 9 : 7), {
      section: o.column ? [1, 1] : [0.86, 1.05],
      smooth: o.smooth,
    });
    asm.organic(hide, legGeo, rec, radii);
    const hoof = o.column
      ? facetedLathe(
        [[o.hoofR * 1.06, 0], [o.hoofR * 1.14, l3.y * 0.30], [o.hoofR * 0.98, l3.y * 0.85], [0, l3.y * 0.95]],
        9,
      )
      : facetedLathe(
        [[o.hoofR * 0.92, 0], [o.hoofR, l3.y * 0.24], [o.hoofR * 0.82, l3.y * 0.8], [o.cannonR * 0.95, l3.y], [0, l3.y * 1.01]],
        7,
      );
    xf(hoof, { p: [l3.x, 0, l3.z + (o.column ? 0 : 0.004)] });
    asm.rigid(o.column ? hide : 'leather', hoof, bones[`${leg}3`], { shade: 'hard' });
  }
}

export function addElephant(asm: UnitAssembler, rig: QuadrupedRig, army: Army): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const square = army.line === 'square';
  const bones = rig.bones as unknown as Record<string, THREE.Bone>;

  // massive barrel — flat-backed, deep-bellied, shoulders higher than rump
  const barrel = barrelStack(L, [
    [-0.48, B * 0.16, B * 0.20, -B * 0.16],
    [-0.42, B * 0.70, B * 0.86, -B * 0.62],
    [-0.26, B * 0.94, B * 1.00, -B * 0.94],
    [-0.04, B * 1.00, B * 1.04, -B * 1.00],
    [0.16, B * 0.98, B * 1.08, -B * 0.96],
    [0.32, B * 0.90, B * 1.06, -B * 0.84],
    [0.42, B * 0.62, B * 0.86, -B * 0.56],
    [0.47, B * 0.14, B * 0.26, -B * 0.12],
  ], 14);
  xf(barrel, { p: [0, q.bodyY, 0] });
  asm.organic('elephantHide', barrel, bones, { qRoot: B * 0.75, qChest: B * 0.75 });

  // head — a lofted dome with the twin frontal bosses and a heavy brow,
  // then the cheek mass under it. This is the shape that says "elephant"
  // before the trunk is even visible.
  const hb = rig.pos('qHead');
  const H = q.headLen;
  const skull = loftTube(
    [
      new THREE.Vector3(hb.x, hb.y - H * 0.52, hb.z + H * 0.16),
      new THREE.Vector3(hb.x, hb.y - H * 0.22, hb.z + H * 0.13),
      new THREE.Vector3(hb.x, hb.y + H * 0.06, hb.z + H * 0.10),
      new THREE.Vector3(hb.x, hb.y + H * 0.30, hb.z + H * 0.06),
      new THREE.Vector3(hb.x, hb.y + H * 0.48, hb.z),
      new THREE.Vector3(hb.x, hb.y + H * 0.58, hb.z - H * 0.06),
    ],
    [H * 0.30, H * 0.44, H * 0.52, H * 0.50, H * 0.36, H * 0.10],
    12,
    { section: [1.06, 0.98], smooth: 1 },
  );
  asm.rigid('elephantHide', skull, rig.bones.qHead);
  // brow ridge over the eyes
  const brow = loftTube(
    [
      new THREE.Vector3(hb.x - H * 0.40, hb.y + H * 0.28, hb.z + H * 0.22),
      new THREE.Vector3(hb.x, hb.y + H * 0.34, hb.z + H * 0.38),
      new THREE.Vector3(hb.x + H * 0.40, hb.y + H * 0.28, hb.z + H * 0.22),
    ],
    [H * 0.05, H * 0.09, H * 0.05],
    6,
    { section: [1, 0.8], smooth: 1 },
  );
  asm.rigid('elephantHide', brow, rig.bones.qHead);
  // ink almond eyes under the brow
  for (const s of [1, -1]) {
    const eye = authored(
      [
        [0, 0, -H * 0.05], [0, H * 0.045, 0.01], [0, -H * 0.02, H * 0.045], [s * H * 0.028, 0.008, 0],
      ],
      [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
    );
    xf(eye, { p: [hb.x + s * H * 0.36, hb.y + H * 0.14, hb.z + H * 0.34] });
    asm.rigid('lacquerBlack', eye, rig.bones.qHead);
  }

  // trunk — lofted through the trunk bone chain, tip curling FORWARD past
  // the head outline so it reads in silhouette
  const t1 = rig.pos('trunk1');
  const t2 = rig.pos('trunk2');
  const t3 = rig.pos('trunk3');
  const tip = t3.clone().add(new THREE.Vector3(0, -H * 0.30, H * 0.50));
  const tip2 = tip.clone().add(new THREE.Vector3(0, H * 0.22, H * 0.22));
  const trunk = loftTube(
    [
      hb.clone().add(new THREE.Vector3(0, -H * 0.10, H * 0.30)),
      t1, t1.clone().lerp(t2, 0.5), t2, t2.clone().lerp(t3, 0.5), t3, tip, tip2,
    ],
    [H * 0.27, H * 0.22, H * 0.19, H * 0.16, H * 0.13, H * 0.10, H * 0.07, H * 0.030],
    8,
    { section: [0.94, 1], smooth: 1 },
  );
  asm.organic('elephantHide', trunk, bones, {
    qHead: H * 0.3,
    trunk1: H * 0.16,
    trunk2: H * 0.12,
    trunk3: H * 0.08,
  });
  // trunk band — Han a level gold ring, Chu a scrolled one
  const tband = ring(H * 0.15, H * 0.028, square ? 6 : 10);
  xf(tband, { p: [t2.x, t2.y - H * 0.05, t2.z + H * 0.02] });
  asm.rigid('gold', tband, rig.bones.trunk2);

  // ears — great fans, cupped forward so they are volumes not cards
  const earShape = new THREE.Shape();
  earShape.moveTo(0, H * 0.34);
  earShape.quadraticCurveTo(H * 0.85, H * 0.48, H * 0.98, -H * 0.05);
  earShape.quadraticCurveTo(H * 0.9, -H * 0.62, H * 0.18, -H * 0.7);
  earShape.quadraticCurveTo(-H * 0.14, -H * 0.34, 0, H * 0.34);
  for (const s of [1, -1] as const) {
    let ear = bevelExtrude(earShape, H * 0.05, H * 0.022, 4);
    // cup: the outer edge curls forward, so the ear catches a band edge
    {
      const pos = ear.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = Math.max(0, pos.getX(i));
        pos.setZ(i, pos.getZ(i) + (x / H) * (x / H) * H * 0.24);
      }
      ear.computeVertexNormals();
    }
    if (s === -1) ear = mirrorX(ear);
    xf(ear, { r: [0, s * 0.55, 0.12 * s] });
    const eb = rig.pos(s === 1 ? 'earL' : 'earR');
    xf(ear, { p: [eb.x + s * H * 0.06, eb.y, eb.z - H * 0.02] });
    asm.rigid('elephantHide', ear, rig.bones[s === 1 ? 'earL' : 'earR']);
  }

  // tusks with rings — long, curving up-out for the silhouette
  for (const s of [1, -1] as const) {
    const tb = rig.pos(s === 1 ? 'tuskL' : 'tuskR');
    const pts = [
      tb.clone(),
      tb.clone().add(new THREE.Vector3(s * H * 0.14, -H * 0.2, H * 0.3)),
      tb.clone().add(new THREE.Vector3(s * H * 0.3, -H * 0.14, H * 0.6)),
      tb.clone().add(new THREE.Vector3(s * H * 0.42, H * 0.16, H * 0.88)),
    ];
    const tusk = loftTube(pts, [H * 0.13, H * 0.11, H * 0.08, H * 0.018], 7, { smooth: 1 });
    asm.rigid('ivory', tusk, rig.bones[s === 1 ? 'tuskL' : 'tuskR']);
    const dir = pts[2].clone().sub(pts[1]).normalize();
    const rg = ring(H * 0.1, H * 0.025, square ? 6 : 9);
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    rg.applyQuaternion(qq);
    const at = pts[1].clone().lerp(pts[2], 0.45);
    rg.translate(at.x, at.y, at.z);
    asm.rigid('gold', rg, rig.bones[s === 1 ? 'tuskL' : 'tuskR']);
  }

  addQuadLegs(asm, rig, 'elephantHide', {
    upperR: B * 0.36,
    kneeR: B * 0.28,
    cannonR: B * 0.25,
    hoofR: B * 0.27,
    column: true,
  });

  // tail
  const ta = rig.pos('tail1');
  const tbn = rig.pos('tail2');
  const tail = loftTube(
    [ta, tbn, tbn.clone().add(new THREE.Vector3(0, -q.tailLen * 0.4, -q.tailLen * 0.05))],
    [B * 0.08, B * 0.05, B * 0.010],
    6,
    { smooth: 1 },
  );
  asm.organic('elephantHide', tail, bones, { tail1: B * 0.1, tail2: B * 0.1 });

  addCaparison(asm, rig, army);
  addHowdah(asm, rig, army);
}

/**
 * 象衣 — the war elephant's caparison, and the clearest place to show that
 * the two armies build armour out of different things.
 *
 * Han: a level draped blanket with SQUARE PLATE courses cut from the army
 * lamellar module laid across the flank, edged with a 回纹 key fret, and
 * squared hanging panels.
 * Chu: the same drape carrying the small pointed SCALE in staggered
 * diagonal overlap, a 卷云纹 scroll roundel on the flank, and panels whose
 * hems curl.
 */
function addCaparison(asm: UnitAssembler, rig: QuadrupedRig, army: Army): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const square = army.line === 'square';
  const pl = army.plate;
  const scale = q.bodyY * 1.15; // plate module reference length at this size

  // the drape itself
  const drape = latheZ(
    [
      [B * 1.14, -L * 0.34],
      [B * 1.18, -L * 0.32],
      [B * 1.13, 0],
      [B * 1.18, L * 0.26],
      [B * 1.14, L * 0.28],
    ],
    square ? 6 : 10,
    Math.PI - 1.5,
    3.0,
  );
  xf(drape, { s: [0.9, 1.06, 1] });
  xf(drape, { p: [0, q.bodyY + B * 0.02, 0] });
  asm.rigid(army.clothAlt, drape, rig.bones.qRoot);

  // plate courses over the flanks, in the army's own module
  for (const s of [1, -1]) {
    for (let i = 0; i < 2; i++) {
      const rad = B * (0.62 + i * 0.10);
      const arc = Math.PI * 0.52;
      const cs = course(pl, rad, scale, arc);
      const row = lamellarRow({
        radius: rad,
        y: q.bodyY + B * (0.42 - i * 0.44),
        plateW: cs.plateW,
        plateH: pl.height * scale,
        plateT: 0.005 * scale,
        count: cs.count,
        phiStart: s * (Math.PI / 2) - arc / 2,
        phiLength: arc,
        flare: 0.06 + i * 0.10,
        taper: pl.taper,
        chamfer: pl.chamfer,
        roll: pl.roll,
        stagger: pl.stagger * pl.height * scale,
        bevel: false,
        tip: pl.tip,
      });
      xf(row, { s: [1.42, 1, 1] });
      xf(row, { p: [0, 0, -L * 0.04] });
      asm.rigid(army.lacquer, row, rig.bones.qRoot);
    }
  }

  // ornament: Han a 回纹 band round the girth line, Chu a 卷云纹 roundel
  if (square) {
    const band = motifBand(army, {
      radius: B * 1.08,
      y: q.bodyY + B * 0.62,
      height: B * 0.20,
      relief: B * 0.035,
      repeats: 12,
      squashZ: 0.94,
    });
    asm.rigid('gold', band, rig.bones.qRoot);
  } else {
    for (const s of [1, -1]) {
      const roundel = motifRing(army, {
        radius: B * 0.40,
        height: B * 0.11,
        relief: B * 0.03,
        repeats: 7,
      });
      xf(roundel, { r: [0, 0, 0] });
      xf(roundel, { r: [0, s * (Math.PI / 2), 0] });
      xf(roundel, { p: [s * B * 1.02, q.bodyY + B * 0.18, -L * 0.04] });
      asm.rigid('gold', roundel, rig.bones.qRoot);
    }
  }

  // hanging side panels
  for (const s of [1, -1]) {
    const panel = square
      ? slab(L * 0.44, B * 0.66, B * 0.05, B * 0.04)
      : bevelExtrude((() => {
        const sh = new THREE.Shape();
        sh.moveTo(-L * 0.22, B * 0.33);
        sh.lineTo(L * 0.22, B * 0.33);
        sh.quadraticCurveTo(L * 0.26, -B * 0.10, L * 0.13, -B * 0.33);
        sh.quadraticCurveTo(0, -B * 0.18, -L * 0.13, -B * 0.33);
        sh.quadraticCurveTo(-L * 0.26, -B * 0.10, -L * 0.22, B * 0.33);
        sh.closePath();
        return sh;
      })(), B * 0.05, B * 0.018, 4);
    xf(panel, { r: [0, s * (Math.PI / 2), 0] });
    xf(panel, { p: [s * B * 0.98, q.bodyY - B * 0.42, -L * 0.02] });
    asm.rigid(army.cloth, panel, rig.bones.qRoot, { shade: 'hard' });
  }
}

/**
 * The howdah. Han builds a square tower — four upright posts, level rails,
 * a squared front board. Chu builds a round basket — an octagonal floor,
 * posts that lean out and curl, and a scrolled rail. Same function, same
 * height, opposite geometry, so the two elephants differ in silhouette and
 * not merely in colour.
 */
function addHowdah(asm: UnitAssembler, rig: QuadrupedRig, army: Army): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const square = army.line === 'square';
  const backY = q.bodyY + B * 1.18;
  // floor
  const floor = square
    ? slab(B * 1.18, B * 0.12, L * 0.52, B * 0.05)
    : facetedLathe(
      [[0, 0], [B * 0.62, 0], [B * 0.66, B * 0.05], [B * 0.60, B * 0.12], [0, B * 0.12]],
      8,
    );
  if (square) xf(floor, { p: [0, backY + B * 0.02, -L * 0.03] });
  else {
    xf(floor, { s: [1, 1, 1.5] });
    xf(floor, { p: [0, backY - B * 0.04, -L * 0.03] });
  }
  asm.rigid('timber', floor, rig.bones.qRoot);
  // posts
  const corners: [number, number][] = square
    ? [[1, 1], [1, -1], [-1, 1], [-1, -1]]
    : [[0.92, 0.72], [0.72, -0.95], [-0.92, 0.72], [-0.72, -0.95]];
  for (const [cx, cz] of corners) {
    const post = square
      ? facetedLathe(
        [[B * 0.055, 0], [B * 0.05, B * 0.52], [B * 0.08, B * 0.57], [0, B * 0.64]],
        4,
        Math.PI / 4,
      )
      : loftTube(
        // a lean and a small curl at the cap, not a hook: four black claws
        // round a platform read as a cage, not a Chu termination
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(cx * B * 0.04, B * 0.30, cz * B * 0.03),
          new THREE.Vector3(cx * B * 0.10, B * 0.56, cz * B * 0.07),
          new THREE.Vector3(cx * B * 0.15, B * 0.66, cz * B * 0.11),
        ],
        [B * 0.060, B * 0.052, B * 0.048, B * 0.016],
        6,
        { smooth: 1 },
      );
    xf(post, { p: [cx * B * 0.48, backY + B * 0.05, -L * 0.03 + cz * L * 0.20] });
    asm.rigid(army.lacquer, post, rig.bones.qRoot);
  }
  // rails
  for (const s of [1, -1]) {
    if (square) {
      const rail = slab(B * 0.06, B * 0.05, L * 0.42, B * 0.02);
      xf(rail, { p: [s * B * 0.48, backY + B * 0.42, -L * 0.03] });
      asm.rigid(army.lacquer, rail, rig.bones.qRoot);
    } else {
      const rail = loftTube(
        [
          new THREE.Vector3(s * B * 0.55, backY + B * 0.42, -L * 0.03 + L * 0.20),
          new THREE.Vector3(s * B * 0.62, backY + B * 0.47, -L * 0.03),
          new THREE.Vector3(s * B * 0.55, backY + B * 0.42, -L * 0.03 - L * 0.20),
        ],
        [B * 0.045, B * 0.05, B * 0.045],
        6,
        { smooth: 1 },
      );
      asm.rigid(army.lacquer, rail, rig.bones.qRoot);
    }
  }
  // rear board — the piece that makes the howdah read as a car, not a fence
  const board = square
    ? slab(B * 1.02, B * 0.34, B * 0.06, B * 0.03)
    : bevelExtrude((() => {
      const sh = new THREE.Shape();
      sh.moveTo(-B * 0.52, -B * 0.17);
      sh.lineTo(B * 0.52, -B * 0.17);
      sh.quadraticCurveTo(B * 0.40, B * 0.24, 0, B * 0.20);
      sh.quadraticCurveTo(-B * 0.40, B * 0.24, -B * 0.52, -B * 0.17);
      sh.closePath();
      return sh;
    })(), B * 0.06, B * 0.02, 4);
  xf(board, { p: [0, backY + B * 0.30, -L * 0.03 - L * 0.22] });
  asm.rigid(army.lacquer, board, rig.bones.qRoot);
}
