import { clamp, destination, distanceMeters } from './geo';
import { loadAmap, readAmapConfig } from './amap-loader';
import type { IAmapCircleMarker, IAmapMap, IAmapNamespace, IAmapPolyline } from './amap-types';
import { createCarOverlay, type ICarOverlay, type ICarPose } from './car-overlay';
import type { ISunPosition } from './sun';
import type { ITrailSnapshot } from './timeline';
import type { ILngLatBounds, TDayPhase, TFollowMode, TPlaybackPhase } from './types';

const CHASE_ZOOM = 17.85;
const CHASE_PITCH = 58;
const CHASE_LOOKAHEAD_M = 26;
const CHASE_BEARING_OFFSET = 24;
const TRAIL_INTERVAL_MS = 150;
const DEG = Math.PI / 180;

export interface IMapFrame {
  lng: number;
  lat: number;
  bearing: number;
  speedKmh: number;
  dayPhase: TDayPhase;
  sun: ISunPosition;
  follow: TFollowMode;
  phase: TPlaybackPhase;
  trail: ITrailSnapshot | null;
  pose: ICarPose;
  dtSec: number;
}

export interface IMapScene {
  ready: Promise<void>;
  amap: IAmapNamespace | null;
  setFollow(mode: TFollowMode): void;
  setModel(url: string | null): Promise<void>;
  playIntro(target: { lng: number; lat: number; bearing: number }, bounds: ILngLatBounds | undefined): Promise<void>;
  skipIntro(): void;
  sync(frame: IMapFrame): void;
  destroy(): void;
}

interface ICamera {
  lng: number;
  lat: number;
  bearing: number;
  pitch: number;
  zoom: number;
  ready: boolean;
}

interface IIntroState {
  startCenter: [number, number];
  startZoom: number;
  startPitch: number;
  startRotation: number;
  started: number;
  duration: number;
  target: [number, number];
  zoom: number;
  pitch: number;
  rotation: number;
  raf: number;
  finish?: () => void;
}

function damp(current: number, target: number, rate: number, dt: number): number {
  const step = 1 - Math.exp(-rate * dt);
  return current + (target - current) * step;
}

function dampAngle(current: number, target: number, rate: number, dt: number): number {
  const delta = ((target - current + 540) % 360) - 180;
  return damp(current, current + delta, rate, dt);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
}

function lerpAngle(from: number, to: number, t: number): number {
  const delta = ((to - from + 540) % 360) - 180;
  return (from + delta * t + 360) % 360;
}

