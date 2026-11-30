import { describe, expect, it } from 'vitest';
import type { IAmapNamespace } from './amap-types';
import { distanceMeters } from './geo';
import {
  buildTimedRoute,
  chunkRoutePoints,
  dedupeRoutePoints,
  planTripRoute,
  routeCacheKey,
  type IRoutePoint,
} from './route-planner';

function point(t: number, lng: number, lat: number): IRoutePoint {
  return { t, lng, lat };
}

describe('route planner', () => {
  it('chunks a trip into overlapping 18-point requests', () => {
    const points = Array.from({ length: 40 }, (_, index) => point(index * 1000, 120 + index * 0.001, 30));
    const chunks = chunkRoutePoints(points);
    expect(chunks.length).toBe(3);
    expect(chunks[0]).toHaveLength(18);
    expect(chunks[1]).toHaveLength(18);
    expect(chunks[2].length).toBeLessThanOrEqual(18);
    for (let index = 1; index < chunks.length; index += 1) {
      expect(chunks[index][0]).toEqual(chunks[index - 1][chunks[index - 1].length - 1]);
    }
    expect(chunks[0][0]).toEqual(points[0]);
    expect(chunks[chunks.length - 1][chunks[chunks.length - 1].length - 1]).toEqual(points[points.length - 1]);
  });

  it('drops stationary duplicate points but keeps the final timestamp', () => {
    const points = [point(0, 120, 30), point(1000, 120 + 0.000001, 30), point(2000, 120.001, 30)];
    const out = dedupeRoutePoints(points);
    expect(out.length).toBe(2);
    expect(out[1]).toEqual(points[2]);
  });

  it('maps timestamps onto road corners instead of straight chords', () => {
    const raw = [point(0, 120, 30), point(10_000, 120.001, 30), point(20_000, 120.001, 30.001)];
    const road = [
      { lng: 120, lat: 30 },
      { lng: 120.001, lat: 30 },
      { lng: 120.001, lat: 30.001 },
    ];
    const timed = buildTimedRoute(raw, road);
    expect(timed).not.toBeNull();
    if (!timed) return;
    expect(timed).toHaveLength(3);
    expect(timed[0].t).toBe(0);
    expect(timed[timed.length - 1].t).toBe(20_000);
    expect(timed[1].lng).toBeCloseTo(120.001, 6);
    expect(timed[1].lat).toBeCloseTo(30, 6);
    for (let index = 1; index < timed.length; index += 1) {
      expect(timed[index].t).toBeGreaterThanOrEqual(timed[index - 1].t);
    }
  });

  it('rejects a planned route that is wildly longer than the raw trace', () => {
    const raw = [point(0, 120, 30), point(1000, 120.001, 30)];
    const road = [
      { lng: 120, lat: 30 },
      { lng: 120, lat: 31 },
      { lng: 120.001, lat: 31 },
      { lng: 120.001, lat: 30 },
    ];
    expect(buildTimedRoute(raw, road)).toBeNull();
  });

  it('keeps cache keys separate per coordinate frame', () => {
    expect(routeCacheKey('trip-1', 'raw')).not.toBe(routeCacheKey('trip-1', 'wgs-to-gcj'));
    expect(distanceMeters(120, 30, 120.001, 30)).toBeGreaterThan(0);
  });

  it('plans a long trip through AMap.Driving and stitches chunks', async () => {
    const calls: Array<{ waypoints: number }> = [];
    class FakeDriving {
      search(
        origin: [number, number],
        destination: [number, number],
        options: { waypoints?: Array<[number, number]> },
        callback: (status: string, result: unknown) => void,
      ): void {
        calls.push({ waypoints: options.waypoints?.length ?? 0 });
        setTimeout(() => callback('complete', { routes: [{ steps: [{ path: [origin, destination] }] }] }), 0);
      }
    }
    const fake = { Driving: FakeDriving } as unknown as IAmapNamespace;
    const raw = Array.from({ length: 40 }, (_, index) => point(index * 1000, 120 + index * 0.0001, 30));
    const plan = await planTripRoute(fake, raw);
    expect(calls.length).toBe(3);
    expect(calls[1].waypoints).toBe(16);
    expect(plan).not.toBeNull();
    if (!plan) return;
    expect(plan.points[0].t).toBe(0);
    expect(plan.points[plan.points.length - 1].t).toBe(39_000);
    for (let index = 1; index < plan.points.length; index += 1) {
      expect(plan.points[index].t).toBeGreaterThanOrEqual(plan.points[index - 1].t);
    }
  });
});
