import { clamp, shortestAngleDelta } from './geo';
import { formatDuration, formatKm, formatShanghai } from './format';
import { createMapScene, type IMapScene } from './map-scene';
import { createDriveAudio, type IDriveAudio } from './audio';
import { convertLngLat } from './coords';
import { dayPhase, sunPosition } from './sun';
import {
  advanceSimTime,
  buildTimeline,
  odometerMeters,
  sampleAt,
  timelineBounds,
  trailSnapshot,
  tripDriveStats,
  tripSpeedSeries,
  createTrailCache,
  type ISpeedPoint,
  type ITimeline,
  type ITrailCache,
} from './timeline';
import type { ITripInput, TBasemap, TCoordMode, TDayPhase, TFollowMode, TIndicator, TPlaybackPhase } from './types';

const SCALES = [30, 120, 600, 3600] as const;
const WHEEL_RADIUS_M = 0.36;
const TAU = Math.PI * 2;
const PUBLISH_INTERVAL_MS = 100;

/** Build the trip inputs in the frame the active basemap expects, leaving the exported files untouched. */
function tripsInFrame(trips: ITripInput[], mode: TCoordMode): ITripInput[] {
  if (mode === 'raw') return trips;
  return trips.map((trip) => ({
    ...trip,
    points: trip.points.map((point) => {
      const [lng, lat] = convertLngLat(mode, point.lng, point.lat);
      return { ...point, lng, lat };
    }),
  }));
}

export interface ISubtitle {
  tripId: string;
  title: string;
  route: string;
}

export interface IReplayView {
  timeMs: number;
  speedKmh: number;
  odometerKm: number;
  phase: TPlaybackPhase;
  dayPhase: TDayPhase;
  lapse: boolean;
  ended: boolean;
  playing: boolean;
  tripIndex: number;
  tripId?: string;
  clock: ReturnType<typeof formatShanghai>;
  subtitle: ISubtitle | null;
  spark: ISpeedPoint[];
  scale: number;
  compress: boolean;
}

export interface IReplaySession {
  destroy(): void;
  toggle(): void;
  setPlaying(on: boolean): void;
  seek(ms: number): void;
  setScale(scale: number): void;
  stepScale(direction: 1 | -1): void;
  setCompress(on: boolean): void;
  zoomBy(delta: number): void;
  setBasemap(mode: TBasemap): void;
  setCoordMode(mode: TCoordMode): void;
  setFollow(mode: TFollowMode): void;
  setSound(on: boolean): void;
  setModel(url: string | null): void;
}

