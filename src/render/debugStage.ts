/**
 * Render-pipeline tuning stage (?render=1).
 *
 * Mounts a rank of test subjects INSIDE the existing placeholder world:
 *  - one lathe vase per material family in a row along the river,
 *  - a stack of beveled extruded plates (lamellar stand-in),
 *  - a faceted sphere-ish lathe,
 *  - a skinned test dummy — segmented cylinder on a 4-bone chain, slowly
 *    flexing via fxHooks.updaters + core/clock — proving the full pipeline
 *    (shadow prepass, normal prepass, hulls) on skinned geometry,
 * then wires the full pipeline: CascadeSun (2-cascade shadows),
 * inverted-hull outlines on every unit, GongbiPipeline (MSAA color,
 * normal+depth prepass, Sobel interior lines), AdaptiveDpr.
 *
 * W1 FRAME OWNERSHIP (debug-only): main.ts still renders the plain scene
 * each frame. This stage registers an fxHooks updater which queues a
 * microtask; microtasks run after main's synchronous render inside the
 * same task, so the pipeline re-renders to the SAME canvas immediately
 * after main and the last render wins the frame. Double render is
 * accepted in debug only — integration moves GongbiPipeline into main's
 * frame() and deletes this shim.
 *
 * main.ts does not yet route ?render=1 (requested via contractRequests);
 * until it does, armStandalone() captures {renderer, scene, camera} from
 * the next WebGLRenderer.render call (one-shot, self-restoring) and then
 * mounts. Scenarios import this module and call armStandalone().
 *
 * Debug API (window.__fx.debug.render):
 *   setDebugMode('full'|'sobel'|'hull'), pipeline, sun, adaptive,
 *   feedFrames(ms, n) — synthetic frame costs for adaptive-DPR testing.
 */
import * as THREE from 'three';
import { clock } from '../core/clock';
import { fxHooks, type MountContext } from '../core/hooks';
import type {} from '../core/testApi'; // window.__fx global augmentation
import { RAMPS, type MaterialFamily } from '../core/palette';
import { makeGongbiMaterial } from './GongbiMaterial';
import { CascadeSun } from './shadows';
import { attachOutlines } from './outlines';
import { GongbiPipeline, type GongbiDebugMode } from './composer';
import { AdaptiveDpr } from './adaptiveDpr';

let mounted = false;
let armed = false;

interface Dummy {
  group: THREE.Group;
  bones: THREE.Bone[];
}

function buildVaseRow(): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'render-vases';
  const families = Object.keys(RAMPS) as MaterialFamily[];
  const n = families.length;
  const spacing = 0.6;
  families.forEach((family, i) => {
    const pts: THREE.Vector2[] = [];
    const H = 0.46;
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      // belly + neck profile
      const r =
        0.055 +
        0.13 * Math.sin(Math.PI * Math.min(1, t * 1.25)) * (1 - 0.55 * Math.max(0, t - 0.7) * 3.3);
      pts.push(new THREE.Vector2(Math.max(0.02, r), t * H));
    }
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), makeGongbiMaterial(family));
    mesh.position.set((i - (n - 1) / 2) * spacing, 0, 0.55);
    mesh.userData.silhouette = 'unit';
    grp.add(mesh);
  });
  return grp;
}

function buildPlateStack(): THREE.Group {
  const grp = new THREE.Group();
  grp.name = 'render-plates';
  const shape = new THREE.Shape();
  const w = 0.62;
  const d = 0.4;
  const r = 0.09;
  shape.moveTo(-w / 2 + r, -d / 2);
  shape.lineTo(w / 2 - r, -d / 2);
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  shape.lineTo(w / 2, d / 2 - r);
  shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  shape.lineTo(-w / 2 + r, d / 2);
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  shape.lineTo(-w / 2, -d / 2 + r);
  shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const plate = new THREE.Mesh(geo, makeGongbiMaterial('lacquerRed'));
    plate.position.y = 0.02 + i * 0.115;
    plate.rotation.y = i * 0.28 - 0.5;
    plate.userData.silhouette = 'unit';
    grp.add(plate);
  }
  grp.position.set(-2.3, 0, -0.6);
  return grp;
}

