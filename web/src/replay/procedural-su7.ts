import {
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Material,
  type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { TIndicator } from './types';

export interface ILightState {
  headlight: number;
  brake: number;
  indicator: TIndicator;
}

export interface ICarRig {
  root: Group;
  /** Yaw correction between the model's +z nose and the map's bearing convention. */
  headingOffset: number;
  setMotion(spin: number, steer: number): void;
  setLights(state: ILightState): void;
  dispose(): void;
}

export function disposeTree(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => materials.add(item));
    else if (material) materials.add(material);
  });
  materials.forEach((material) => material.dispose());
}

function makeWheel(): { pivot: Group; spin: Group } {
  const pivot = new Group();
  const spin = new Group();
  const tire = new Mesh(
    new CylinderGeometry(0.36, 0.36, 0.24, 24),
    new MeshStandardMaterial({ color: 0x141414, roughness: 0.72, metalness: 0.15 }),
  );
  const rim = new Mesh(
    new CylinderGeometry(0.21, 0.21, 0.26, 16),
    new MeshStandardMaterial({ color: 0xd5dee4, roughness: 0.28, metalness: 0.82 }),
  );
  tire.rotation.z = Math.PI / 2;
  rim.rotation.z = Math.PI / 2;
  spin.add(tire, rim);
  pivot.add(spin);
  return { pivot, spin };
}

