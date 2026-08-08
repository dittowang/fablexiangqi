/**
 * capturedGround — the two off-board display grounds where the fallen are
 * laid out. One low stone dais per flank, standing on the floor BESIDE the
 * table (beyond ±X of the tabletop, well below the table apron): fallen Han
 * figures accumulate on the RIGHT dais as seen from the default camera
 * (+X), Chu's fallen on the LEFT (−X).
 *
 * Geometry language: hard-edged faceted extrudes (chamfered-corner slabs,
 * no bevel rounding), gongbi 'stone' family, silhouette-tagged 'ground'.
 * The daises top out around y −0.79 — beneath the table apron and far
 * below the backdrop ridgeline bases, so they read as quiet peripheral
 * furniture, never as part of the mountains or the playfield.
 *
 * This module also owns the slot layout math (rows of 8, 0.5 spacing) so
 * the platform footprint and the body grid can never drift apart.
 */
import * as THREE from 'three';
import { makeGongbiMaterial } from '../render/GongbiMaterial';

/** floor plane the table feet stand on (backdrop ground wash at −1.115) */
const FLOOR_Y = -1.11;
/** resting surface for the fallen — top of the upper slab */
export const GROUND_TOP_Y = -0.79;
/** first (innermost) body row distance from board center, world X */
// pulled toward the table (was 6.05): at the default camera the right
// dais's outer rows projected under the HUD move-record scroll
export const GROUND_ROW0_X = 5.55;
/** rows grow OUTWARD, away from the table */
export const GROUND_ROW_DX = 0.5;
export const GROUND_COL_DZ = 0.5;
export const GROUND_PER_ROW = 8;

/**
 * Slot → world position on the dais of the given flank (sx = +1 right/Han,
 * −1 left/Chu). Han's ground fills from the Red end (+Z) toward Black;
 * Chu's mirrors, so both piles grow toward the middle of the frame.
 */
export function groundSlot(sx: 1 | -1, slot: number): { x: number; z: number } {
  const row = Math.floor(slot / GROUND_PER_ROW);
  const col = slot % GROUND_PER_ROW;
  const x = sx * (GROUND_ROW0_X + row * GROUND_ROW_DX);
  const z0 = ((GROUND_PER_ROW - 1) / 2) * GROUND_COL_DZ; // 1.75
  const z = sx > 0 ? z0 - col * GROUND_COL_DZ : -z0 + col * GROUND_COL_DZ;
  return { x, z };
}

/** chamfered-corner rectangle (faceted, no curves) centered on origin */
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

/** flat-extruded slab lying in XZ, bottom at y0 */
function slab(
  hw: number,
  hd: number,
  h: number,
  chamfer: number,
  y0: number,
  mat: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(chamferShape(hw, hd, chamfer), {
    depth: h,
    bevelEnabled: false,
  });
  // shape XY → world XZ, extrusion +Z → +Y: geometry occupies y ∈ [0, h]
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y0;
  mesh.userData.silhouette = 'ground';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Build both daises. Caller adds the group to the scene once; the group
 * never moves or animates.
 */
export function buildCapturedGrounds(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'captured-grounds';
  const stone = makeGongbiMaterial('stone');
  const zHalf = ((GROUND_PER_ROW - 1) / 2) * GROUND_COL_DZ + 0.8; // body overhang margin
  const rowsHalf = GROUND_ROW_DX; // covers rows 0..1 (16 fallen = a full side)
  const cx = GROUND_ROW0_X + rowsHalf / 2; // dais centered between the two rows

  for (const sx of [-1, 1] as const) {
    const dais = new THREE.Group();
    dais.name = sx > 0 ? 'captured-ground-han' : 'captured-ground-chu';
    // lower plinth — broad footing on the floor
    dais.add(slab(1.15, zHalf + 0.2, 0.15, 0.2, FLOOR_Y, stone));
    // upper slab — the resting bed, top at GROUND_TOP_Y
    dais.add(slab(1.0, zHalf, GROUND_TOP_Y - (FLOOR_Y + 0.15), 0.14, FLOOR_Y + 0.15, stone));
    dais.position.x = sx * cx;
    group.add(dais);
  }
  return group;
}
