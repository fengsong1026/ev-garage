import { describe, expect, it } from 'vitest';
import { bearingDegrees, destination, distanceMeters } from './geo';

describe('geo', () => {
  it('measures about 111 km per degree of latitude', () => {
    const distance = distanceMeters(0, 0, 0, 1);
    expect(distance).toBeGreaterThan(110_000);
    expect(distance).toBeLessThan(112_000);
  });

  it('points north and east', () => {
    expect(bearingDegrees(0, 0, 0, 1)).toBeCloseTo(0, 5);
    expect(bearingDegrees(0, 0, 1, 0)).toBeCloseTo(90, 5);
  });

  it('moves a short step north', () => {
    const next = destination(0, 0, 0, 1_000);
    expect(next.lat).toBeGreaterThan(0);
    expect(Math.abs(next.lng)).toBeLessThan(1e-6);
    expect(distanceMeters(0, 0, next.lng, next.lat)).toBeCloseTo(1_000, -1);
  });
});
