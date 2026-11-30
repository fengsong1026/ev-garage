import { distanceMeters } from './geo';
import type { IAmapNamespace, TAmapPosition } from './amap-types';
import type { TCoordMode } from './types';

export interface IRoutePoint {
  t: number;
  lng: number;
  lat: number;
}

export interface IRoutePlan {
  points: IRoutePoint[];
  distanceM: number;
}

export const ROUTE_PLAN_VERSION = 1;
/** AMap drives at most 16 waypoints: origin + 16 + destination = 18 points per request. */
export const MAX_CHUNK_POINTS = 18;
const REQUEST_TIMEOUT_MS = 15_000;
const REQUEST_GAP_MS = 320;
const MAX_DETOUR_RATIO = 3;

interface IPathPoint {
  lng: number;
  lat: number;
}

interface IProjection {
  index: number;
  t: number;
  d: number;
  dist: number;
}

export function routeCacheKey(tripId: string, coordMode: TCoordMode): string {
  return `v${ROUTE_PLAN_VERSION}|${coordMode}|${tripId}`;
}

/** Drop stationary duplicates so AMap does not receive the same waypoint twice. */
export function dedupeRoutePoints(points: IRoutePoint[], minMeters = 4): IRoutePoint[] {
  const out: IRoutePoint[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last || distanceMeters(last.lng, last.lat, point.lng, point.lat) >= minMeters) {
      out.push(point);
    }
  }
  const final = points[points.length - 1];
  if (final && out[out.length - 1] !== final) out.push(final);
  return out;
}

/** Overlapping chunks of at most 18 points (1 origin + 16 waypoints + 1 destination). */
export function chunkRoutePoints(points: IRoutePoint[], maxPoints = MAX_CHUNK_POINTS): IRoutePoint[][] {
  if (points.length < 2) return [];
  if (points.length <= maxPoints) return [points];
  const chunks: IRoutePoint[][] = [];
  for (let start = 0; start < points.length - 1; start += maxPoints - 1) {
    const end = Math.min(start + maxPoints - 1, points.length - 1);
    chunks.push(points.slice(start, end + 1));
    if (end === points.length - 1) break;
  }
  return chunks;
}

function cumulative(path: IPathPoint[]): number[] {
  const out = new Array<number>(path.length);
  out[0] = 0;
  for (let index = 1; index < path.length; index += 1) {
    out[index] = out[index - 1] + distanceMeters(path[index - 1].lng, path[index - 1].lat, path[index].lng, path[index].lat);
  }
  return out;
}

function projectOnPath(path: IPathPoint[], cum: number[], lng: number, lat: number, fromIndex: number): IProjection {
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * Math.cos((lat * Math.PI) / 180);
  let best: IProjection = { index: Math.max(0, fromIndex), t: 0, d: cum[Math.max(0, fromIndex)] ?? 0, dist: Infinity };
  for (let index = Math.max(0, fromIndex); index < path.length - 1; index += 1) {
    const a = path[index];
    const b = path[index + 1];
    const ax = (a.lng - lng) * mPerDegLng;
    const ay = (a.lat - lat) * mPerDegLat;
    const bx = (b.lng - lng) * mPerDegLng;
    const by = (b.lat - lat) * mPerDegLat;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let t = lengthSq > 0 ? -(ax * dx + ay * dy) / lengthSq : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const dist = Math.hypot(px, py);
    if (dist < best.dist) {
      best = { index, t, d: cum[index] + (cum[index + 1] - cum[index]) * t, dist };
    }
  }
  return best;
}

function pointAt(path: IPathPoint[], projection: IProjection): IPathPoint {
  const a = path[projection.index];
  const b = path[projection.index + 1] ?? a;
  return {
    lng: a.lng + (b.lng - a.lng) * projection.t,
    lat: a.lat + (b.lat - a.lat) * projection.t,
  };
}

function rawLength(points: IRoutePoint[]): number {
  let sum = 0;
  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1];
    const next = points[index];
    sum += distanceMeters(prev.lng, prev.lat, next.lng, next.lat);
  }
  return sum;
}

/**
 * Assign the original timestamps to the planned road geometry. Each raw point is projected
 * onto the route in order; vertices between projections receive time interpolated by distance.
 */