/** Stylized fastback using SU7 proportions. Original mesh, not a copied car model. */
export function createProceduralSu7(): ICarRig {
  const root = new Group();
  root.name = 'su7';
  const paint = new MeshPhysicalMaterial({
    color: 0xf2f4f6,
    emissive: 0x10161a,
    emissiveIntensity: 0.12,
    metalness: 0.55,
    roughness: 0.32,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
  });
  const glass = new MeshStandardMaterial({
    color: 0x07161c,
    metalness: 0.08,
    roughness: 0.06,
    transparent: true,
    opacity: 0.82,
  });
  const trim = new MeshStandardMaterial({ color: 0x101418, roughness: 0.55, metalness: 0.4 });
  const headMat = new MeshBasicMaterial({ color: 0x1b2428 });
  const brakeMat = new MeshBasicMaterial({ color: 0x3a1216 });
  const amberMat = new MeshBasicMaterial({ color: 0x3a2a12 });
  const coneMat = new MeshBasicMaterial({
    color: 0xd8fbff,
    transparent: true,
    opacity: 0.02,
    depthWrite: false,
    side: DoubleSide,
  });

  const body = new Mesh(new RoundedBoxGeometry(1.9, 0.58, 4.55, 3, 0.14), paint);
  body.position.set(0, 0.72, 0.05);
  const cabin = new Mesh(new RoundedBoxGeometry(1.66, 0.46, 2.05, 2, 0.12), glass);
  cabin.position.set(0, 1.16, -0.28);
  const hood = new Mesh(new RoundedBoxGeometry(1.76, 0.14, 1.28, 2, 0.05), paint);
  hood.position.set(0, 0.98, 1.28);
  hood.rotation.x = -0.16;
  const deck = new Mesh(new RoundedBoxGeometry(1.64, 0.1, 0.95, 2, 0.04), paint);
  deck.position.set(0, 1.02, -1.38);
  deck.rotation.x = 0.28;
  const skirt = new Mesh(new BoxGeometry(1.92, 0.12, 4.2), trim);
  skirt.position.set(0, 0.46, 0);

  const lamp = new BoxGeometry(0.32, 0.07, 0.04);
  const headLeft = new Mesh(lamp, headMat);
  const headRight = new Mesh(lamp, headMat);
  headLeft.position.set(-0.62, 0.74, 2.3);
  headRight.position.set(0.62, 0.74, 2.3);
  const dayBar = new Mesh(new BoxGeometry(1.15, 0.025, 0.03), headMat);
  dayBar.position.set(0, 0.84, 2.3);

  const tail = new Mesh(new BoxGeometry(1.5, 0.045, 0.03), brakeMat);
  tail.position.set(0, 0.8, -2.24);
  const brakeLeft = new Mesh(new BoxGeometry(0.22, 0.08, 0.03), brakeMat);
  const brakeRight = new Mesh(new BoxGeometry(0.22, 0.08, 0.03), brakeMat);
  brakeLeft.position.set(-0.72, 0.7, -2.24);
  brakeRight.position.set(0.72, 0.7, -2.24);

  const indicatorGeo = new BoxGeometry(0.12, 0.05, 0.03);
  const frontLeft = new Mesh(indicatorGeo, amberMat);
  const frontRight = new Mesh(indicatorGeo, amberMat);
  const rearLeft = new Mesh(indicatorGeo, amberMat);
  const rearRight = new Mesh(indicatorGeo, amberMat);
  frontLeft.position.set(-0.9, 0.7, 2.28);
  frontRight.position.set(0.9, 0.7, 2.28);
  rearLeft.position.set(-0.9, 0.7, -2.24);
  rearRight.position.set(0.9, 0.7, -2.24);

  const coneGeo = new ConeGeometry(0.32, 2.6, 14, 1, true);
  const coneLeft = new Mesh(coneGeo, coneMat);
  const coneRight = new Mesh(coneGeo, coneMat);
  coneLeft.rotation.x = Math.PI / 2;
  coneRight.rotation.x = Math.PI / 2;
  coneLeft.position.set(-0.55, 0.72, 3.45);
  coneRight.position.set(0.55, 0.72, 3.45);

  const mirrorGeo = new BoxGeometry(0.14, 0.1, 0.18);
  const mirrorLeft = new Mesh(mirrorGeo, trim);
  const mirrorRight = new Mesh(mirrorGeo, trim);
  mirrorLeft.position.set(-1.02, 1.05, 0.42);
  mirrorRight.position.set(1.02, 1.05, 0.42);

  const shadow = new Mesh(
    new CircleGeometry(1.7, 28),
    new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;

  const wheels = [makeWheel(), makeWheel(), makeWheel(), makeWheel()];
  wheels[0].pivot.position.set(-0.82, 0.36, 1.5);
  wheels[1].pivot.position.set(0.82, 0.36, 1.5);
  wheels[2].pivot.position.set(-0.82, 0.36, -1.5);
  wheels[3].pivot.position.set(0.82, 0.36, -1.5);

  root.add(
    shadow,
    skirt,
    body,
    hood,
    deck,
    cabin,
    headLeft,
    headRight,
    dayBar,
    tail,
    brakeLeft,
    brakeRight,
    frontLeft,
    frontRight,
    rearLeft,
    rearRight,
    coneLeft,
    coneRight,
    mirrorLeft,
    mirrorRight,
    ...wheels.map((wheel) => wheel.pivot),
  );
  root.traverse((object) => {
    object.frustumCulled = false;
  });

  return {
    root,
    // The MapLibre layer flips Mercator y, so a +z nose needs a 180° yaw correction.
    headingOffset: Math.PI,
    setMotion(spin, steer) {
      for (const wheel of wheels) wheel.spin.rotation.x = spin;
      wheels[0].pivot.rotation.y = steer;
      wheels[1].pivot.rotation.y = steer;
      root.rotation.z = -steer * 0.22;
    },
    setLights(state) {
      const glow = state.headlight;
      headMat.color.set(glow > 0.25 ? 0xf4fdff : 0x1b2428);
      coneMat.opacity = 0.02 + glow * 0.2;
      brakeMat.color.set(state.brake > 0.4 ? 0xff3048 : 0x4a181c);
      const blink = state.indicator !== 0 && Math.sin(performance.now() / 140) > 0;
      amberMat.color.set(blink ? 0xffb15a : 0x3a2a12);
      const showLeft = state.indicator <= 0;
      const showRight = state.indicator >= 0;
      frontLeft.visible = showLeft;
      rearLeft.visible = showLeft;
      frontRight.visible = showRight;
      rearRight.visible = showRight;
    },
    dispose() {
      disposeTree(root);
    },
  };
}
