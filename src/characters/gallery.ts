/**
 * Character gallery debug stage (?gallery=1) — mounts unit designs for
 * capture-based iteration.
 *   ?gallery=1               → all 14 units, two facing ranks 1.35 apart
 *   &unit=<kind>             → single unit centered (portrait framing)
 *   &row=han|chu             → one army lineup facing the camera
 * Also registers __fx.debug.chars = { show, gallery, row } so scenario
 * scripts can switch views inside one capture session.
 */
import * as THREE from 'three';
import type { MountContext } from '../core/hooks';
import '../core/testApi'; // global Window.__fx declaration
import type { UnitKind } from '../core/types';
import { computeSmoothNormals, facetedLathe } from './parts/common';
import { familyMat } from './assembler';
import { ALL_KINDS, buildUnit } from './units';

const RANK_ORDER: string[] = ['soldier', 'advisor', 'horse', 'elephant', 'chariot', 'cannon', 'general'];
const SPACING = 1.35;

export function mount(ctx: MountContext): void {
  // the placeholder board/pieces would drown the review — hide them
  ctx.worldRoot.visible = false;

  const stage = new THREE.Group();
  stage.name = 'char-gallery';
  ctx.scene.add(stage);

  // neutral ground disc (12-facet stone lathe, reads as paper in silhouette)
  const groundGeo = facetedLathe(
    [
      [0, -0.02],
      [7.4, -0.02],
      [7.6, 0],
      [0, 0],
    ],
    12,
  );
  computeSmoothNormals(groundGeo);
  const ground = new THREE.Mesh(groundGeo, familyMat('stone'));
  ground.userData.silhouette = 'ground';
  ground.name = 'gallery-ground';
  ctx.scene.add(ground);

  const units = new THREE.Group();
  stage.add(units);

  function clear(): void {
    for (const child of [...units.children]) {
      child.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      units.remove(child);
    }
  }

  function place(kind: UnitKind, x: number, z: number, ry: number): void {
    const u = buildUnit(kind);
    u.root.position.set(x, 0, z);
    u.root.rotation.y = ry;
    units.add(u.root);
  }

  function showGallery(): void {
    clear();
    RANK_ORDER.forEach((t, i) => {
      const x = (i - (RANK_ORDER.length - 1) / 2) * SPACING;
      // Han nearer the default camera (+Z), facing Chu; ranks 1.35 apart.
      // Columns staggered half a step so both ranks read in silhouette.
      place(`han-${t}` as UnitKind, x - SPACING * 0.25, SPACING / 2, Math.PI);
      place(`chu-${t}` as UnitKind, x + SPACING * 0.25, -SPACING / 2, 0);
    });
  }

  function showUnit(kind: UnitKind): void {
    clear();
    place(kind, 0, 0, 0);
  }

  function showRow(army: 'han' | 'chu'): void {
    clear();
    RANK_ORDER.forEach((t, i) => {
      const x = (i - (RANK_ORDER.length - 1) / 2) * SPACING;
      place(`${army}-${t}` as UnitKind, x, 0, 0);
    });
  }

  const params = new URLSearchParams(location.search);
  const unitParam = params.get('unit');
  const rowParam = params.get('row');
  if (unitParam && (ALL_KINDS as string[]).includes(unitParam)) {
    showUnit(unitParam as UnitKind);
  } else if (rowParam === 'han' || rowParam === 'chu') {
    showRow(rowParam);
  } else {
    showGallery();
  }

  // debug hooks for scenario captures
  if (window.__fx) {
    window.__fx.debug.chars = {
      show: (kind: string) => showUnit(kind as UnitKind),
      gallery: showGallery,
      row: (army: 'han' | 'chu') => showRow(army),
      kinds: ALL_KINDS,
      /** verification hook: the gallery's stage root (units + ground live here) */
      _sceneRoot: stage,
    };
  }
}