export function createAmapScene(
  container: HTMLElement,
  onFollow: (mode: TFollowMode) => void,
  initial: { center: [number, number]; zoom: number },
): IMapScene {
  const config = readAmapConfig();
  let amap: IAmapNamespace | null = null;
  let map: IAmapMap | null = null;
  let follow: TFollowMode = 'chase';
  let intro: IIntroState | null = null;
  let destroyed = false;
  let readyResolve: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });

  const canvas = document.createElement('canvas');
  canvas.className = 'car-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  const car: ICarOverlay = createCarOverlay(canvas);

  let ghostLine: IAmapPolyline | null = null;
  const holeLines: IAmapPolyline[] = [];
  let glowLine: IAmapPolyline | null = null;
  let todayLine: IAmapPolyline | null = null;
  let headGlow: IAmapPolyline | null = null;
  let headLine: IAmapPolyline | null = null;
  let dot: IAmapCircleMarker | null = null;
  let todayPath: Array<[number, number]> = [];
  let trailHead: [number, number] | null = null;
  let pendingTrail: ITrailSnapshot | null = null;
  let lastTrailAt = 0;
  let lastSize = '';
  let readyDone = false;
  let mounted = false;
  let resizeHandler: (() => void) | null = null;

  const camera: ICamera = { lng: 0, lat: 0, bearing: 0, pitch: 0, zoom: 2, ready: false };
  let appliedPitch = Number.NaN;
  let appliedRotation = Number.NaN;

  function finishReady(): void {
    if (readyDone) return;
    readyDone = true;
    readyResolve?.();
  }

  function showError(message: string): void {
    if (container.querySelector('.map-error')) return;
    const box = document.createElement('div');
    box.className = 'map-error';
    box.textContent = message;
    container.appendChild(box);
  }

  function mount(): void {
    if (!amap || !map || destroyed || mounted) return;
    mounted = true;
    if (canvas.parentElement !== container) container.appendChild(canvas);
    ghostLine = new amap.Polyline({
      path: [],
      strokeColor: 'rgba(150, 190, 205, 0.28)',
      strokeWeight: 2,
      lineJoin: 'round',
      lineCap: 'round',
      bubble: true,
    });
    glowLine = new amap.Polyline({
      path: [],
      strokeColor: 'rgba(126, 231, 255, 0.22)',
      strokeWeight: 8,
      lineJoin: 'round',
      lineCap: 'round',
      bubble: true,
    });
    todayLine = new amap.Polyline({
      path: [],
      strokeColor: 'rgba(180, 246, 255, 0.95)',
      strokeWeight: 4,
      lineJoin: 'round',
      lineCap: 'round',
      bubble: true,
    });
    headGlow = new amap.Polyline({
      path: [],
      strokeColor: 'rgba(126, 231, 255, 0.22)',
      strokeWeight: 8,
      lineJoin: 'round',
      lineCap: 'round',
      bubble: true,
    });
    headLine = new amap.Polyline({
      path: [],
      strokeColor: 'rgba(236, 255, 255, 0.95)',
      strokeWeight: 4,
      lineJoin: 'round',
      lineCap: 'round',
      bubble: true,
    });
    dot = new amap.CircleMarker({
      center: [0, 0],
      radius: 3,
      fillColor: '#f4feff',
      fillOpacity: 0.55,
      stroke: false,
      bubble: true,
      zIndex: 30,
    });
    for (const overlay of [ghostLine, glowLine, todayLine, headGlow, headLine, dot]) map.add(overlay);
    resize();
    const center = map.getCenter();
    camera.lng = center.getLng();
    camera.lat = center.getLat();
    camera.zoom = map.getZoom();
    camera.pitch = map.getPitch();
    camera.bearing = map.getRotation();
    camera.ready = true;
  }

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const key = `${width}x${height}`;
    if (key === lastSize) return;
    lastSize = key;
    car.resize(width, height, window.devicePixelRatio || 1);
  }

  function setLinePath(line: IAmapPolyline | null, path: Array<[number, number]>): void {
    if (!line) return;
    if (path.length >= 2) {
      line.setPath(path);
      line.show();
    } else {
      line.hide();
    }
  }

  function applyTrail(trail: ITrailSnapshot, lng: number, lat: number): void {
    if (!amap || !map) return;
    todayPath = trail.today.map((point) => [point[0], point[1]]);
    if (todayPath.length > 0) todayPath[todayPath.length - 1] = [lng, lat];
    setLinePath(ghostLine, trail.ghost.map((point) => [point[0], point[1]]));
    const holes = trail.holes.filter((line) => line.length >= 2);
    if (holeLines.length < holes.length) {
      for (let index = holeLines.length; index < holes.length; index += 1) {
        const line = new amap.Polyline({
          path: [],
          strokeColor: 'rgba(255, 190, 120, 0.75)',
          strokeWeight: 2,
          strokeStyle: 'dashed',
          lineJoin: 'round',
          bubble: true,
        });
        holeLines.push(line);
        map.add(line);
      }
    }
    holeLines.forEach((line, index) => {
      const path = holes[index];
      if (path) {
        line.setPath(path.map((point): [number, number] => [point[0], point[1]]));
        line.show();
      } else {
        line.hide();
      }
    });
    setLinePath(todayLine, todayPath);
    setLinePath(glowLine, todayPath);
    trailHead = [lng, lat];
    setLinePath(headLine, []);
    setLinePath(headGlow, []);
    dot?.setCenter([lng, lat]);
  }

  function updateLiveTrail(frame: IMapFrame, now: number): void {
    if (frame.trail) pendingTrail = frame.trail;
    if (pendingTrail && now - lastTrailAt >= TRAIL_INTERVAL_MS) {
      applyTrail(pendingTrail, frame.lng, frame.lat);
      pendingTrail = null;
      lastTrailAt = now;
    }
    if (frame.phase === 'driving' && trailHead && todayPath.length > 0) {
      const head: Array<[number, number]> = [trailHead, [frame.lng, frame.lat]];
      setLinePath(headLine, head);
      setLinePath(headGlow, head);
    } else {
      setLinePath(headLine, []);
      setLinePath(headGlow, []);
    }
    dot?.setCenter([frame.lng, frame.lat]);
  }

  function setCamera(lng: number, lat: number, zoom: number, pitch: number, rotation: number): void {
    if (!map) return;
    map.setZoomAndCenter(zoom, [lng, lat], true);
    if (!Number.isFinite(appliedPitch) || Math.abs(pitch - appliedPitch) > 0.01) {
      appliedPitch = pitch;
      map.setPitch(pitch, true);
    }
    if (!Number.isFinite(appliedRotation) || Math.abs(rotation - appliedRotation) > 0.01) {
      appliedRotation = rotation;
      map.setRotation(rotation, true);
    }
  }

  function stopIntro(): void {
    if (!intro) return;
    cancelAnimationFrame(intro.raf);
    intro = null;
  }

  function settleIntro(): void {
    if (!intro) return;
    const finish = intro.finish;
    const target = intro.target;
    const rotation = intro.rotation;
    stopIntro();
    camera.lng = target[0];
    camera.lat = target[1];
    camera.zoom = CHASE_ZOOM;
    camera.pitch = CHASE_PITCH;
    camera.bearing = rotation;
    camera.ready = true;
    finish?.();
  }

  function animateIntro(now: number): void {
    if (!intro || !map) return;
    const progress = clamp((now - intro.started) / intro.duration, 0, 1);
    const eased = easeInOutCubic(progress);
    const lng = intro.startCenter[0] + (intro.target[0] - intro.startCenter[0]) * eased;
    const lat = intro.startCenter[1] + (intro.target[1] - intro.startCenter[1]) * eased;
    const zoom = intro.startZoom + (intro.zoom - intro.startZoom) * eased;
    const pitch = intro.startPitch + (intro.pitch - intro.startPitch) * eased;
    const rotation = lerpAngle(intro.startRotation, intro.rotation, eased);
    setCamera(lng, lat, zoom, pitch, rotation);
    if (progress >= 1) {
      settleIntro();
      return;
    }
    intro.raf = requestAnimationFrame(animateIntro);
  }

  async function boot(): Promise<void> {
    if (!config) {
      showError('未配置高德 Key：VITE_AMAP_KEY');
      finishReady();
      return;
    }
    try {
      amap = await loadAmap(config);
      if (destroyed) return;
      map = new amap.Map(container, {
        viewMode: '3D',
        mapStyle: 'amap://styles/dark',
        center: initial.center,
        zoom: initial.zoom,
        pitch: 0,
        rotation: 0,
        features: ['bg', 'point', 'road', 'building'],
        showLabel: true,
        resizeEnable: true,
        zooms: [2, 20],
      });
      map.on('complete', () => {
        try {
          mount();
        } catch (error) {
          showError(error instanceof Error ? error.message : '高德图层初始化失败');
        }
        finishReady();
      });
      map.on('error', () => console.error('[amap] 地图加载错误'));
      map.on('dragstart', () => {
        if (follow === 'free') return;
        follow = 'free';
        onFollow('free');
      });
      resizeHandler = () => {
        resize();
        map?.resize?.();
      };
      window.addEventListener('resize', resizeHandler);
      window.setTimeout(() => {
        if (!readyDone) {
          showError('高德地图未能完成加载，请检查 Key、安全密钥、域名白名单和配额');
          try {
            mount();
          } catch (error) {
            showError(error instanceof Error ? error.message : '高德图层初始化失败');
          }
          finishReady();
        }
      }, 15_000);
    } catch (error) {
      showError(error instanceof Error ? error.message : '高德地图初始化失败');
      finishReady();
    }
  }

  void boot();

  return {
    ready,
    get amap() {
      return amap;
    },
    setFollow(next) {
      follow = next;
      if (next !== 'free') {
        camera.ready = false;
        appliedPitch = Number.NaN;
        appliedRotation = Number.NaN;
      }
    },
    setModel(url) {
      return car.setModel(url);
    },
    playIntro(target, bounds) {
      if (!map) {
        finishReady();
        return Promise.resolve();
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced || !bounds) {
        setCamera(target.lng, target.lat, CHASE_ZOOM, CHASE_PITCH, target.bearing);
        camera.lng = target.lng;
        camera.lat = target.lat;
        camera.zoom = CHASE_ZOOM;
        camera.pitch = CHASE_PITCH;
        camera.bearing = target.bearing;
        camera.ready = true;
        return Promise.resolve();
      }
      const centerLng = (bounds.west + bounds.east) / 2;
      const centerLat = (bounds.south + bounds.north) / 2;
      return new Promise((resolve) => {
        intro = {
          startCenter: [centerLng, centerLat],
          startZoom: 3,
          startPitch: 0,
          startRotation: 0,
          started: performance.now(),
          duration: 3400,
          target: [target.lng, target.lat],
          zoom: CHASE_ZOOM,
          pitch: CHASE_PITCH,
          rotation: target.bearing,
          raf: 0,
          finish: resolve,
        };
        intro.raf = requestAnimationFrame(animateIntro);
      });
    },
    skipIntro() {
      if (!intro) return;
      setCamera(intro.target[0], intro.target[1], CHASE_ZOOM, CHASE_PITCH, intro.rotation);
      settleIntro();
    },
    sync(frame) {
      if (destroyed) return;
      const now = performance.now();
      car.setPose(frame.pose);
      resize();
      if (map) {
        updateLiveTrail(frame, now);
        if (!intro && frame.follow !== 'free') {
          const ahead =
            frame.follow === 'chase'
              ? destination(frame.lng, frame.lat, frame.bearing, CHASE_LOOKAHEAD_M)
              : { lng: frame.lng, lat: frame.lat };
          const zoom =
            frame.follow === 'top'
              ? 16.4
              : frame.follow === 'north'
                ? 17.0
                : CHASE_ZOOM - (Math.min(frame.speedKmh, 140) / 140) * 0.45;
          const pitch = frame.follow === 'top' ? 0 : frame.follow === 'north' ? 48 : CHASE_PITCH;
          const rotation = frame.follow === 'top' || frame.follow === 'north' ? 0 : frame.bearing - CHASE_BEARING_OFFSET;
          const dt = Math.min(Math.max(frame.dtSec, 0), 0.1);
          if (!camera.ready) {
            camera.lng = ahead.lng;
            camera.lat = ahead.lat;
            camera.bearing = rotation;
            camera.pitch = pitch;
            camera.zoom = zoom;
            camera.ready = true;
          } else {
            const jump = distanceMeters(camera.lng, camera.lat, ahead.lng, ahead.lat);
            if (jump > 30) {
              camera.lng = ahead.lng;
              camera.lat = ahead.lat;
            } else {
              camera.lng = damp(camera.lng, ahead.lng, 8, dt);
              camera.lat = damp(camera.lat, ahead.lat, 8, dt);
            }
            camera.bearing = dampAngle(camera.bearing, rotation, 4.2, dt);
            camera.pitch = damp(camera.pitch, pitch, 2.6, dt);
            camera.zoom = damp(camera.zoom, zoom, 2.2, dt);
          }
          setCamera(camera.lng, camera.lat, camera.zoom, camera.pitch, camera.bearing);
        }
        const width = Math.max(1, container.clientWidth);
        const height = Math.max(1, container.clientHeight);
        const anchor = map.lngLatToContainer([frame.lng, frame.lat]);
        const north = destination(frame.lng, frame.lat, 0, 10);
        const east = destination(frame.lng, frame.lat, 90, 10);
        const pn = map.lngLatToContainer([north.lng, north.lat]);
        const pe = map.lngLatToContainer([east.lng, east.lat]);
        const nx = (pn.getX() - anchor.getX()) / 10;
        const ny = (pn.getY() - anchor.getY()) / 10;
        const ex = (pe.getX() - anchor.getX()) / 10;
        const ey = (pe.getY() - anchor.getY()) / 10;
        const pitch = Math.max(map.getPitch(), 12) * DEG;
        const upLength = Math.hypot(nx, ny) * Math.tan(pitch);
        car.render({
          x: anchor.getX(),
          y: anchor.getY(),
          eastX: ex,
          eastY: ey,
          northX: nx,
          northY: ny,
          upX: 0,
          upY: -upLength,
          width,
          height,
        });
      }
    },
    destroy() {
      destroyed = true;
      stopIntro();
      if (resizeHandler) window.removeEventListener('resize', resizeHandler);
      car.destroy();
      for (const overlay of [ghostLine, glowLine, todayLine, headGlow, headLine, dot, ...holeLines]) {
        if (overlay) map?.remove(overlay);
      }
      map?.destroy();
      canvas.remove();
    },
  };
}
