/**
 * Mounts — horse and elephant bodies built from faceted lathe/extrude
 * segments on the quadruped rig. Organic binding on barrel/neck/trunk/tail;
 * rigid leg segments, head furniture, tack.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { QuadrupedRig } from '../rig';
import {
  authored,
  bevelExtrude,
  facetedLathe,
  mirrorX,
  ring,
  slab,
  sweepTube,
  tube,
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

export interface HorseOpts {
  barding?: boolean;
  saddle?: boolean;
  mane?: 'pale' | 'dark';
}

export function addHorse(asm: UnitAssembler, rig: QuadrupedRig, army: Army, opts: HorseOpts = {}): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const bones = rig.bones as unknown as Record<string, THREE.Bone>;
  const maneFam = (opts.mane ?? (army.id === 'han' ? 'dark' : 'dark')) === 'dark' ? 'horseDark' : 'horsePale';

  // barrel — faceted lathe along Z, elliptic section
  const barrel = latheZ(
    [
      [0, -L * 0.5],
      [B * 0.62, -L * 0.47],
      [B * 0.92, -L * 0.32],
      [B * 0.97, -L * 0.1],
      [B * 1.0, L * 0.12],
      [B * 1.04, L * 0.3],
      [B * 0.8, L * 0.44],
      [0, L * 0.5],
    ],
    9,
  );
  xf(barrel, { s: [0.88, 1.06, 1] });
  xf(barrel, { p: [0, q.bodyY, 0.01] });
  asm.organic(army.horse, barrel, bones, { qRoot: B * 0.7, qChest: B * 0.7 });

  // neck — tapered tube, organic for head turns (slim so the rider reads)
  const nb = rig.pos('qNeck');
  const hb = rig.pos('qHead');
  const neckDir = hb.clone().sub(nb).normalize();
  const neck = tube(
    nb.clone().addScaledVector(neckDir, -B * 0.45),
    hb.clone().addScaledVector(neckDir, B * 0.15),
    B * 0.52,
    B * 0.3,
    7,
    1,
  );
  xf(neck, { s: [0.72, 1, 1] });
  asm.organic(army.horse, neck, bones, { qChest: B * 0.75, qNeck: B * 0.4, qHead: B * 0.3 });

  // crest mane — serrated beveled strip along the neck top
  {
    const mlen = q.neckLen * 1.45;
    const s = new THREE.Shape();
    s.moveTo(-mlen * 0.1, 0);
    const teeth = 5;
    for (let i = 0; i <= teeth; i++) {
      const x = (i / teeth) * mlen;
      s.lineTo(x - mlen * 0.04, B * 0.3);
      s.lineTo(x + mlen * 0.02, B * 0.13);
    }
    s.lineTo(mlen * 1.02, 0);
    s.closePath();
    const mane = bevelExtrude(s, B * 0.12, B * 0.035, 3);
    const pitch = Math.atan2(neckDir.y, neckDir.z);
    xf(mane, { r: [0, -Math.PI / 2, 0] });
    xf(mane, { r: [-pitch, 0, 0] });
    const start = nb.clone().addScaledVector(neckDir, -B * 0.25);
    xf(mane, { p: [start.x, start.y + B * 0.3, start.z] });
    asm.rigid(maneFam, mane, rig.bones.qNeck);
  }
  // forelock tuft
  {
    const tuft = sweepTube(
      [hb.clone().add(new THREE.Vector3(0, B * 0.4, 0)), hb.clone().add(new THREE.Vector3(0, B * 0.55, B * 0.3)), hb.clone().add(new THREE.Vector3(0, B * 0.4, B * 0.5))],
      [B * 0.12, B * 0.08, B * 0.01],
      5,
    );
    asm.rigid(maneFam, tuft, rig.bones.qHead);
  }

  // head — skull tapering to muzzle, forward-down
  const headDir = new THREE.Vector3(0, -0.3, 0.95).normalize();
  const muzzle = hb.clone().addScaledVector(headDir, q.headLen);
  const head = tube(hb.clone().addScaledVector(headDir, -q.headLen * 0.1), muzzle, B * 0.36, B * 0.2, 6, 1.05);
  xf(head, { s: [0.8, 1, 1] });
  asm.rigid(army.horse, head, rig.bones.qHead);
  // muzzle cap + nostril flare
  const cap = facetedLathe([[B * 0.21, 0], [B * 0.19, B * 0.12], [0, B * 0.18]], 6);
  {
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), headDir);
    cap.applyQuaternion(qq);
    cap.translate(muzzle.x, muzzle.y, muzzle.z);
  }
  asm.rigid(army.horse, cap, rig.bones.qHead);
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
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.22).add(new THREE.Vector3(s * B * 0.19, B * 0.12, 0));
    xf(eye, { p: [at.x, at.y, at.z] });
    asm.rigid('lacquerBlack', eye, rig.bones.qHead);
  }

  // bridle — muzzle band + cheek straps + browband
  const bridleR = B * 0.24;
  const nose = ring(bridleR, B * 0.035, 6);
  {
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), headDir);
    nose.applyQuaternion(qq);
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.72);
    nose.translate(at.x, at.y, at.z);
  }
  asm.rigid('leather', nose, rig.bones.qHead);
  const brow = ring(B * 0.33, B * 0.03, 6);
  {
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), headDir);
    brow.applyQuaternion(qq);
    const at = hb.clone().addScaledVector(headDir, q.headLen * 0.16);
    brow.translate(at.x, at.y, at.z);
  }
  asm.rigid('leather', brow, rig.bones.qHead);

  addQuadLegs(asm, rig, army.horse, {
    upperR: B * 0.34,
    kneeR: B * 0.19,
    cannonR: B * 0.15,
    hoofR: B * 0.2,
  });

  // haunch panels — rounded-triangle plates against the rear barrel sides
  for (const s of [1, -1]) {
    const sh = new THREE.Shape();
    sh.moveTo(0, B * 0.55);
    sh.quadraticCurveTo(B * 0.7, B * 0.5, B * 0.62, -B * 0.15);
    sh.quadraticCurveTo(B * 0.5, -B * 0.62, -B * 0.1, -B * 0.5);
    sh.quadraticCurveTo(-B * 0.55, -B * 0.2, -B * 0.4, B * 0.3);
    sh.closePath();
    const panel = bevelExtrude(sh, B * 0.1, B * 0.05, 3);
    xf(panel, { r: [0, s * (Math.PI / 2), 0] });
    xf(panel, { p: [s * B * 0.78, q.bodyY + B * 0.05, -L * 0.3] });
    asm.rigid(army.horse, panel, rig.bones.qRoot);
  }

  // tail — swept, tapered
  const t1 = rig.pos('tail1');
  const t2 = rig.pos('tail2');
  const tail = sweepTube(
    [t1, t1.clone().lerp(t2, 0.5).add(new THREE.Vector3(0, 0.02, -0.01)), t2, t2.clone().add(new THREE.Vector3(0, -q.tailLen * 0.45, -q.tailLen * 0.1))],
    [B * 0.16, B * 0.2, B * 0.15, B * 0.02],
    6,
  );
  asm.organic(maneFam, tail, bones, { tail1: B * 0.2, tail2: B * 0.2 });

  if (opts.saddle !== false) {
    // saddle blanket — arc band hugging the back (kept clear of the seat)
    const blanket = latheZ(
      [
        [B * 1.06, -L * 0.17],
        [B * 1.09, -L * 0.15],
        [B * 1.06, 0],
        [B * 1.09, L * 0.13],
        [B * 1.06, L * 0.15],
      ],
      army.square ? 6 : 8,
      Math.PI - 1.65,
      3.3,
    );
    xf(blanket, { s: [0.92, 1.05, 1] });
    xf(blanket, { p: [0, q.bodyY + B * 0.02, 0.02] });
    asm.rigid(army.clothAlt, blanket, rig.bones.qRoot);
    // saddle seat above the blanket, pommel + cantle lips proud
    const seat = latheZ(
      [
        [B * 1.42, -L * 0.105],
        [B * 1.22, -L * 0.08],
        [B * 1.19, 0],
        [B * 1.22, L * 0.07],
        [B * 1.44, L * 0.1],
      ],
      6,
      Math.PI - 0.85,
      1.7,
    );
    xf(seat, { s: [0.9, 1.04, 1] });
    xf(seat, { p: [0, q.bodyY + B * 0.02, 0.02] });
    asm.rigid('leather', seat, rig.bones.qRoot);
    // girth strap
    const girth = ring(B * 1.02, B * 0.05, 8);
    xf(girth, { r: [Math.PI / 2, 0, 0] });
    xf(girth, { s: [0.9, 1.08, 1] });
    xf(girth, { p: [0, q.bodyY, 0.03] });
    asm.rigid('leather', girth, rig.bones.qRoot);
  }

  if (opts.barding) {
    // chest cap plate + chanfron (Han partial barding) — front half arc
    const chest = latheZ(
      [
        [B * 1.06, 0],
        [B * 1.0, B * 0.35],
        [B * 0.64, B * 0.62],
        [0, B * 0.72],
      ],
      8,
      Math.PI / 2,
      Math.PI,
    );
    xf(chest, { s: [0.88, 1, 1] });
    xf(chest, { p: [0, q.bodyY - B * 0.05, L * 0.34] });
    asm.rigid(army.lacquer, chest, rig.bones.qChest);
    const chanfron = slab(B * 0.34, q.headLen * 0.62, B * 0.08, B * 0.06);
    {
      const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), headDir);
      chanfron.applyQuaternion(qq);
      const at = hb.clone().addScaledVector(headDir, q.headLen * 0.36).add(new THREE.Vector3(0, B * 0.34, B * 0.16));
      chanfron.translate(at.x, at.y, at.z);
    }
    asm.rigid(army.lacquer, chanfron, rig.bones.qHead);
  }
}

interface LegOpts {
  upperR: number;
  kneeR: number;
  cannonR: number;
  hoofR: number;
  column?: boolean;
}

/** Shared leg construction: upper, cannon, hoof per leg chain. */
export function addQuadLegs(
  asm: UnitAssembler,
  rig: QuadrupedRig,
  hide: Army['horse'] | 'elephantHide',
  o: LegOpts,
): void {
  const legs = ['legFL', 'legFR', 'legBL', 'legBR'] as const;
  for (const leg of legs) {
    const l1 = rig.pos(`${leg}1` as 'legFL1');
    const l2 = rig.pos(`${leg}2` as 'legFL2');
    const l3 = rig.pos(`${leg}3` as 'legFL3');
    const b1 = rig.bones[`${leg}1` as 'legFL1'];
    const b2 = rig.bones[`${leg}2` as 'legFL2'];
    const b3 = rig.bones[`${leg}3` as 'legFL3'];
    const upper = tube(l1.clone().add(new THREE.Vector3(0, o.upperR * 0.9, 0)), l2.clone().add(new THREE.Vector3(0, -o.kneeR * 0.2, 0)), o.upperR, o.kneeR, 6);
    asm.rigid(hide, upper, b1);
    const cannon = tube(l2, l3.clone().add(new THREE.Vector3(0, -0.005, 0)), o.kneeR * 0.92, o.cannonR, 6);
    asm.rigid(hide, cannon, b2);
    const hoof = o.column
      ? facetedLathe(
          [[o.hoofR * 1.05, 0], [o.hoofR * 1.1, l3.y * 0.35], [o.hoofR * 0.92, l3.y * 0.95], [0, l3.y]],
          7,
        )
      : facetedLathe(
          [[o.hoofR * 0.9, 0], [o.hoofR, l3.y * 0.2], [o.hoofR * 0.8, l3.y * 0.75], [o.cannonR * 0.9, l3.y], [0, l3.y * 1.01]],
          6,
        );
    xf(hoof, { p: [l3.x, 0, l3.z + (o.column ? 0 : 0.004)] });
    asm.rigid(o.column ? hide : 'leather', hoof, b3);
  }
}

