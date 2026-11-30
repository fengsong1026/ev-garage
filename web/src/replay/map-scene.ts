import { GeoJSONSource, Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { GeoJSON } from 'geojson';
import { clamp, destination } from './geo';
import type { ISunPosition } from './sun';
import { createCarLayer, type ICarPose } from './car-layer';
import type { ITrailSnapshot } from './timeline';
import type { ILngLatBounds, TBasemap, TDayPhase, TFollowMode, TPlaybackPhase } from './types';

const ONLINE_STYLE = 'https://tiles.openfreemap.org/styles/bright';
const CHASE_ZOOM = 17.85;
const CHASE_PITCH = 58;
const CHASE_LOOKAHEAD_M = 26;
const CHASE_BEARING_OFFSET = 24;
setWorkerUrl(maplibreWorkerUrl);
const LOCAL_STYLE = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef3f7' } }],
};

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
  scale: number;
}

export interface IMapScene {
  ready: Promise<void>;
  setBasemap(mode: TBasemap): void;
  setFollow(mode: TFollowMode): void;
  zoomBy(delta: number): void;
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

function damp(current: number, target: number, rate: number, dt: number): number {
  const step = 1 - Math.exp(-rate * dt);
  return current + (target - current) * step;
}

function carScaleForZoom(zoom: number): number {
  return clamp(2 ** (CHASE_ZOOM - zoom), 1, 4);
}

function lineData(coordinates: [number, number][]): GeoJSON {
  if (coordinates.length < 2) return { type: 'FeatureCollection', features: [] };
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
}

function pointsData(points: [number, number][]): GeoJSON {
  return {
    type: 'FeatureCollection',
    features: points.map((coordinates) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates },
    })),
  };
}

function holeData(lines: [number, number][][]): GeoJSON {
  const coordinates = lines.filter((line) => line.length >= 2);
  if (coordinates.length === 0) return { type: 'FeatureCollection', features: [] };
  return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } };
}

