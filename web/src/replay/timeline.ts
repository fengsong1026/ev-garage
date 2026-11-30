import { shanghaiDayKey } from './format';
import { bearingDegrees, clamp, distanceMeters, lerp } from './geo';
import type { ILngLatBounds, ITrackSample, ITripInput, TPlaybackPhase, TSegmentKind } from './types';

export const SMOOTH_GAP_MS = 3 * 60 * 1000;
export const PARK_THRESHOLD_MS = 10 * 60 * 1000;
export const PARK_LAPSE_WALL_MS = 1500;
const HOLE_DISTANCE_M = 30;
const STOPPED_KMH = 3;
const EPOCH_MIN = Date.UTC(2015, 0, 1);
const EPOCH_MAX = Date.UTC(2100, 0, 1);

export interface ISegment {
  kind: TSegmentKind;
  startMs: number;
  endMs: number;
  tripIndex: number;
  tripId: string;
  aLng: number;
  aLat: number;
  bLng: number;
  bLat: number;
  distanceM: number;
  bearing: number;
  dayKey: string;
}

export interface ITripSpan {
  tripId: string;
  startMs: number;
  endMs: number;
  mileageKm?: number;
  durationSec?: number;
  startLocation?: string;
  endLocation?: string;
  points: ITrackSample[];
}

export interface ITimeline {
  trips: ITripSpan[];
  segments: ISegment[];
  startMs: number;
  endMs: number;
}

export interface IPlaybackSample {
  timeMs: number;
  lng: number;
  lat: number;
  bearing: number;
  speedKmh: number;
  phase: TPlaybackPhase;
  tripId?: string;
  tripIndex: number;
  segmentIndex: number;
  dayKey: string;
  progressInTrip: number;
}

export interface IAdvanceOptions {
  timeline: ITimeline;
  timeMs: number;
  wallDtMs: number;
  driveScale: number;
  compressParking: boolean;
}

export interface IAdvanceResult {
  timeMs: number;
  lapse: boolean;
}

export interface ITrailSnapshot {
  today: [number, number][];
  ghost: [number, number][];
  holes: [number, number][][];
}

/** Ghost/hole prefix for a single Shanghai day; reused while playback stays in that day. */
export interface ITrailCache {
  dayKey: string;
  ghost: [number, number][];
  holes: [number, number][][];
}

export function createTrailCache(): ITrailCache {
  return { dayKey: '', ghost: [], holes: [] };
}

export interface ISpeedPoint {
  t: number;
  v: number;
}

export interface IRawPoint {
  times: string;
  lng: number;
  lat: number;
}

function inEpoch(ms: number): boolean {
  return Number.isFinite(ms) && ms >= EPOCH_MIN && ms <= EPOCH_MAX;
}

