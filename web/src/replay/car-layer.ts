import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from 'maplibre-gl';
import {
  AmbientLight,
  Box3,
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
  Camera,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createProceduralSu7, disposeTree, type ICarRig, type ILightState } from './procedural-su7';
import type { TIndicator } from './types';

export interface ICarPose {
  lng: number;
  lat: number;
  bearing: number;
  wheelSpin: number;
  steer: number;
  headlight: number;
  brake: number;
  indicator: TIndicator;
  /** Extra screen-size compensation when the camera zooms out at high playback speeds. */
  scale?: number;
}

export interface ICarLayer extends CustomLayerInterface {
  setPose(pose: ICarPose): void;
  setModel(url: string | null): Promise<void>;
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

export function createCarLayer(): ICarLayer {
  const scene = new Scene();
  const camera = new Camera();
  camera.matrixAutoUpdate = false;
  const ambient = new AmbientLight(0xffffff, 0.7);
  const sun = new DirectionalLight(0xffffff, 1.15);
  sun.position.set(40, 90, 24);
  const fill = new DirectionalLight(0x9fd4ff, 0.35);
  fill.position.set(-28, 18, -16);
  scene.add(ambient, sun, fill);

  let rig = createProceduralSu7();
  scene.add(rig.root);
  let pose: ICarPose | undefined;
  let renderer: WebGLRenderer | undefined;
  let map: MapLibreMap | undefined;
  let modelToken = 0;
  let loggedRender = false;
  const loader = new GLTFLoader();
  const rotationX = new Matrix4().makeRotationAxis(new Vector3(1, 0, 0), Math.PI / 2);
  const projectionMatrix = new Matrix4();
  const modelMatrix = new Matrix4();
  const scaleVector = new Vector3();

  const layer: ICarLayer = {
    id: 'car-model',
    type: 'custom',
    renderingMode: '3d',
    onAdd(nextMap, gl) {
      map = nextMap;
      if (renderer && renderer.getContext() !== gl) {
        renderer.dispose();
        renderer = undefined;
      }
      if (renderer) return;
      renderer = new WebGLRenderer({ canvas: nextMap.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      renderer.outputColorSpace = 'srgb';
    },
    render(_gl, args: CustomRenderMethodInput) {
      if (!renderer || !pose) return;
      const mercator = MercatorCoordinate.fromLngLat([pose.lng, pose.lat], 0.45);
      const scale = mercator.meterInMercatorCoordinateUnits();
      rig.root.rotation.y = -pose.bearing * DEG + rig.headingOffset;
      rig.setMotion(pose.wheelSpin, pose.steer);
      rig.setLights({
        headlight: pose.headlight,
        brake: pose.brake,
        indicator: pose.indicator,
      });
      sun.intensity = 1.2 - pose.headlight * 0.75;
      ambient.intensity = 0.75 - pose.headlight * 0.35;
      const displayScale = DISPLAY_SCALE * (pose.scale ?? 1);
      projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix);
      scaleVector.set(scale * displayScale, -scale * displayScale, scale * displayScale);
      modelMatrix
        .makeTranslation(mercator.x, mercator.y, mercator.z)
        .scale(scaleVector)
        .multiply(rotationX);
      camera.projectionMatrix.copy(projectionMatrix).multiply(modelMatrix);
      renderer.setViewport(0, 0, _gl.drawingBufferWidth, _gl.drawingBufferHeight);
      renderer.resetState();
      try {
        renderer.render(scene, camera);
      } catch (error) {
        if (!loggedRender) {
          loggedRender = true;
          console.error('[car] 绘制失败', error instanceof Error ? error.message : 'unknown');
        }
      }
    },
    setPose(next) {
      pose = next;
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
      map?.triggerRepaint();
    },
    destroy() {
      modelToken += 1;
      rig.dispose();
      renderer?.dispose();
      renderer = undefined;
    },
  };
  return layer;
}