export function createMapScene(
  container: HTMLElement,
  basemap: TBasemap,
  onFollow: (mode: TFollowMode) => void,
): IMapScene {
  const params = new URLSearchParams(window.location.search);
  const debug = params.has('debug');
  const perf = params.has('perf');
  const hiDpr = params.has('hq');
  const deviceDpr = window.devicePixelRatio || 1;
  const pixelRatio = perf ? 1 : hiDpr ? deviceDpr : Math.min(deviceDpr, 1.5);
  let mode = basemap;
  let follow: TFollowMode = 'north';
  let intro = false;
  let introSettled = false;
  let introFinish: (() => void) | undefined;
  let introCleanup: (() => void) | undefined;
  let introTarget = { lng: 0, lat: 0, bearing: 0 };
  let skyKey = '';
  let styleReady = false;
  let loggedMapError = false;
  let loggedBuildings = false;
  let loggedSky = false;
  const car = createCarLayer();
  let today: [number, number][] = [];
  let ghost: [number, number][] = [];
  let holes: [number, number][][] = [];
  let dot: [number, number] = [0, 0];
  let trailHead: [number, number] | undefined;
  let ghostKey = '';
  let holesKey = '';
  let ghostSource: [number, number][] | undefined;
  let zoomBias = 0;
  const camera: ICamera = { lng: 0, lat: 20, bearing: 0, pitch: 0, zoom: 2, ready: false };

  const map = new MapLibreMap({
    container,
    style: mode === 'online' ? ONLINE_STYLE : (LOCAL_STYLE as Exclude<Parameters<MapLibreMap['setStyle']>[0], null>),
    center: [0, 20],
    zoom: 1.6,
    pitch: 0,
    attributionControl: { compact: true },
    maxPitch: 78,
    fadeDuration: 0,
    pixelRatio,
    canvasContextAttributes: { antialias: !perf },
  });

  const trailCanvas = document.createElement('canvas');
  trailCanvas.className = 'trail-overlay';
  trailCanvas.setAttribute('aria-hidden', 'true');
  container.appendChild(trailCanvas);
  const trailCtx = trailCanvas.getContext('2d');
  let trailWidth = 1;
  let trailHeight = 1;
  let trailDpr = 1;
  let trailBounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;

  function resizeTrailCanvas(): void {
    trailDpr = Math.min(window.devicePixelRatio || 1, 2);
    trailWidth = Math.max(1, container.clientWidth);
    trailHeight = Math.max(1, container.clientHeight);
    trailCanvas.width = Math.max(1, Math.floor(trailWidth * trailDpr));
    trailCanvas.height = Math.max(1, Math.floor(trailHeight * trailDpr));
    trailBounds = null;
  }

  function drawTrailOverlay(phase: TPlaybackPhase, carHalfPx: number): void {
    if (!trailCtx) return;
    trailCtx.setTransform(trailDpr, 0, 0, trailDpr, 0, 0);
    if (trailBounds) {
      const pad = 12;
      trailCtx.clearRect(
        trailBounds.minX - pad,
        trailBounds.minY - pad,
        trailBounds.maxX - trailBounds.minX + pad * 2,
        trailBounds.maxY - trailBounds.minY + pad * 2,
      );
      trailBounds = null;
    }
    if (phase !== 'driving' || !trailHead) return;
    const start = map.project(trailHead);
    const end = map.project(dot);
    // Stop the head line just behind the car body; the car is drawn in MapLibre's canvas below this 2D overlay.
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    const carGap = carHalfPx + 12;
    if (length <= carGap + 2) return;
    const ratio = (length - carGap) / length;
    const endX = start.x + dx * ratio;
    const endY = start.y + dy * ratio;
    trailCtx.lineCap = 'round';
    trailCtx.lineJoin = 'round';
    trailCtx.beginPath();
    trailCtx.moveTo(start.x, start.y);
    trailCtx.lineTo(endX, endY);
    trailCtx.strokeStyle = 'rgba(14, 116, 144, 0.22)';
    trailCtx.lineWidth = 8;
    trailCtx.stroke();
    trailCtx.beginPath();
    trailCtx.moveTo(start.x, start.y);
    trailCtx.lineTo(endX, endY);
    trailCtx.strokeStyle = 'rgba(8, 60, 78, 0.95)';
    trailCtx.lineWidth = 4;
    trailCtx.stroke();
    trailBounds = {
      minX: Math.min(start.x, endX),
      minY: Math.min(start.y, endY),
      maxX: Math.max(start.x, endX),
      maxY: Math.max(start.y, endY),
    };
  }

  function carHalfScreenPx(frame: IMapFrame, zoom: number): number {
    const displayScale = carScaleForZoom(zoom);
    const halfMeters = (5 * 6.5 * displayScale) / 2;
    const rear = destination(frame.lng, frame.lat, frame.bearing + 180, halfMeters);
    const center = map.project([frame.lng, frame.lat]);
    const back = map.project([rear.lng, rear.lat]);
    return Math.hypot(center.x - back.x, center.y - back.y);
  }

  const onTrailResize = () => {
    resizeTrailCanvas();
    drawTrailOverlay('parked', 0);
  };
  window.addEventListener('resize', onTrailResize);
  resizeTrailCanvas();

  const ready = new Promise<void>((resolve) => {
    map.once('load', () => resolve());
  });

  let syncCount = 0;
  let mapRenders = 0;
  let longFrames = 0;
  let maxFrameDt = 0;
  let syncMsSum = 0;
  let syncMsMax = 0;
  let syncMsCount = 0;
  let lastSyncAt = 0;
  let statsStart = performance.now();
  const badge = debug ? document.createElement('div') : undefined;
  if (badge) {
    badge.className = 'perf-badge';
    (container.parentElement ?? container).appendChild(badge);
  }
  map.on('render', () => {
    mapRenders += 1;
  });

  function recordSync(startedAt: number): void {
    const elapsed = performance.now() - startedAt;
    syncMsSum += elapsed;
    syncMsCount += 1;
    if (elapsed > syncMsMax) syncMsMax = elapsed;
  }

  map.on('error', (event) => {
    if (loggedMapError) return;
    loggedMapError = true;
    const message = event.error instanceof Error ? event.error.message : 'unknown';
    console.error('[map] 地图错误', message);
  });

  map.on('dragstart', () => {
    if (intro) skipIntro();
    if (follow !== 'free') {
      follow = 'free';
      onFollow('free');
    }
  });
  map.scrollZoom.disable();
  const onWheel = (event: WheelEvent): void => {
    if (intro) return;
    event.preventDefault();
    const direction = event.deltaY < 0 ? 1 : -1;
    const amount = Math.max(0.08, Math.min(0.6, Math.abs(event.deltaY) / 180));
    if (follow === 'free') {
      map.zoomTo(clamp(map.getZoom() + direction * amount, 3, 19.5), { duration: 0 });
    } else {
      zoomBias = clamp(zoomBias + direction * amount, -3, 3);
    }
  };
  container.addEventListener('wheel', onWheel, { passive: false });

  function source(id: string): GeoJSONSource | undefined {
    const found = map.getSource(id);
    return found instanceof GeoJSONSource ? found : undefined;
  }

  function pushLines(): void {
    const nextGhostKey =
      ghost.length === 0 ? '0' : `${ghost.length}:${ghost[ghost.length - 1][0]}:${ghost[ghost.length - 1][1]}`;
    if (nextGhostKey !== ghostKey) {
      ghostKey = nextGhostKey;
      source('trail-ghost')?.setData(pointsData(ghost));
    }
    const lastHole = holes[holes.length - 1];
    const nextHolesKey =
      holes.length === 0
        ? '0'
        : `${holes.length}:${holes.reduce((sum, line) => sum + line.length, 0)}:${lastHole?.[lastHole.length - 1]?.join(',') ?? ''}`;
    if (nextHolesKey !== holesKey) {
      holesKey = nextHolesKey;
      source('trail-holes')?.setData(holeData(holes));
    }
    source('trail-today')?.setData(lineData(today));
    source('trail-today-glow')?.setData(lineData(today));
    trailHead = dot;
  }

  function addTrailLayers(): void {
    if (!map.getSource('trail-ghost')) {
      map.addSource('trail-ghost', { type: 'geojson', data: pointsData([]) });
    }
    if (!map.getSource('trail-holes')) {
      map.addSource('trail-holes', { type: 'geojson', data: holeData([]) });
    }
    if (!map.getSource('trail-today')) {
      map.addSource('trail-today', { type: 'geojson', lineMetrics: true, data: lineData([]) });
    }
    if (!map.getSource('trail-today-glow')) {
      map.addSource('trail-today-glow', { type: 'geojson', data: lineData([]) });
    }
    if (!map.getLayer('trail-ghost')) {
      map.addLayer({
        id: 'trail-ghost',
        type: 'heatmap',
        source: 'trail-ghost',
        paint: {
          'heatmap-weight': 1,
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 16, 1.1, 19, 1.5],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 10, 16, 22, 19, 32],
          'heatmap-opacity': 0.55,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(14, 116, 144, 0)',
            0.15,
            'rgba(14, 116, 144, 0.12)',
            0.4,
            'rgba(14, 116, 144, 0.32)',
            0.7,
            'rgba(210, 110, 30, 0.45)',
            1,
            'rgba(210, 110, 30, 0.65)',
          ],
        },
      });
    }
    if (!map.getLayer('trail-holes')) {
      map.addLayer({
        id: 'trail-holes',
        type: 'line',
        source: 'trail-holes',
        paint: { 'line-color': 'rgba(210, 110, 30, 0.9)', 'line-width': 2, 'line-dasharray': [1.4, 1.2] },
      });
    }
    if (!map.getLayer('trail-today-glow')) {
      map.addLayer({
        id: 'trail-today-glow',
        type: 'line',
        source: 'trail-today-glow',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': 'rgba(14, 116, 144, 0.2)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 14, 8, 19, 3],
        },
      });
    }
    if (!map.getLayer('trail-today')) {
      map.addLayer({
        id: 'trail-today',
        type: 'line',
        source: 'trail-today',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 16, 5],
          'line-gradient': [
            'interpolate',
            ['linear'],
            ['line-progress'],
            0,
            'rgba(14, 116, 144, 0.05)',
            0.7,
            'rgba(14, 116, 144, 0.6)',
            1,
            'rgba(8, 60, 78, 0.95)',
          ],
        },
      });
    }
  }

  function addBuildings(): void {
    if (perf || mode !== 'online' || map.getLayer('replay-buildings')) return;
    const sources = map.getStyle()?.sources ?? {};
    const sourceId = Object.entries(sources).find(([, item]) => item.type === 'vector')?.[0];
    if (!sourceId) return;
    try {
      map.addLayer({
        id: 'replay-buildings',
        type: 'fill-extrusion',
        source: sourceId,
        'source-layer': 'building',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': '#c9d4e1',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], ['get', 'height'], 10],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.65,
        },
      });
    } catch {
      if (!loggedBuildings) {
        loggedBuildings = true;
        console.error('[map] 建筑图层不可用');
      }
    }
  }

  function applyAtmosphere(phase: TDayPhase, sunPos: ISunPosition): void {
    if (perf) return;
    const night = phase === 'night';
    const twilight = phase === 'twilight';
    try {
      map.setSky({
        'sky-color': night ? '#cdd9e8' : twilight ? '#ffe0c4' : '#e9f4ff',
        'horizon-color': night ? '#e9eff7' : twilight ? '#fff0df' : '#ffffff',
        'fog-color': night ? '#dde6f1' : twilight ? '#f4e4d5' : '#f1f6fb',
        'fog-ground-blend': 0.1,
        'horizon-fog-blend': twilight ? 0.45 : 0.3,
        'sky-horizon-blend': night ? 0.6 : 0.7,
        'atmosphere-blend': 0.35,
      });
      map.setLight({
        anchor: 'map',
        color: night ? '#dce6ff' : twilight ? '#ffd9b8' : '#ffffff',
        intensity: night ? 0.35 : twilight ? 0.5 : 0.75,
        position: [1.4, sunPos.azimuth, clamp(90 - sunPos.elevation, 8, 170)],
      });
    } catch (error) {
      if (!loggedSky) {
        loggedSky = true;
        console.error('[map] 天空光照不可用', error instanceof Error ? error.message : 'unknown');
      }
    }
  }

  function mountOverlays(): void {
    addBuildings();
    addTrailLayers();
    if (!map.getLayer('car-model')) map.addLayer(car);
    map.moveLayer('car-model');
    map.triggerRepaint();
    ghostKey = '';
    holesKey = '';
    pushLines();
    styleReady = true;
    skyKey = '';
  }

  map.on('load', () => {
    map.resize();
    mountOverlays();
  });

  function rememberCamera(): void {
    const center = map.getCenter();
    camera.lng = center.lng;
    camera.lat = center.lat;
    camera.bearing = map.getBearing();
    camera.pitch = map.getPitch();
    camera.zoom = map.getZoom();
    camera.ready = true;
  }

  function settleIntro(): void {
    if (introSettled) return;
    introSettled = true;
    intro = false;
    introCleanup?.();
    introCleanup = undefined;
    rememberCamera();
    introFinish?.();
    introFinish = undefined;
  }

  function introCamera(): { zoom: number; pitch: number; bearing: number } {
    if (follow === 'top') return { zoom: 16.4, pitch: 0, bearing: 0 };
    if (follow === 'north') return { zoom: 17.0, pitch: 48, bearing: 0 };
    return { zoom: CHASE_ZOOM, pitch: CHASE_PITCH, bearing: introTarget.bearing };
  }

  function skipIntro(): void {
    map.stop();
    const view = introCamera();
    map.jumpTo({
      center: [introTarget.lng, introTarget.lat],
      zoom: view.zoom,
      pitch: view.pitch,
      bearing: view.bearing,
    });
    settleIntro();
  }

  return {
    ready,
    setBasemap(next) {
      if (next === mode) return;
      mode = next;
      const center = map.getCenter();
      const zoom = map.getZoom();
      const bearing = map.getBearing();
      const pitch = map.getPitch();
      map.setStyle(next === 'online' ? ONLINE_STYLE : (LOCAL_STYLE as Parameters<MapLibreMap['setStyle']>[0]));
      map.once('style.load', () => {
        map.jumpTo({ center, zoom, bearing, pitch });
        mountOverlays();
      });
    },
    setFollow(next) {
      follow = next;
      if (next !== 'free') camera.ready = true;
    },
    zoomBy(delta) {
      if (follow === 'free') {
        map.zoomTo(clamp(map.getZoom() + delta, 3, 19.5), { duration: 0 });
        return;
      }
      zoomBias = clamp(zoomBias + delta, -3, 3);
    },
    setModel(url) {
      return car.setModel(url);
    },
    playIntro(target, bounds) {
      introTarget = target;
      introSettled = false;
      intro = true;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const view = introCamera();
      if (reduced || !bounds) {
        map.jumpTo({ center: [target.lng, target.lat], zoom: view.zoom, pitch: view.pitch, bearing: view.bearing });
        settleIntro();
        return Promise.resolve();
      }
      const centerLng = (bounds.west + bounds.east) / 2;
      const centerLat = (bounds.south + bounds.north) / 2;
      map.jumpTo({ center: [centerLng, centerLat], zoom: 3.2, pitch: 0, bearing: 0 });
      map.flyTo({
        center: [target.lng, target.lat],
        zoom: view.zoom,
        pitch: view.pitch,
        bearing: view.bearing,
        duration: 3400,
        essential: true,
        curve: 1.4,
      });
      return new Promise((resolve) => {
        introFinish = resolve;
        const started = performance.now();
        const onMove = () => {
          if (performance.now() - started < 2800) return;
          settleIntro();
        };
        const timer = window.setTimeout(() => settleIntro(), 4800);
        introCleanup = () => {
          window.clearTimeout(timer);
          map.off('moveend', onMove);
        };
        map.on('moveend', onMove);
      });
    },
    skipIntro,
    sync(frame) {
      const now = performance.now();
      syncCount += 1;
      if (lastSyncAt > 0) {
        const frameDt = now - lastSyncAt;
        if (frameDt > 25) longFrames += 1;
        if (frameDt > maxFrameDt) maxFrameDt = frameDt;
      }
      lastSyncAt = now;
      if (badge && now - statsStart >= 1000) {
        const seconds = (now - statsStart) / 1000;
        const syncAvg = syncMsSum / Math.max(1, syncMsCount);
        badge.textContent = `RAF ${(syncCount / seconds).toFixed(0)} · MAP ${(mapRenders / seconds).toFixed(0)} · long ${longFrames} · max ${maxFrameDt.toFixed(0)}ms · sync ${syncAvg.toFixed(1)}/${syncMsMax.toFixed(1)}ms · dpr ${map.getPixelRatio()}`;
        console.log('[perf]', badge.textContent);
        syncCount = 0;
        mapRenders = 0;
        longFrames = 0;
        maxFrameDt = 0;
        syncMsSum = 0;
        syncMsMax = 0;
        syncMsCount = 0;
        statsStart = now;
      }
      dot = [frame.lng, frame.lat];
      if (frame.trail) {
        today = frame.trail.today.map((point) => [point[0], point[1]]);
        if (frame.trail.ghost !== ghostSource) {
          ghostSource = frame.trail.ghost;
          ghost = frame.trail.ghost.map((point) => [point[0], point[1]]);
        }
        holes = frame.trail.holes.map((line) => line.map((point) => [point[0], point[1]]));
        pushLines();
      } else if (frame.phase === 'gap-hole' && holes.length > 0) {
        holes[holes.length - 1][1] = dot;
        source('trail-holes')?.setData(holeData(holes));
      }

      const sky = `${frame.dayPhase}:${Math.round(frame.sun.azimuth / 8)}:${Math.round(frame.sun.elevation / 6)}`;
      if (styleReady && sky !== skyKey) {
        skyKey = sky;
        applyAtmosphere(frame.dayPhase, frame.sun);
      }

      if (intro || frame.follow === 'free') {
        car.setPose({ ...frame.pose, scale: carScaleForZoom(map.getZoom()) });
        map.triggerRepaint();
        drawTrailOverlay(frame.phase, carHalfScreenPx(frame, map.getZoom()));
        recordSync(now);
        return;
      }
      const ahead =
        frame.follow === 'chase'
          ? destination(frame.lng, frame.lat, frame.bearing, CHASE_LOOKAHEAD_M)
          : { lng: frame.lng, lat: frame.lat };
      const scaleZoom = frame.scale > 30 ? Math.min(Math.log2(frame.scale / 30) * 0.8, 3.5) : 0;
      const baseZoom =
        frame.follow === 'top'
          ? 16.4
          : frame.follow === 'north'
            ? 17.0
            : CHASE_ZOOM - (Math.min(frame.speedKmh, 140) / 140) * 0.45;
      const zoom = clamp(baseZoom - scaleZoom + zoomBias, 3, 19.5);
      const pitch = frame.follow === 'top' ? 0 : frame.follow === 'north' ? 48 : CHASE_PITCH;
      const bearing = frame.follow === 'top' || frame.follow === 'north' ? 0 : frame.bearing - CHASE_BEARING_OFFSET;
      const dt = Math.min(Math.max(frame.dtSec, 0), 0.1);
      if (!camera.ready) {
        camera.lng = ahead.lng;
        camera.lat = ahead.lat;
        camera.bearing = bearing;
        camera.pitch = pitch;
        camera.zoom = zoom;
        camera.ready = true;
      } else {
        camera.lng = ahead.lng;
        camera.lat = ahead.lat;
        camera.bearing = bearing;
        camera.pitch = pitch;
        camera.zoom = damp(camera.zoom, zoom, 2.2, dt);
      }
      car.setPose({ ...frame.pose, scale: carScaleForZoom(camera.zoom) });
      map.jumpTo({
        center: [camera.lng, camera.lat],
        bearing: camera.bearing,
        pitch: camera.pitch,
        zoom: camera.zoom,
      });
      drawTrailOverlay(frame.phase, carHalfScreenPx(frame, camera.zoom));
      recordSync(now);
    },
    destroy() {
      introSettled = true;
      window.removeEventListener('resize', onTrailResize);
      container.removeEventListener('wheel', onWheel);
      badge?.remove();
      car.destroy();
      trailCanvas.remove();
      map.remove();
    },
  };
}