export function addElephant(asm: UnitAssembler, rig: QuadrupedRig, army: Army): void {
  const q = rig.q;
  const B = q.bodyR;
  const L = q.bodyLen;
  const bones = rig.bones as unknown as Record<string, THREE.Bone>;

  // massive barrel
  const barrel = latheZ(
    [
      [0, -L * 0.5],
      [B * 0.7, -L * 0.46],
      [B * 0.96, -L * 0.28],
      [B * 1.02, -L * 0.04],
      [B * 1.0, L * 0.2],
      [B * 0.88, L * 0.38],
      [0, L * 0.46],
    ],
    10,
  );
  xf(barrel, { s: [0.9, 1.04, 1] });
  xf(barrel, { p: [0, q.bodyY, 0] });
  asm.organic('elephantHide', barrel, bones, { qRoot: B * 0.7, qChest: B * 0.7 });

  // head — broad dome with brow ridge
  const hb = rig.pos('qHead');
  const H = q.headLen;
  const dome = facetedLathe(
    [
      [H * 0.34, -H * 0.4],
      [H * 0.5, -H * 0.1],
      [H * 0.52, H * 0.18],
      [H * 0.34, H * 0.42],
      [0, H * 0.52],
    ],
    8,
    Math.PI / 8,
  );
  xf(dome, { s: [1.05, 1, 1.02] });
  xf(dome, { p: [hb.x, hb.y + H * 0.05, hb.z + H * 0.1] });
  asm.rigid('elephantHide', dome, rig.bones.qHead);
  // brow ridge
  const brow = slab(H * 0.8, H * 0.14, H * 0.16, H * 0.05);
  xf(brow, { r: [-0.5, 0, 0] });
  xf(brow, { p: [hb.x, hb.y + H * 0.32, hb.z + H * 0.42] });
  asm.rigid('elephantHide', brow, rig.bones.qHead);
  // ink almond eyes under the brow
  for (const s of [1, -1]) {
    const eye = authored(
      [
        [0, 0, -H * 0.05], [0, H * 0.045, 0.01], [0, -H * 0.02, H * 0.045], [s * H * 0.028, 0.008, 0],
      ],
      [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
    );
    xf(eye, { p: [hb.x + s * H * 0.36, hb.y + H * 0.16, hb.z + H * 0.38] });
    asm.rigid('lacquerBlack', eye, rig.bones.qHead);
  }

  // trunk — swept through trunk bone chain, tip curling FORWARD past the
  // head outline so it reads in silhouette
  const t1 = rig.pos('trunk1');
  const t2 = rig.pos('trunk2');
  const t3 = rig.pos('trunk3');
  const tip = t3.clone().add(new THREE.Vector3(0, -H * 0.3, H * 0.5));
  const tip2 = tip.clone().add(new THREE.Vector3(0, H * 0.22, H * 0.22));
  const trunk = sweepTube(
    [hb.clone().add(new THREE.Vector3(0, 0, H * 0.3)), t1, t1.clone().lerp(t2, 0.5), t2, t2.clone().lerp(t3, 0.5), t3, tip, tip2],
    [H * 0.26, H * 0.22, H * 0.19, H * 0.16, H * 0.13, H * 0.1, H * 0.07, H * 0.035],
    7,
  );
  asm.organic('elephantHide', trunk, bones, {
    qHead: H * 0.3,
    trunk1: H * 0.16,
    trunk2: H * 0.12,
    trunk3: H * 0.08,
  });
  // trunk gold band
  const tband = ring(H * 0.15, H * 0.03, 7);
  xf(tband, { p: [t2.x, t2.y - H * 0.05, t2.z + H * 0.02] });
  asm.rigid('gold', tband, rig.bones.trunk2);

  // ears — great beveled fans, spread wide so they break the front outline
  const earShape = new THREE.Shape();
  earShape.moveTo(0, H * 0.34);
  earShape.quadraticCurveTo(H * 0.85, H * 0.48, H * 0.98, -H * 0.05);
  earShape.quadraticCurveTo(H * 0.9, -H * 0.62, H * 0.18, -H * 0.7);
  earShape.quadraticCurveTo(-H * 0.14, -H * 0.34, 0, H * 0.34);
  for (const s of [1, -1] as const) {
    let ear = bevelExtrude(earShape, H * 0.06, H * 0.03, 4);
    if (s === -1) ear = mirrorX(ear);
    xf(ear, { r: [0, s * 0.55, 0.12 * s] });
    const eb = rig.pos(s === 1 ? 'earL' : 'earR');
    xf(ear, { p: [eb.x + s * H * 0.06, eb.y, eb.z - H * 0.02] });
    asm.rigid('elephantHide', ear, rig.bones[s === 1 ? 'earL' : 'earR']);
  }

  // tusks with gold rings — long, curving up-out for the silhouette
  for (const s of [1, -1] as const) {
    const tb = rig.pos(s === 1 ? 'tuskL' : 'tuskR');
    const pts = [
      tb.clone(),
      tb.clone().add(new THREE.Vector3(s * H * 0.14, -H * 0.2, H * 0.3)),
      tb.clone().add(new THREE.Vector3(s * H * 0.3, -H * 0.14, H * 0.6)),
      tb.clone().add(new THREE.Vector3(s * H * 0.42, H * 0.16, H * 0.88)),
    ];
    const tusk = sweepTube(pts, [H * 0.13, H * 0.11, H * 0.08, H * 0.022], 6);
    asm.rigid('ivory', tusk, rig.bones[s === 1 ? 'tuskL' : 'tuskR']);
    const dir = pts[2].clone().sub(pts[1]).normalize();
    const rg = ring(H * 0.1, H * 0.025, 6);
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    rg.applyQuaternion(qq);
    const at = pts[1].clone().lerp(pts[2], 0.45);
    rg.translate(at.x, at.y, at.z);
    asm.rigid('gold', rg, rig.bones[s === 1 ? 'tuskL' : 'tuskR']);
  }

  addQuadLegs(asm, rig, 'elephantHide', {
    upperR: B * 0.34,
    kneeR: B * 0.26,
    cannonR: B * 0.24,
    hoofR: B * 0.26,
    column: true,
  });

  // tail
  const ta = rig.pos('tail1');
  const tbn = rig.pos('tail2');
  const tail = sweepTube(
    [ta, tbn, tbn.clone().add(new THREE.Vector3(0, -q.tailLen * 0.4, -q.tailLen * 0.05))],
    [B * 0.08, B * 0.05, B * 0.012],
    5,
  );
  asm.organic('elephantHide', tail, bones, { tail1: B * 0.1, tail2: B * 0.1 });

  // caparison — draped blanket band + hanging side/rear panels + gold trim
  const cap2 = latheZ(
    [
      [B * 1.14, -L * 0.34],
      [B * 1.17, -L * 0.32],
      [B * 1.12, 0],
      [B * 1.17, L * 0.26],
      [B * 1.14, L * 0.28],
    ],
    army.square ? 6 : 9,
    Math.PI - 1.5,
    3.0,
  );
  xf(cap2, { s: [0.9, 1.06, 1] });
  xf(cap2, { p: [0, q.bodyY + B * 0.02, 0] });
  asm.rigid(army.clothAlt, cap2, rig.bones.qRoot);
  for (const s of [1, -1]) {
    const panel = slab(L * 0.42, B * 0.72, B * 0.06, army.square ? B * 0.04 : B * 0.18);
    xf(panel, { r: [0, s * (Math.PI / 2), 0] });
    xf(panel, { p: [s * B * 0.94, q.bodyY - B * 0.28, 0] });
    asm.rigid(army.cloth, panel, rig.bones.qRoot);
  }

  // back platform: base + corner posts + rails (above the caparison drape)
  const backY = q.bodyY + B * 1.2;
  const plat = slab(B * 1.15, B * 0.14, L * 0.5, B * 0.05);
  xf(plat, { p: [0, backY + B * 0.02, -L * 0.03] });
  asm.rigid('timber', plat, rig.bones.qRoot);
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const post = facetedLathe(
        [[B * 0.05, 0], [B * 0.045, B * 0.5], [B * 0.075, B * 0.55], [0, B * 0.62]],
        army.square ? 4 : 6,
        army.square ? Math.PI / 4 : 0,
      );
      xf(post, { p: [sx * B * 0.48, backY + B * 0.05, -L * 0.03 + sz * L * 0.2] });
      asm.rigid(army.lacquer, post, rig.bones.qRoot);
    }
  }
  for (const s of [1, -1]) {
    const rail = slab(B * 0.06, B * 0.05, L * 0.42, B * 0.02);
    xf(rail, { p: [s * B * 0.48, backY + B * 0.42, -L * 0.03] });
    asm.rigid(army.lacquer, rail, rig.bones.qRoot);
  }
}
