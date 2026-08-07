/**
 * Humanoid body parts — faceted head, neck, torso underlayer, limbs,
 * hands, boots. Terracotta-figure construction: hard-edged assembled
 * segments, organic binding only where a surface must span joints.
 */
import * as THREE from 'three';
import type { Army } from '../army';
import type { UnitAssembler } from '../assembler';
import type { HumanoidRig } from '../rig';
import { authored, facetedLathe, mirrorX, tube, xf } from './common';

/** Faceted head + nose wedge + neck. Face facet forward (+Z). */
export function addHead(asm: UnitAssembler, rig: HumanoidRig): void {
  const { m, bones } = rig;
  const hl = m.headLen;
  const headPos = rig.pos('head');
  // chin drops BELOW the head bone so the head sits into the collar
  const prof: [number, number][] = [
    [0, -0.12 * hl],
    [0.26 * hl, -0.1 * hl],
    [0.36 * hl, 0.14 * hl],
    [0.395 * hl, 0.45 * hl],
    [0.37 * hl, 0.72 * hl],
    [0.25 * hl, 0.92 * hl],
    [0, hl],
  ];
  // 8 segments rotated a half step so a flat facet faces forward = the face
  const head = facetedLathe(prof, 8, Math.PI / 8);
  xf(head, { s: [0.94, 1, 0.95] });
  xf(head, { p: [headPos.x, headPos.y, headPos.z + 0.02 * hl] });
  asm.rigid('skin', head, bones.head);

  // nose — small authored wedge on the face facet
  const nw = 0.09 * hl, nd = 0.09 * hl;
  const face = 0.35 * hl * 0.92;
  const nose = authored(
    [
      [-nw / 2, 0.3 * hl, face - 0.01],
      [nw / 2, 0.3 * hl, face - 0.01],
      [0, 0.44 * hl, face - 0.01],
      [0, 0.32 * hl, face + nd],
    ],
    [
      [0, 1, 3], [1, 2, 3], [2, 0, 3],
    ],
  );
  xf(nose, { p: [headPos.x, headPos.y, headPos.z + 0.02 * hl] });
  asm.rigid('skin', nose, bones.head);

  // ink facial features — brow + eye strokes and a mouth dash, authored as
  // thin dark wedges slightly proud of the face facet (gongbi line work as
  // geometry, so it survives band quantization at portrait range)
  const inkStrokePair = (verts: [number, number, number][]): void => {
    const g = authored(verts, [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]]);
    const l = g.clone();
    xf(l, { p: [headPos.x, headPos.y, headPos.z + 0.02 * hl] });
    asm.rigid('lacquerBlack', l, bones.head);
    const r = mirrorX(g);
    xf(r, { p: [headPos.x, headPos.y, headPos.z + 0.02 * hl] });
    asm.rigid('lacquerBlack', r, bones.head);
    g.dispose();
  };
  // eyes — almond strokes flanking the nose bridge, slight outer-corner lift
  // (bases sit just PROUD of the face facet ~0.346·hl so the whole stroke
  // shows, not only a poking tip)
  inkStrokePair([
    [0.042 * hl, 0.448 * hl, 0.35 * hl],
    [0.15 * hl, 0.462 * hl, 0.348 * hl],
    [0.096 * hl, 0.482 * hl, 0.35 * hl],
    [0.095 * hl, 0.456 * hl, 0.372 * hl],
  ]);
  // brows — rising ink strokes (tuck under helmet brims, read on bare heads)
  inkStrokePair([
    [0.038 * hl, 0.525 * hl, 0.346 * hl],
    [0.152 * hl, 0.558 * hl, 0.344 * hl],
    [0.082 * hl, 0.558 * hl, 0.346 * hl],
    [0.09 * hl, 0.54 * hl, 0.368 * hl],
  ]);
  // mouth — one firm dash below the nose
  const mouth = authored(
    [
      [-0.055 * hl, 0.158 * hl, 0.322 * hl],
      [0.055 * hl, 0.158 * hl, 0.322 * hl],
      [0, 0.128 * hl, 0.322 * hl],
      [0, 0.148 * hl, 0.344 * hl],
    ],
    [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
  );
  xf(mouth, { p: [headPos.x, headPos.y, headPos.z + 0.02 * hl] });
  asm.rigid('lacquerBlack', mouth, bones.head);

  // neck column — thick, overlapping both chin and torso apex
  const neck = tube(
    rig.pos('neck').add(new THREE.Vector3(0, -0.035 * rig.p.height, 0)),
    headPos.clone().add(new THREE.Vector3(0, 0.1 * hl, 0.01 * hl)),
    0.25 * hl,
    0.21 * hl,
    7,
    1,
  );
  asm.rigid('skin', neck, bones.neck);
}

/**
 * Torso underlayer (tunic) — faceted lathe, elliptic section, organic
 * bound across pelvis/spine1/spine2 so torso bends read.
 */
export function addTorso(asm: UnitAssembler, rig: HumanoidRig, army: Army, opts: { broad?: number } = {}): void {
  const { p, m, bones } = rig;
  const broad = opts.broad ?? 1;
  const sw = p.shoulderWidth;
  const r = (k: number): number => sw * 0.5 * k * broad;
  const y0 = m.hipY - 0.06 * p.height;
  const prof: [number, number][] = [
    [r(0.72), y0],
    [r(0.84), m.hipY],
    [r(0.76), m.waistY],
    [r(0.92), m.chestY],
    [r(0.98), m.shoulderY - 0.01 * p.height],
    [r(0.9), m.shoulderY + 0.012 * p.height],
    [r(0.45), m.neckY + 0.022 * p.height],
    [0, m.neckY + 0.028 * p.height],
  ];
  const torso = facetedLathe(prof, 8, Math.PI / 8);
  xf(torso, { s: [1, 1, 0.78] });
  xf(torso, { p: [rig.origin.x, rig.origin.y, rig.origin.z] });
  asm.organic(army.cloth, torso, bones as unknown as Record<string, THREE.Bone>, {
    pelvis: r(0.5),
    spine1: r(0.5),
    spine2: r(0.55),
  });
}

