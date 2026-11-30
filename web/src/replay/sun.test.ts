import { describe, expect, it } from 'vitest';
import { dayPhase, sunPosition } from './sun';

describe('sunPosition', () => {
  it('puts the sun high at equatorial noon near the March equinox', () => {
    const sun = sunPosition(Date.parse('2026-03-20T12:00:00Z'), 0, 0);
    expect(sun.elevation).toBeGreaterThan(70);
    expect(sun.azimuth).toBeGreaterThanOrEqual(0);
    expect(sun.azimuth).toBeLessThan(360);
  });

  it('puts the sun below the horizon at equatorial midnight', () => {
    const sun = sunPosition(Date.parse('2026-03-20T00:00:00Z'), 0, 0);
    expect(sun.elevation).toBeLessThan(0);
  });

  it('puts the sun overhead at the tropic on the June solstice', () => {
    const sun = sunPosition(Date.parse('2026-06-21T12:00:00Z'), 23.44, 0);
    expect(sun.elevation).toBeGreaterThan(80);
  });
});

describe('dayPhase', () => {
  it('splits night, twilight, and day around the horizon', () => {
    expect(dayPhase(-7)).toBe('night');
    expect(dayPhase(0)).toBe('twilight');
    expect(dayPhase(7)).toBe('day');
  });
});