export function createReplaySession(options: {
  container: HTMLElement;
  trips: ITripInput[];
  basemap: TBasemap;
  coordMode: TCoordMode;
  modelUrl: string | null;
  onView: (view: IReplayView) => void;
  onFollow: (mode: TFollowMode) => void;
}): IReplaySession {
  const sourceTrips = options.trips;
  const audio: IDriveAudio = createDriveAudio();
  let coordMode: TCoordMode = options.coordMode;
  let baseTrips: ITripInput[] = tripsInFrame(sourceTrips, coordMode);
  let timeline: ITimeline = buildTimeline(baseTrips);
  let simTime = timeline.startMs;
  const scene: IMapScene = createMapScene(options.container, options.basemap, options.onFollow);
  let lastPublishAt = 0;
  let publishDirty = true;
  let playing = false;
  let introDone = false;
  let driveScale: number = 120;
  let compress = true;
  let sound = false;
  let follow: TFollowMode = 'north';
  let ended = false;
  let lapse = false;
  let destroyed = false;
  let trailDirty = true;
  let lastSegment = -1;
  let lastDay = '';
  let lastTrip = -2;
  let subtitle: ISubtitle | null = null;
  let subtitleUntil = 0;
  let spark: ISpeedPoint[] = [];
  let sparkTrip = -1;
  let steer = 0;
  let indicator: TIndicator = 0;
  let indicatorUntil = 0;
  let brakeUntil = 0;
  let prevSpeed = 0;
  let displaySpeed = 0;
  let speedDirty = true;
  let prevPhase: TPlaybackPhase = 'parked';
  let prevBearing = 0;
  let displayBearing = 0;
  let displayBearingTrip = -2;
  let displayBearingReady = false;
  let wheelSpin = 0;
  let drivenMeters = 0;
  let prevSim = simTime;
  let trailCache: ITrailCache = createTrailCache();
  let lastFrame = performance.now();
  let smoothWallDt = 1000 / 60;
  let raf = 0;

  console.log('[replay] 开始模拟', { trips: timeline.trips.length, segments: timeline.segments.length });

  function rebuildTimeline(): void {
    timeline = buildTimeline(baseTrips);
    simTime = clamp(simTime, timeline.startMs, timeline.endMs);
    ended = simTime >= timeline.endMs;
    lastSegment = -1;
    lastDay = '';
    sparkTrip = -1;
    spark = [];
    prevSim = simTime;
    trailCache = createTrailCache();
    trailDirty = true;
    speedDirty = true;
    publishDirty = true;
  }

  function subtitleFor(tripIndex: number): ISubtitle | null {
    const trip = timeline.trips[tripIndex];
    if (!trip) return null;
    const stats = tripDriveStats(timeline, tripIndex);
    const km = trip.mileageKm ?? stats.distanceM / 1000;
    const seconds = trip.durationSec ?? stats.durationSec;
    const avg = stats.durationSec > 0 ? stats.distanceM / 1000 / (stats.durationSec / 3600) : 0;
    const route = [trip.startLocation, trip.endLocation].filter((item): item is string => Boolean(item)).join(' → ');
    return {
      tripId: trip.tripId,
      title: `${formatKm(km)} km · ${formatDuration(seconds)} · 轨迹均速 ${Math.round(avg)} km/h`,
      route,
    };
  }

  function publish(now: number): void {
    const sample = sampleAt(timeline, simTime);
    if (sample.tripIndex !== sparkTrip) {
      sparkTrip = sample.tripIndex;
      spark = tripSpeedSeries(timeline, sample.tripIndex);
    }
    if (sample.tripIndex !== lastTrip && sample.phase !== 'parked' && sample.phase !== 'done') {
      subtitle = subtitleFor(sample.tripIndex);
      subtitleUntil = now + 6500;
    }
    lastTrip = sample.tripIndex;
    if (subtitle && now > subtitleUntil) subtitle = null;
    if (speedDirty) {
      displaySpeed = sample.speedKmh;
      speedDirty = false;
    } else {
      displaySpeed += (sample.speedKmh - displaySpeed) * 0.4;
    }
    const sun = sunPosition(sample.timeMs, sample.lat, sample.lng);
    options.onView({
      timeMs: sample.timeMs,
      speedKmh: displaySpeed,
      odometerKm: drivenMeters / 1000,
      phase: sample.phase,
      dayPhase: dayPhase(sun.elevation),
      lapse,
      ended,
      playing,
      tripIndex: sample.tripIndex,
      tripId: sample.tripId,
      clock: formatShanghai(sample.timeMs),
      subtitle,
      spark,
      scale: driveScale,
      compress,
    });
  }

  function frame(now: number): void {
    if (destroyed) return;
    const wallDt = Math.min(100, Math.max(0, now - lastFrame));
    lastFrame = now;
    smoothWallDt = smoothWallDt * 0.82 + wallDt * 0.18;
    if (playing && introDone) {
      const next = advanceSimTime({
        timeline,
        timeMs: simTime,
        wallDtMs: smoothWallDt,
        driveScale,
        compressParking: compress,
      });
      simTime = next.timeMs;
      lapse = next.lapse;
      if (simTime >= timeline.endMs) {
        playing = false;
        ended = true;
        lapse = false;
      }
    } else {
      lapse = false;
    }

    const sample = sampleAt(timeline, simTime);
    if (!displayBearingReady || sample.tripIndex !== displayBearingTrip || sample.phase !== 'driving') {
      displayBearing = sample.bearing;
      displayBearingTrip = sample.tripIndex;
      displayBearingReady = true;
    } else {
      const rate = clamp(driveScale / 6, 12, 240);
      displayBearing +=
        shortestAngleDelta(displayBearing, sample.bearing) * (1 - Math.exp(-rate * (smoothWallDt / 1000)));
    }
    const sun = sunPosition(sample.timeMs, sample.lat, sample.lng);
    const bearingDelta = shortestAngleDelta(prevBearing, sample.bearing);
    steer += (clamp(bearingDelta / 28, -0.45, 0.45) - steer) * 0.35;
    if (Math.abs(bearingDelta) > 8) {
      indicator = bearingDelta > 0 ? 1 : -1;
      indicatorUntil = now + 700;
    }
    if ((prevPhase === 'driving' && sample.phase !== 'driving') || sample.speedKmh < prevSpeed - 15) {
      brakeUntil = now + 500;
    }
    const activeIndicator: TIndicator = now < indicatorUntil ? indicator : 0;
    if (trailDirty) drivenMeters = odometerMeters(timeline, sample.timeMs);
    else if (sample.phase === 'driving') {
      const simDt = Math.max(0, (sample.timeMs - prevSim) / 1000);
      drivenMeters += (sample.speedKmh / 3.6) * simDt;
    }
    wheelSpin = (drivenMeters / WHEEL_RADIUS_M) % TAU;
    const trail =
      trailDirty || sample.segmentIndex !== lastSegment || sample.dayKey !== lastDay
        ? trailSnapshot(timeline, sample.timeMs, trailCache)
        : null;
    trailDirty = false;
    lastSegment = sample.segmentIndex;
    lastDay = sample.dayKey;
    scene.sync({
      lng: sample.lng,
      lat: sample.lat,
      bearing: displayBearing,
      speedKmh: sample.speedKmh,
      dayPhase: dayPhase(sun.elevation),
      sun,
      follow,
      phase: sample.phase,
      trail,
      dtSec: smoothWallDt / 1000,
      scale: driveScale,
      pose: {
        lng: sample.lng,
        lat: sample.lat,
        bearing: displayBearing,
        wheelSpin,
        steer,
        headlight: sun.elevation < -6 ? 1 : sun.elevation < 6 ? 0.7 : 0.08,
        brake: now < brakeUntil ? 1 : 0,
        indicator: activeIndicator,
      },
    });
    audio.setDriving(sample.speedKmh, playing && sample.phase === 'driving');
    prevBearing = sample.bearing;
    prevSpeed = sample.speedKmh;
    prevPhase = sample.phase;
    prevSim = sample.timeMs;
    if (publishDirty || now - lastPublishAt >= PUBLISH_INTERVAL_MS) {
      lastPublishAt = now;
      publishDirty = false;
      publish(now);
    }
    raf = requestAnimationFrame(frame);
  }

  void scene.ready.then(async () => {
    if (destroyed) return;
    if (options.modelUrl) await scene.setModel(options.modelUrl);
    const first = sampleAt(timeline, timeline.startMs);
    await scene.playIntro({ lng: first.lng, lat: first.lat, bearing: first.bearing }, timelineBounds(timeline));
    if (destroyed) return;
    introDone = true;
    playing = true;
    ended = false;
    lastFrame = performance.now();
    publishDirty = true;
  });

  raf = requestAnimationFrame(frame);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      audio.close();
      scene.destroy();
    },
    toggle() {
      publishDirty = true;
      if (!introDone) {
        scene.skipIntro();
        introDone = true;
        playing = true;
        ended = false;
        return;
      }
      if (ended && !playing) {
        simTime = timeline.startMs;
        trailDirty = true;
        ended = false;
        playing = true;
        return;
      }
      playing = !playing;
    },
    setPlaying(on) {
      publishDirty = true;
      if (!introDone && on) {
        scene.skipIntro();
        introDone = true;
      }
      playing = on;
      if (on && simTime >= timeline.endMs) {
        simTime = timeline.startMs;
        trailDirty = true;
      }
      ended = !on && simTime >= timeline.endMs;
    },
    seek(ms) {
      simTime = clamp(ms, timeline.startMs, timeline.endMs);
      ended = simTime >= timeline.endMs;
      trailDirty = true;
      lapse = false;
      speedDirty = true;
      publishDirty = true;
    },
    setScale(scale) {
      driveScale = scale;
      publishDirty = true;
    },
    stepScale(direction) {
      const index = SCALES.findIndex((item) => item === driveScale);
      const next = SCALES[clamp(index + direction, 0, SCALES.length - 1)];
      if (next) driveScale = next;
      publishDirty = true;
    },
    setCompress(on) {
      compress = on;
      publishDirty = true;
    },
    zoomBy(delta) {
      scene.zoomBy(delta);
    },
    setBasemap(mode) {
      scene.setBasemap(mode);
    },
    setCoordMode(mode) {
      if (mode === coordMode) return;
      coordMode = mode;
      baseTrips = tripsInFrame(sourceTrips, coordMode);
      rebuildTimeline();
    },
    setFollow(mode) {
      follow = mode;
      scene.setFollow(mode);
    },
    setSound(on) {
      sound = on;
      audio.setEnabled(sound);
    },
    setModel(url) {
      void scene.setModel(url);
    },
  };
}
