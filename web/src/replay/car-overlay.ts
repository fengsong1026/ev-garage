import {
  AmbientLight,
  Box3,
  BoxGeometry,
  Camera,
  CircleGeometry,
  ConeGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createProceduralSu7, disposeTree, type ICarRig, type ILightState } from './procedural-su7';
import type { TIndicator } from './types';

export interface ICarPose {
  bearing: number;
  wheelSpin: number;
  steer: number;
  headlight: number;
  brake: number;
  indicator: TIndicator;
}

/** Screen-space ground basis under the car, in CSS pixels per metre. */
export interface ICarScreenFrame {
  x: number;
  y: number;
  eastX: number;
  eastY: number;
  northX: number;
  northY: number;
  upX: number;
  upY: number;
  width: number;
  height: number;
}

export interface ICarOverlay {
  setPose(pose: ICarPose): void;
  setModel(url: string | null): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  render(frame: ICarScreenFrame): void;
  destroy(): void;
}

const DISPLAY_SCALE = 6.5;
const DEG = Math.PI / 180;

function fitToSu7(model: Group): void {
  model.position.set(0, 0, 0);
  model.rotation.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model);
  const size = box.getSize(new Vector3());
  if (size.x > size.z) model.rotation.y = -Math.PI / 2;
  model.updateMatrixWorld(true);
  const fitted = new Box3().setFromObject(model);
  const fittedSize = fitted.getSize(new Vector3());
  const length = Math.max(fittedSize.z, 0.001);
  model.scale.multiplyScalar(4.997 / length);
  model.updateMatrixWorld(true);
  const placed = new Box3().setFromObject(model);
  const center = placed.getCenter(new Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= placed.min.y;
}

function createImportedRig(model: Group): ICarRig {
  fitToSu7(model);
  const root = new Group();
  root.name = 'imported-car';
  const coneMat = new MeshBasicMaterial({
    color: 0xd8fbff,
    transparent: true,
    opacity: 0.02,
    depthWrite: false,
    side: DoubleSide,
  });
  const brakeMat = new MeshBasicMaterial({ color: 0x4a181c });
  const coneGeo = new ConeGeometry(0.34, 2.4, 12, 1, true);
  const coneLeft = new Mesh(coneGeo, coneMat);
  const coneRight = new Mesh(coneGeo, coneMat);
  coneLeft.rotation.x = Math.PI / 2;
  coneRight.rotation.x = Math.PI / 2;
  coneLeft.position.set(-0.55, 0.7, 3.4);
  coneRight.position.set(0.55, 0.7, 3.4);
  const tail = new Mesh(new BoxGeometry(1.4, 0.05, 0.04), brakeMat);
  tail.position.set(0, 0.7, -2.2);
  const shadow = new Mesh(
    new CircleGeometry(1.7, 24),
    new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow, model, coneLeft, coneRight, tail);
  root.traverse((object) => {
    object.frustumCulled = false;
  });
  return {
    root,
    headingOffset: 0,
    setMotion(_spin, steer) {
      root.rotation.z = -steer * 0.15;
    },
    setLights(state: ILightState) {
      coneMat.opacity = 0.02 + state.headlight * 0.2;
      brakeMat.color.set(state.brake > 0.4 ? 0xff3048 : 0x4a181c);
    },
    dispose() {
      disposeTree(root);
    },
  };
}

export function createCarOverlay(canvas: HTMLCanvasElement): ICarOverlay {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: false });
  renderer.autoClear = true;
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  const camera = new Camera();
  camera.matrixAutoUpdate = false;
  camera.matrixWorld.identity();
  camera.matrixWorldInverse.identity();

  const ambient = new AmbientLight(0xffffff, 0.7);
  const sun = new DirectionalLight(0xffffff, 1.15);
  sun.position.set(40, 90, 24);
  const fill = new DirectionalLight(0x9fd4ff, 0.35);
  fill.position.set(-28, 18, -16);
  scene.add(ambient, sun, fill);

  let rig = createProceduralSu7();
  scene.add(rig.root);
  let pose: ICarPose | undefined;
  let modelToken = 0;
  let width = 1;
  let height = 1;
  let dpr = 1;
  let loggedRender = false;
  const loader = new GLTFLoader();
  const projection = new Matrix4();

  function applyProjection(frame: ICarScreenFrame): void {
    const sx = DISPLAY_SCALE;
    const ex = frame.eastX * sx;
    const ey = frame.eastY * sx;
    const nx = frame.northX * sx;
    const ny = frame.northY * sx;
    const ux = frame.upX * sx;
    const uy = frame.upY * sx;
    const left = (frame.x / frame.width) * 2 - 1;
    const bottom = 1 - (frame.y / frame.height) * 2;
    projection.set(
      (ex * 2) / frame.width,
      (ux * 2) / frame.width,
      (nx * 2) / frame.width,
      left,
      (-ey * 2) / frame.height,
      (-uy * 2) / frame.height,
      (-ny * 2) / frame.height,
      bottom,
      0,
      0.1,
      0,
      0,
      0,
      0,
      0,
      1,
    );
    camera.projectionMatrix.copy(projection);
    camera.projectionMatrixInverse.copy(projection).invert();
  }

  const overlay: ICarOverlay = {
    setPose(next) {
      pose = next;
    },
    resize(nextWidth, nextHeight, nextDpr) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      dpr = Math.max(1, Math.min(nextDpr, 2));
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
    },
    render(frame) {
      if (!pose) return;
      if (frame.width !== width || frame.height !== height) overlay.resize(frame.width, frame.height, dpr);
      rig.root.rotation.y = pose.bearing * DEG;
      rig.setMotion(pose.wheelSpin, pose.steer);
      rig.setLights({
        headlight: pose.headlight,
        brake: pose.brake,
        indicator: pose.indicator,
      });
      sun.intensity = 1.2 - pose.headlight * 0.75;
      ambient.intensity = 0.75 - pose.headlight * 0.35;
      applyProjection(frame);
      try {
        renderer.render(scene, camera);
      } catch (error) {
        if (!loggedRender) {
          loggedRender = true;
          console.error('[car] 绘制失败', error instanceof Error ? error.message : 'unknown');
        }
      }
    },
    async setModel(url) {
      const token = ++modelToken;
      let next: ICarRig;
      if (!url) {
        next = createProceduralSu7();
      } else {
        try {
          const gltf = await loader.loadAsync(url);
          if (token !== modelToken) return;
          next = createImportedRig(gltf.scene);
        } catch {
          console.error('[car] 模型加载失败', url);
          return;
        }
      }
      if (token !== modelToken) {
        next.dispose();
        return;
      }
      scene.remove(rig.root);
      rig.dispose();
      rig = next;
      scene.add(rig.root);
    },
    destroy() {
      modelToken += 1;
      rig.dispose();
      renderer.dispose();
    },
  };
  return overlay;
}