/** Accept epoch millis, epoch seconds, compact `yyyyMMddHHmmss`, or a date string. */
export function parseTrackTime(raw: string, tripStartMs: number): number | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  if (/^\d{14}$/.test(text)) {
    const iso = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}T${text.slice(8, 10)}:${text.slice(10, 12)}:${text.slice(12, 14)}+08:00`;
    const ms = Date.parse(iso);
    return inEpoch(ms) ? ms : undefined;
  }
  if (/^\d+(\.\d+)?$/.test(text)) {
    const value = Number(text);
    if (value > 1e12 && value < 1e14) return inEpoch(value) ? value : undefined;
    if (value > 1e9 && value < 1e11) return inEpoch(value * 1000) ? value * 1000 : undefined;
    if (value >= 0 && value < 7 * 24 * 3600 && inEpoch(tripStartMs)) {
      const ms = tripStartMs + value * 1000;
      return inEpoch(ms) ? ms : undefined;
    }
    return undefined;
  }
  const normalized = text.includes('T') ? text : text.replace(' ', 'T');
  const parsed = Date.parse(normalized);
  return inEpoch(parsed) ? parsed : undefined;
}

export function resolvePointTimes(raw: IRawPoint[], startMs: number, endMs: number): ITrackSample[] {
  const usable = raw.filter(
    (point) =>
      Number.isFinite(point.lng) &&
      Number.isFinite(point.lat) &&
      Math.abs(point.lng) <= 180 &&
      Math.abs(point.lat) <= 90,
  );
  if (usable.length === 0) return [];
  const begin = Number.isFinite(startMs) ? startMs : Date.UTC(2026, 0, 1);
  const finish = Number.isFinite(endMs) && endMs > begin ? endMs : begin + Math.max(usable.length - 1, 1) * 1000;
  const parsed = usable.map((point) => ({
    lng: point.lng,
    lat: point.lat,
    t: parseTrackTime(point.times, begin),
  }));
  const times: Array<number | undefined> = parsed.map((point) => point.t);
  if (times.every((value) => value === undefined)) {
    const span = finish - begin;
    return parsed.map((point, index) => ({
      lng: point.lng,
      lat: point.lat,
      t: begin + (parsed.length === 1 ? 0 : (span * index) / (parsed.length - 1)),
    }));
  }
  if (times[0] === undefined) times[0] = begin;
  if (times[times.length - 1] === undefined) times[times.length - 1] = Math.max(finish, (times[0] ?? begin) + 1);
  let index = 0;
  while (index < times.length) {
    if (times[index] !== undefined) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < times.length && times[end] === undefined) end += 1;
    const left = times[index - 1];
    const right = times[end];
    if (left === undefined || right === undefined) break;
    const steps = end - index + 1;
    for (let cursor = index; cursor < end; cursor += 1) {
      times[cursor] = left + ((right - left) * (cursor - (index - 1))) / steps;
    }
    index = end;
  }
  return parsed.map((point, pointIndex) => ({
    lng: point.lng,
    lat: point.lat,
    t: times[pointIndex] ?? begin,
  }));
}

function normalizePoints(points: ITrackSample[]): ITrackSample[] {
  const sorted = points
    .filter((point) => Number.isFinite(point.t) && Number.isFinite(point.lng) && Number.isFinite(point.lat))
    .sort((a, b) => a.t - b.t);
  const result: ITrackSample[] = [];
  for (const point of sorted) {
    const prev = result[result.length - 1];
    if (prev && point.t <= prev.t) {
      result.push({ ...point, t: prev.t + 1 });
      continue;
    }
    result.push(point);
  }
  return result;
}

function classify(dt: number, distanceM: number): TSegmentKind {
  const speedKmh = dt > 0 ? (distanceM / (dt / 1000)) * 3.6 : 0;
  if (dt >= SMOOTH_GAP_MS && speedKmh >= STOPPED_KMH && distanceM >= HOLE_DISTANCE_M) return 'hole';
  if (dt >= PARK_THRESHOLD_MS && speedKmh < STOPPED_KMH) return 'park';
  return 'drive';
}

function makeSegment(
  kind: TSegmentKind,
  startMs: number,
  endMs: number,
  tripIndex: number,
  tripId: string,
  aLng: number,
  aLat: number,
  bLng: number,
  bLat: number,
  bearingFallback: number,
): ISegment {
  const distanceM = distanceMeters(aLng, aLat, bLng, bLat);
  const bearing = distanceM < 1 ? bearingFallback : bearingDegrees(aLng, aLat, bLng, bLat);
  return {
    kind,
    startMs,
    endMs,
    tripIndex,
    tripId,
    aLng,
    aLat,
    bLng,
    bLat,
    distanceM,
    bearing,
    dayKey: shanghaiDayKey(startMs),
  };
}

export function buildTimeline(trips: ITripInput[]): ITimeline {
  const spans: ITripSpan[] = [];
  const segments: ISegment[] = [];

  const ordered = [...trips].sort((a, b) => a.startMs - b.startMs);
  for (const trip of ordered) {
    const points = normalizePoints(trip.points);
    if (points.length < 2 || !Number.isFinite(trip.startMs) || !Number.isFinite(trip.endMs)) continue;
    const startMs = Math.min(trip.startMs, points[0].t);
    const endMs = Math.max(trip.endMs, points[points.length - 1].t, startMs + 1);
    const tripIndex = spans.length;
    spans.push({
      tripId: trip.tripId,
      startMs,
      endMs,
      mileageKm: trip.mileageKm,
      durationSec: trip.durationSec,
      startLocation: trip.startLocation,
      endLocation: trip.endLocation,
      points,
    });

    let bearing = 0;
    const push = (segment: ISegment) => {
      if (segment.endMs - segment.startMs < 1) return;
      bearing = segment.bearing;
      segments.push(segment);
    };

    const previous = segments[segments.length - 1];
    if (previous && startMs > previous.endMs + 500) {
      push(
        makeSegment(
          'park',
          previous.endMs,
          startMs,
          previous.tripIndex,
          previous.tripId,
          previous.bLng,
          previous.bLat,
          previous.bLng,
          previous.bLat,
          previous.bearing,
        ),
      );
    }

    if (points[0].t - startMs > 500) {
      push(
        makeSegment(
          classify(points[0].t - startMs, 0),
          startMs,
          points[0].t,
          tripIndex,
          trip.tripId,
          points[0].lng,
          points[0].lat,
          points[0].lng,
          points[0].lat,
          bearing,
        ),
      );
    }

    for (let index = 1; index < points.length; index += 1) {
      const prev = points[index - 1];
      const next = points[index];
      const dt = next.t - prev.t;
      const distanceM = distanceMeters(prev.lng, prev.lat, next.lng, next.lat);
      push(
        makeSegment(
          classify(dt, distanceM),
          prev.t,
          next.t,
          tripIndex,
          trip.tripId,
          prev.lng,
          prev.lat,
          next.lng,
          next.lat,
          bearing,
        ),
      );
    }

    const last = points[points.length - 1];
    if (endMs - last.t > 500) {
      push(
        makeSegment(
          classify(endMs - last.t, 0),
          last.t,
          endMs,
          tripIndex,
          trip.tripId,
          last.lng,
          last.lat,
          last.lng,
          last.lat,
          bearing,
        ),
      );
    }
  }

  return {
    trips: spans,
    segments,
    startMs: segments[0]?.startMs ?? 0,
    endMs: segments[segments.length - 1]?.endMs ?? 0,
  };
}

export function findSegmentIndex(segments: ISegment[], timeMs: number): number {
  if (segments.length === 0) return -1;
  if (timeMs <= segments[0].startMs) return 0;
  const last = segments.length - 1;
  if (timeMs >= segments[last].endMs) return last;
  let lo = 0;
  let hi = last;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (timeMs >= segments[mid].endMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function segmentScale(segment: ISegment, driveScale: number, compress: boolean): number {
  const scale = Number.isFinite(driveScale) && driveScale > 0 ? driveScale : 1;
  if (!compress || segment.kind === 'drive') return scale;
  const dt = segment.endMs - segment.startMs;
  if (segment.kind === 'park' && dt <= PARK_THRESHOLD_MS) return scale;
  if (dt <= 0) return scale;
  return Math.max(scale, dt / PARK_LAPSE_WALL_MS);
}

function pointOnSegment(segment: ISegment, timeMs: number): { lng: number; lat: number } {
  if (segment.kind === 'park' || segment.endMs <= segment.startMs) {
    return { lng: segment.aLng, lat: segment.aLat };
  }
  const fraction = clamp((timeMs - segment.startMs) / (segment.endMs - segment.startMs), 0, 1);
  return {
    lng: lerp(segment.aLng, segment.bLng, fraction),
    lat: lerp(segment.aLat, segment.bLat, fraction),
  };
}

export function sampleAt(timeline: ITimeline, timeMs: number): IPlaybackSample {
  const empty: IPlaybackSample = {
    timeMs,
    lng: 0,
    lat: 0,
    bearing: 0,
    speedKmh: 0,
    phase: 'done',
    tripIndex: -1,
    segmentIndex: -1,
    dayKey: shanghaiDayKey(timeMs),
    progressInTrip: 0,
  };
  if (timeline.segments.length === 0) return empty;
  const clamped = clamp(timeMs, timeline.startMs, timeline.endMs);
  const segmentIndex = findSegmentIndex(timeline.segments, clamped);
  const segment = timeline.segments[segmentIndex];
  if (!segment) return empty;
  const point = pointOnSegment(segment, clamped);
  const trip = timeline.trips[segment.tripIndex];
  const span = trip ? Math.max(1, trip.endMs - trip.startMs) : 1;
  const progressInTrip = trip ? clamp((clamped - trip.startMs) / span, 0, 1) : 0;
  let phase: TPlaybackPhase = 'driving';
  if (clamped >= timeline.endMs) phase = 'done';
  else if (segment.kind === 'hole') phase = 'gap-hole';
  else if (segment.kind === 'park') phase = 'parked';
  const durationSec = (segment.endMs - segment.startMs) / 1000;
  const speedKmh = segment.kind === 'drive' && durationSec > 0 ? (segment.distanceM / durationSec) * 3.6 : 0;
  return {
    timeMs: clamped,
    lng: point.lng,
    lat: point.lat,
    bearing: segment.bearing,
    speedKmh,
    phase,
    tripId: segment.tripId,
    tripIndex: segment.tripIndex,
    segmentIndex,
    dayKey: shanghaiDayKey(clamped),
    progressInTrip,
  };
}

export function advanceSimTime(options: IAdvanceOptions): IAdvanceResult {
  const { timeline, compressParking } = options;
  let timeMs = options.timeMs;
  let wallLeft = Math.max(0, options.wallDtMs);
  let lapse = false;
  if (timeline.segments.length === 0) return { timeMs, lapse: false };
  const end = timeline.endMs;
  let guard = 0;
  while (wallLeft > 0.0001 && timeMs < end && guard < 10_000) {
    guard += 1;
    const index = findSegmentIndex(timeline.segments, timeMs);
    const segment = timeline.segments[index];
    if (!segment) break;
    const scale = segmentScale(segment, options.driveScale, compressParking);
    const target = segment.endMs;
    const dt = target - timeMs;
    if (dt <= 0) {
      if (index >= timeline.segments.length - 1) break;
      timeMs = segment.endMs;
      continue;
    }
    const wallNeed = dt / scale;
    const compressed = segment.kind !== 'drive' && compressParking && scale > options.driveScale;
    if (compressed) lapse = true;
    if (wallNeed > wallLeft) {
      timeMs += wallLeft * scale;
      wallLeft = 0;
    } else {
      timeMs = target;
      wallLeft -= wallNeed;
    }
  }
  return { timeMs: Math.min(timeMs, end), lapse };
}

export function odometerMeters(timeline: ITimeline, timeMs: number): number {
  let sum = 0;
  for (const segment of timeline.segments) {
    if (segment.kind !== 'drive') {
      if (segment.startMs >= timeMs) break;
      continue;
    }
    if (segment.endMs <= timeMs) {
      sum += segment.distanceM;
      continue;
    }
    if (segment.startMs < timeMs && segment.endMs > segment.startMs) {
      const fraction = clamp((timeMs - segment.startMs) / (segment.endMs - segment.startMs), 0, 1);
      sum += segment.distanceM * fraction;
    }
    break;
  }
  return sum;
}

export function tripDriveStats(timeline: ITimeline, tripIndex: number): { distanceM: number; durationSec: number } {
  let distanceM = 0;
  let durationMs = 0;
  for (const segment of timeline.segments) {
    if (segment.tripIndex !== tripIndex || segment.kind !== 'drive') continue;
    distanceM += segment.distanceM;
    durationMs += segment.endMs - segment.startMs;
  }
  return { distanceM, durationSec: durationMs / 1000 };
}

export function tripSpeedSeries(timeline: ITimeline, tripIndex: number): ISpeedPoint[] {
  const points: ISpeedPoint[] = [];
  for (const segment of timeline.segments) {
    if (segment.tripIndex !== tripIndex || segment.kind !== 'drive') continue;
    const durationSec = (segment.endMs - segment.startMs) / 1000;
    const speed = durationSec > 0 ? (segment.distanceM / durationSec) * 3.6 : 0;
    points.push({ t: segment.startMs, v: speed }, { t: segment.endMs, v: speed });
  }
  return points;
}

export function trailSnapshot(timeline: ITimeline, timeMs: number, cache?: ITrailCache): ITrailSnapshot {
  const todayKey = shanghaiDayKey(timeMs);
  const segments = timeline.segments;
  const today: [number, number][] = [];
  const todayHoles: [number, number][][] = [];
  if (segments.length === 0) {
    return { today, ghost: cache?.ghost ?? [], holes: cache?.holes ?? [] };
  }
  const current = findSegmentIndex(segments, timeMs);
  if (current < 0) {
    return { today, ghost: cache?.ghost ?? [], holes: cache?.holes ?? [] };
  }
  let todayStart = current;
  while (todayStart > 0 && segments[todayStart - 1].dayKey === todayKey) todayStart -= 1;
  const spanning = segments[current].dayKey !== todayKey;
  if (spanning) todayStart = current + 1;

  let ghost: [number, number][];
  let priorHoles: [number, number][][];
  if (!spanning && cache && cache.dayKey === todayKey) {
    ghost = cache.ghost;
    priorHoles = cache.holes;
  } else {
    ghost = [];
    priorHoles = [];
    let ghostCursor: [number, number] | undefined;
    const pushGhost = (point: [number, number]) => {
      if (!ghostCursor || distanceMeters(ghostCursor[0], ghostCursor[1], point[0], point[1]) >= 80) {
        ghost.push(point);
        ghostCursor = point;
      }
    };
    for (let index = 0; index < todayStart; index += 1) {
      const segment = segments[index];
      const end = Math.min(segment.endMs, timeMs);
      const endPoint = pointOnSegment(segment, end);
      if (segment.kind === 'hole') {
        priorHoles.push([
          [segment.aLng, segment.aLat],
          [endPoint.lng, endPoint.lat],
        ]);
        continue;
      }
      if (segment.kind !== 'drive') continue;
      pushGhost([segment.aLng, segment.aLat]);
      pushGhost([endPoint.lng, endPoint.lat]);
    }
    if (!spanning && cache) {
      cache.dayKey = todayKey;
      cache.ghost = ghost;
      cache.holes = priorHoles;
    }
  }

  for (let index = todayStart; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment.startMs > timeMs) break;
    if (segment.dayKey !== todayKey) continue;
    const end = Math.min(segment.endMs, timeMs);
    const endPoint = pointOnSegment(segment, end);
    if (segment.kind === 'hole') {
      todayHoles.push([
        [segment.aLng, segment.aLat],
        [endPoint.lng, endPoint.lat],
      ]);
      continue;
    }
    if (segment.kind !== 'drive') continue;
    if (today.length === 0) today.push([segment.aLng, segment.aLat]);
    today.push([endPoint.lng, endPoint.lat]);
  }

  return { today, ghost, holes: priorHoles.concat(todayHoles) };
}

export function timelineBounds(timeline: ITimeline): ILngLatBounds | undefined {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const trip of timeline.trips) {
    for (const point of trip.points) {
      west = Math.min(west, point.lng);
      east = Math.max(east, point.lng);
      south = Math.min(south, point.lat);
      north = Math.max(north, point.lat);
    }
  }
  if (!Number.isFinite(west)) return undefined;
  if (east - west < 0.02) {
    west -= 0.01;
    east += 0.01;
  }
  if (north - south < 0.02) {
    south -= 0.01;
    north += 0.01;
  }
  return { west, south, east, north };
}