function buildFacetedLathe(): THREE.Mesh {
  const pts: THREE.Vector2[] = [];
  const R = 0.34;
  for (let s = 0; s <= 7; s++) {
    const a = (s / 7) * Math.PI;
    pts.push(new THREE.Vector2(Math.max(0.01, Math.sin(a) * R), (1 - Math.cos(a)) * R));
  }
  const geo = new THREE.LatheGeometry(pts, 9);
  // faceted: flat-shaded normals so band breaks + sobel creases show
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const posAttr = flat.getAttribute('position') as THREE.BufferAttribute;
  const nrm = new Float32Array(posAttr.count * 3);
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  const pc = new THREE.Vector3();
  const fn = new THREE.Vector3();
  for (let i = 0; i < posAttr.count; i += 3) {
    pa.fromBufferAttribute(posAttr, i);
    pb.fromBufferAttribute(posAttr, i + 1);
    pc.fromBufferAttribute(posAttr, i + 2);
    fn.subVectors(pb, pa).cross(pc.clone().sub(pa)).normalize();
    for (let k = 0; k < 3; k++) {
      nrm[(i + k) * 3] = fn.x;
      nrm[(i + k) * 3 + 1] = fn.y;
      nrm[(i + k) * 3 + 2] = fn.z;
    }
  }
  flat.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  const mesh = new THREE.Mesh(flat, makeGongbiMaterial('ivory'));
  mesh.position.set(2.6, 0, -0.6);
  mesh.userData.silhouette = 'unit';
  return mesh;
}

function buildDummy(): Dummy {
  const H = 1.15;
  const BONES = 4;
  const segH = H / (BONES - 1);
  const geo = new THREE.CylinderGeometry(0.12, 0.18, H, 12, 18);
  geo.translate(0, H / 2, 0);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const f = THREE.MathUtils.clamp(y / segH, 0, BONES - 1.001);
    const i0 = Math.floor(f);
    const w1 = f - i0;
    skinIndices.push(i0, Math.min(BONES - 1, i0 + 1), 0, 0);
    skinWeights.push(1 - w1, w1, 0, 0);
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const bones: THREE.Bone[] = [];
  for (let i = 0; i < BONES; i++) {
    const b = new THREE.Bone();
    b.position.y = i === 0 ? 0 : segH;
    if (i > 0) bones[i - 1].add(b);
    bones.push(b);
  }
  const mesh = new THREE.SkinnedMesh(geo, makeGongbiMaterial('clothBlue'));
  mesh.userData.silhouette = 'unit';
  const skeleton = new THREE.Skeleton(bones);
  mesh.add(bones[0]);
  mesh.bind(skeleton);

  // weapon-tagged prop (haft) — verifies the gold structural outline rule
  const haft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, 1.3, 8),
    makeGongbiMaterial('timber'),
  );
  haft.userData.weapon = true;
  haft.userData.silhouette = 'unit';
  haft.position.set(0.24, 0.62, 0);
  haft.rotation.z = 0.14;

  const group = new THREE.Group();
  group.name = 'render-dummy';
  group.add(mesh, haft);
  group.position.set(0.9, 0, -0.55);
  return { group, bones };
}