/** Arm segments: cloth upper sleeve, forearm (bracer family), mitt hand. */
export function addArms(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { sleeveR?: number; bracer?: boolean; wideSleeve?: boolean } = {},
): void {
  const { p, bones } = rig;
  const rr = (opts.sleeveR ?? 0.052) * p.height;
  for (const s of ['L', 'R'] as const) {
    const sh = rig.pos(`upperArm${s}`);
    const el = rig.pos(`forearm${s}`);
    const wr = rig.pos(`hand${s}`);
    const upper = tube(sh, el.clone().addScaledVector(el.clone().sub(sh).normalize(), rr * 0.3), rr, rr * 0.82, 7);
    asm.rigid(army.cloth, upper, bones[`upperArm${s}`]);
    if (opts.wideSleeve) {
      // hanging wide sleeve — flares open at the wrist (advisors)
      const dir = wr.clone().sub(el).normalize();
      const sleeve = tube(el, wr.clone().addScaledVector(dir, 0.02 * p.height), rr * 0.85, rr * 1.5, 8, 1);
      asm.rigid(army.cloth, sleeve, bones[`forearm${s}`]);
    } else {
      const fore = tube(el, wr, rr * 0.8, rr * 0.62, 7);
      asm.rigid(opts.bracer === false ? 'skin' : 'leather', fore, bones[`forearm${s}`]);
    }
    // mitt hand — faceted wedge
    const hand = tube(wr, wr.clone().add(new THREE.Vector3(0, -rig.m.handLen, 0.012 * p.height)), rr * 0.5, rr * 0.34, 5, 1);
    asm.rigid('skin', hand, bones[`hand${s}`]);
  }
}

/** Legs: trouser thigh, greave shin, boot foot. */
export function addLegs(
  asm: UnitAssembler,
  rig: HumanoidRig,
  army: Army,
  opts: { thighR?: number; skipThighs?: boolean } = {},
): void {
  const { p, bones } = rig;
  const tr = (opts.thighR ?? 0.062) * p.height;
  for (const s of ['L', 'R'] as const) {
    const hip = rig.pos(`thigh${s}`);
    const knee = rig.pos(`shin${s}`);
    const ankle = rig.pos(`foot${s}`);
    if (!opts.skipThighs) {
      const thigh = tube(hip, knee.clone().add(new THREE.Vector3(0, -tr * 0.2, 0)), tr, tr * 0.72, 7);
      asm.rigid(army.cloth, thigh, bones[`thigh${s}`]);
    }
    const shin = tube(knee, ankle.clone().add(new THREE.Vector3(0, -0.02 * p.height, 0)), tr * 0.72, tr * 0.55, 7);
    asm.rigid('leather', shin, bones[`shin${s}`]);
    addBoot(asm, rig, s);
  }
}

export function addBoot(asm: UnitAssembler, rig: HumanoidRig, s: 'L' | 'R'): void {
  const { p, bones } = rig;
  const ankle = rig.pos(`foot${s}`);
  const w = 0.055 * p.height;
  const len = 0.13 * p.height;
  const h = rig.m.ankleY + 0.02 * p.height;
  // authored boot wedge: heel block tapering to upturned toe
  const x0 = -w / 2, x1 = w / 2;
  const zb = -len * 0.32, zt = len * 0.68;
  const boot = authored(
    [
      [x0, 0, zb], [x1, 0, zb], [x1, 0, zt * 0.82], [x0, 0, zt * 0.82], // sole 0-3
      [x0, h, zb + 0.01], [x1, h, zb + 0.01], // heel top 4,5
      [x1 * 0.8, h * 0.75, zt * 0.55], [x0 * 0.8, h * 0.75, zt * 0.55], // instep 6,7
      [0, h * 0.7, zt], // upturned toe tip 8
    ],
    [
      [3, 2, 1], [3, 1, 0], // sole (down)
      [0, 1, 5], [0, 5, 4], // heel back
      [4, 5, 6], [4, 6, 7], // instep top
      [7, 6, 8], // toe top
      [2, 8, 6], [2, 6, 5], [2, 5, 1], // right side
      [3, 7, 8], [3, 8, 2], [0, 4, 7], [0, 7, 3], // left side + toe
    ],
  );
  xf(boot, { p: [ankle.x, rig.origin.y, ankle.z + 0.01 * p.height] });
  asm.rigid('leather', boot, bones[`foot${s}`]);
}

/** Small faceted ear wedges (used when no helmet covers the head sides). */
export function addEars(asm: UnitAssembler, rig: HumanoidRig): void {
  const hl = rig.m.headLen;
  const headPos = rig.pos('head');
  const ear = authored(
    [
      [0, 0, -0.05 * hl], [0, 0.16 * hl, -0.02 * hl], [0, 0.03 * hl, 0.06 * hl], [0.06 * hl, 0.06 * hl, 0],
    ],
    [[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]],
  );
  const l = ear.clone();
  xf(l, { p: [headPos.x + 0.3 * hl, headPos.y + 0.38 * hl, headPos.z] });
  asm.rigid('skin', l, rig.bones.head);
  const r = mirrorX(ear);
  xf(r, { p: [headPos.x - 0.3 * hl, headPos.y + 0.38 * hl, headPos.z] });
  asm.rigid('skin', r, rig.bones.head);
  ear.dispose();
}
