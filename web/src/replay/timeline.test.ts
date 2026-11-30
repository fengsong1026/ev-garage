import { describe, expect, it } from 'vitest';
import type { ITripInput } from './types';
import {
  advanceSimTime,
  buildTimeline,
  createTrailCache,
  odometerMeters,
  parseTrackTime,
  resolvePointTimes,
  sampleAt,
  trailSnapshot,
} from './timeline';

function trip(partial: ITripInput): ITripInput {
  return partial;
}

describe('parseTrackTime', () => {
  const start = Date.parse('2025-04-08T00:00:00+08:00');

  it('reads compact Shanghai timestamps', () => {
    expect(parseTrackTime('20250408080000', start)).toBe(Date.parse('2025-04-08T08:00:00+08:00'));
  });

  it('reads epoch milliseconds and second offsets', () => {
    expect(parseTrackTime('1712534400000', start)).toBe(1_712_534_400_000);
    expect(parseTrackTime('30', start)).toBe(start + 30_000);
  });

  it('rejects values that are not a time', () => {
    expect(parseTrackTime('nope', start)).toBeUndefined();
    expect(parseTrackTime('', start)).toBeUndefined();
  });
});

describe('resolvePointTimes', () => {
  it('spaces points evenly when every timestamp fails', () => {
    const points = resolvePointTimes(
      [
        { times: 'nope', lng: 0, lat: 0 },
        { times: 'nope', lng: 0, lat: 1 },
        { times: 'nope', lng: 0, lat: 2 },
      ],
      1_000,
      5_000,
    );
    expect(points.map((point) => point.t)).toEqual([1_000, 3_000, 5_000]);
    expect(points.map((point) => point.lat)).toEqual([0, 1, 2]);
  });

  it('drops coordinates outside the valid range', () => {
    const points = resolvePointTimes(
      [
        { times: '1712534400000', lng: 999, lat: 0 },
        { times: '1712534401000', lng: 1, lat: 2 },
      ],
      1_712_534_400_000,
      1_712_534_402_000,
    );
    expect(points).toHaveLength(1);
    expect(points[0]?.lng).toBe(1);
  });
});

describe('buildTimeline', () => {
  const drive = trip({
    tripId: 'a',
    startMs: 0,
    endMs: 60_000,
    points: [
      { t: 0, lng: 0, lat: 0 },
      { t: 60_000, lng: 0, lat: 0.009 },
    ],
  });

  it('interpolates a short drive and reports the inferred speed', () => {
    const timeline = buildTimeline([drive]);
    expect(timeline.segments[0]?.kind).toBe('drive');
    const sample = sampleAt(timeline, 30_000);
    expect(sample.phase).toBe('driving');
    expect(sample.lat).toBeCloseTo(0.0045, 4);
    expect(sample.bearing).toBeCloseTo(0, 4);
    expect(sample.speedKmh).toBeGreaterThan(55);
    expect(sample.speedKmh).toBeLessThan(65);
    expect(odometerMeters(timeline, 60_000)).toBeGreaterThan(900);
    expect(odometerMeters(timeline, 60_000)).toBeLessThan(1_200);
  });

  it('marks a long spatial gap as a hole and a long stop as parked', () => {
    const hole = buildTimeline([
      trip({
        tripId: 'hole',
        startMs: 0,
        endMs: 5 * 60_000,
        points: [
          { t: 0, lng: 0, lat: 0 },
          { t: 5 * 60_000, lng: 0, lat: 0.05 },
        ],
      }),
    ]);
    expect(hole.segments[0]?.kind).toBe('hole');

    const parked = buildTimeline([
      trip({
        tripId: 'stop',
        startMs: 0,
        endMs: 20 * 60_000,
        points: [
          { t: 0, lng: 0, lat: 0 },
          { t: 20 * 60_000, lng: 0, lat: 0.00001 },
        ],
      }),
    ]);
    expect(parked.segments[0]?.kind).toBe('park');
  });

  it('compresses a long stay between trips into about 1.5 seconds', () => {
    const timeline = buildTimeline([
      drive,
      trip({
        tripId: 'b',
        startMs: 60_000 + 2 * 3_600_000,
        endMs: 60_000 + 2 * 3_600_000 + 60_000,
        points: [
          { t: 60_000 + 2 * 3_600_000, lng: 0, lat: 0.009 },
          { t: 60_000 + 2 * 3_600_000 + 60_000, lng: 0, lat: 0.018 },
        ],
      }),
    ]);
    expect(timeline.segments.map((segment) => segment.kind)).toEqual(['drive', 'park', 'drive']);
    const compressed = advanceSimTime({
      timeline,
      timeMs: 60_000,
      wallDtMs: 1_000,
      driveScale: 120,
      compressParking: true,
    });
    const realtime = advanceSimTime({
      timeline,
      timeMs: 60_000,
      wallDtMs: 1_000,
      driveScale: 120,
      compressParking: false,
    });
    expect(compressed.lapse).toBe(true);
    expect(compressed.timeMs - 60_000).toBeCloseTo(4_800_000, -3);
    expect(realtime.timeMs - 60_000).toBeCloseTo(120_000, -2);
    expect(realtime.lapse).toBe(false);
  });

  it('does not play past the last point', () => {
    const timeline = buildTimeline([drive]);
    const result = advanceSimTime({
      timeline,
      timeMs: 50_000,
      wallDtMs: 10_000,
      driveScale: 120,
      compressParking: true,
    });
    expect(result.timeMs).toBe(60_000);
    expect(sampleAt(timeline, result.timeMs).phase).toBe('done');
  });

  it('reuses the trail ghost cache without changing the snapshot', () => {
    const day1 = Date.parse('2025-04-08T08:00:00+08:00');
    const day2 = Date.parse('2025-04-09T08:00:00+08:00');
    const line = (start: number, lng: number) =>
      Array.from({ length: 11 }, (_, index) => ({
        t: start + index * 60_000,
        lng: lng + index * 0.001,
        lat: 30,
      }));
    const timeline = buildTimeline([
      trip({
        tripId: 'day-1',
        startMs: day1,
        endMs: day1 + 10 * 60_000,
        points: line(day1, 120),
      }),
      trip({
        tripId: 'day-2',
        startMs: day2,
        endMs: day2 + 10 * 60_000,
        points: line(day2, 120.02),
      }),
    ]);
    const times = [day1 + 3 * 60_000, day1 + 8 * 60_000, day2 + 3 * 60_000, day2 + 8 * 60_000];
    const cache = createTrailCache();
    for (const timeMs of times) {
      expect(trailSnapshot(timeline, timeMs, cache)).toEqual(trailSnapshot(timeline, timeMs));
    }
    const lateDay2 = trailSnapshot(timeline, day2 + 8 * 60_000, cache);
    const earlyDay2 = trailSnapshot(timeline, day2 + 3 * 60_000, cache);
    expect(lateDay2.ghost.length).toBeGreaterThan(0);
    expect(lateDay2.today.length).toBeGreaterThan(earlyDay2.today.length);
    expect(earlyDay2.ghost).toEqual(lateDay2.ghost);
  });
});