export function mount(ctx: MountContext): void {
  if (mounted) return;
  mounted = true;

  const { scene, worldRoot, camera, renderer } = ctx;

  const subjects = new THREE.Group();
  subjects.name = 'render-stage';
  const vases = buildVaseRow();
  const plates = buildPlateStack();
  const faceted = buildFacetedLathe();
  const dummy = buildDummy();
  subjects.add(vases, plates, faceted, dummy.group);
  worldRoot.add(subjects);

  // line + shadow + composer wiring
  attachOutlines(subjects);
  attachOutlines(worldRoot); // placeholder pieces get hulls too
  const sun = new CascadeSun(renderer);
  scene.add(sun.group);
  sun.attach(scene);

  const pipeline = new GongbiPipeline(renderer, scene, camera);
  const sizeV = new THREE.Vector2();
  renderer.getSize(sizeV);
  // NOTE: in this debug stage the governor is fed rAF frame-to-frame deltas
  // (clock.dt), which sit at ~16.7ms on a healthy 60Hz vsync. The config
  // budget (RENDER.adaptiveBudgetMs, 15.5) is a frame-COST budget and would
  // mis-step on deltas, so delta feeding uses 20ms: healthy 60Hz stays put,
  // a single missed vsync (33ms deltas) steps down. Integration should feed
  // measured render cost from main's loop and drop this override.
  const adaptive = new AdaptiveDpr((dpr) => {
    const s = renderer.getSize(new THREE.Vector2());
    pipeline.setSize(s.x, s.y, dpr);
  }, { startIndex: 0, budgetMs: 20, upFraction: 0.9, warmupFrames: 60 });

  // per-frame: flex the dummy, follow the camera with the near cascade,
  // then hand the frame to the pipeline AFTER main's render (microtask).
  const fwd = new THREE.Vector3();
  const target = new THREE.Vector3();
  let renderQueued = false;
  fxHooks.updaters.add((dt) => {
    const t = clock.t;
    for (let i = 1; i < dummy.bones.length; i++) {
      dummy.bones[i].rotation.x = Math.sin(t * 0.9 + i * 0.7) * 0.2;
      dummy.bones[i].rotation.z = Math.sin(t * 0.53 + i) * 0.13;
    }
    camera.getWorldDirection(fwd);
    if (fwd.y < -0.05) {
      const k = -camera.position.y / fwd.y;
      target.copy(camera.position).addScaledVector(fwd, k);
    } else {
      target.set(0, 0, 0);
    }
    sun.update(target);
    if (!clock.deterministic) adaptive.noteFrame(dt * 1000);
    if (!renderQueued) {
      renderQueued = true;
      queueMicrotask(() => {
        renderQueued = false;
        pipeline.render(dt);
      });
    }
  });

  // debug surface for scenarios — merged onto whatever render/tier.ts already
  // installed (tier / profile / stats), never replacing it
  const dbg = (window.__fx?.debug ?? {}) as Record<string, unknown>;
  dbg.render = {
    ...((dbg.render ?? {}) as Record<string, unknown>),
    pipeline,
    sun,
    adaptive,
    setDebugMode: (m: GongbiDebugMode) => pipeline.setDebugMode(m),
    setSunDir: (x: number, y: number, z: number) => sun.setDirection(new THREE.Vector3(x, y, z)),
    uniforms: pipeline.uniforms,
    feedFrames: (ms: number, n: number) => {
      for (let i = 0; i < n; i++) {
        clock.tickFixed(ms / 1000);
        adaptive.noteFrame(ms);
      }
      return adaptive.history.slice();
    },
  };
  if (window.__fx) window.__fx.debug = dbg;
}

/**
 * W1 shim: main.ts has no ?render route yet. WebGLRenderer.render is a
 * constructor-closure method (not patchable), but the renderer calls
 * `scene.onBeforeRender(renderer, scene, camera, target)` — a prototype
 * method — at the start of every render. Intercept it ONCE, harvest
 * {renderer, scene, camera}, restore the prototype, and mount on the next
 * microtask (after the in-flight render finishes). Debug-capture only.
 */
export function armStandalone(): void {
  if (armed || mounted) return;
  armed = true;
  const proto = THREE.Object3D.prototype;
  const orig = proto.onBeforeRender;
  proto.onBeforeRender = function (
    this: THREE.Object3D,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    ...rest: unknown[]
  ): void {
    if (!mounted && (this as THREE.Scene).isScene && (camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
      proto.onBeforeRender = orig;
      queueMicrotask(() =>
        mount({
          scene,
          worldRoot: scene,
          camera: camera as THREE.PerspectiveCamera,
          renderer,
          setCameraPreset: () => {},
        }),
      );
    }
    (orig as (...a: unknown[]) => void).call(this, renderer, scene, camera, ...rest);
  };
}

if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('render')) {
  armStandalone();
}