export function buildTimedRoute(raw: IRoutePoint[], road: IPathPoint[]): IRoutePoint[] | null {
  if (raw.length < 2 || road.length < 2) return null;
  const cum = cumulative(road);
  const roadLength = cum[cum.length - 1];
  const originalLength = rawLength(raw);
  if (!(roadLength > 0)) return null;
  if (originalLength > 50 && (roadLength / originalLength > MAX_DETOUR_RATIO || roadLength / originalLength < 0.5)) {
    return null;
  }

  const projections: IProjection[] = [];
  let cursor = 0;
  for (const point of raw) {
    const projection = projectOnPath(road, cum, point.lng, point.lat, cursor);
    cursor = Math.max(0, projection.index);
    projections.push(projection);
  }

  const out: IRoutePoint[] = [{ t: raw[0].t, ...road[0] }];
  let previousD = 0;
  let previousTime = raw[0].t;
  for (let index = 1; index < raw.length; index += 1) {
    const projection = projections[index];
    const target = pointAt(road, projection);
    const targetTime = raw[index].t;
    const targetD = Math.max(previousD, projection.d);
    if (targetD <= previousD + 0.01) {
      out.push({ t: targetTime, ...target });
      previousTime = targetTime;
      continue;
    }
    const span = targetD - previousD;
    const timeSpan = targetTime - previousTime;
    for (let vertex = projections[index - 1].index + 1; vertex <= projection.index; vertex += 1) {
      const d = cum[vertex];
      if (d <= previousD + 0.01 || d >= targetD - 0.01) continue;
      out.push({
        t: previousTime + ((d - previousD) / span) * timeSpan,
        lng: road[vertex].lng,
        lat: road[vertex].lat,
      });
    }
    out.push({ t: targetTime, ...target });
    previousD = targetD;
    previousTime = targetTime;
  }
  return out.length >= 2 ? out : null;
}

function toPathPoint(position: TAmapPosition): IPathPoint | undefined {
  if (Array.isArray(position)) return { lng: position[0], lat: position[1] };
  if (typeof position.getLng === 'function') return { lng: position.getLng(), lat: position.getLat() };
  return undefined;
}

function requestChunk(amap: IAmapNamespace, chunk: IRoutePoint[]): Promise<IPathPoint[] | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: IPathPoint[] | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), REQUEST_TIMEOUT_MS);
    try {
      const driving = new amap.Driving({ policy: 0, showTraffic: false, hideMarkers: true, autoFitView: false });
      const origin: [number, number] = [chunk[0].lng, chunk[0].lat];
      const destination: [number, number] = [chunk[chunk.length - 1].lng, chunk[chunk.length - 1].lat];
      const waypoints = chunk.slice(1, -1).map((point): [number, number] => [point.lng, point.lat]);
      const options = {
        ...(waypoints.length > 0 ? { waypoints } : {}),
        policy: 0,
        extensions: 'all',
      };
      driving.search(origin, destination, options, (status, result) => {
        clearTimeout(timer);
        if (status !== 'complete' || typeof result === 'string') {
          finish(null);
          return;
        }
        const steps = result.routes?.[0]?.steps ?? [];
        const path: IPathPoint[] = [];
        for (const step of steps) {
          for (const item of step.path ?? []) {
            const point = toPathPoint(item);
            if (point) path.push(point);
          }
        }
        finish(path.length >= 2 ? path : null);
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Plan one trip's road geometry via AMap.Driving. Called lazily for trips near playback.
 * Returns null when any chunk fails or the planned route is implausibly different.
 */
export async function planTripRoute(
  amap: IAmapNamespace,
  rawPoints: IRoutePoint[],
  onProgress?: (done: number, total: number) => void,
): Promise<IRoutePlan | null> {
  const points = dedupeRoutePoints(rawPoints);
  const chunks = chunkRoutePoints(points);
  if (chunks.length === 0) return null;
  const timed: IRoutePoint[] = [];
  let done = 0;
  for (const chunk of chunks) {
    const road = await requestChunk(amap, chunk);
    done += 1;
    onProgress?.(done, chunks.length);
    if (!road) return null;
    const part = buildTimedRoute(chunk, road);
    if (!part) return null;
    for (const point of part) {
      const previous = timed[timed.length - 1];
      if (previous && point.t <= previous.t) {
        if (point.t === previous.t) continue;
        timed.push({ ...point, t: previous.t + 1 });
      } else {
        timed.push(point);
      }
    }
    if (chunks.length > 1) await sleep(REQUEST_GAP_MS);
  }
  if (timed.length < 2) return null;
  return { points: timed, distanceM: rawLength(timed) };
}
