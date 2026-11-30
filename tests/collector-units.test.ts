import { describe, expect, it } from 'vitest';
import { metersToKm, millisToSeconds } from '../src/domains/trip/units';
import { DISPLAY_TIME_ZONE, toLocalDateTime } from '../src/platform/time';

describe('collector unit helpers', () => {
  it('converts metres to kilometres', () => {
    expect(metersToKm(24025)).toBe(24.025);
    expect(metersToKm(undefined)).toBeUndefined();
  });

  it('converts milliseconds to seconds', () => {
    expect(millisToSeconds(2911695)).toBe(2911.695);
    expect(millisToSeconds(undefined)).toBeUndefined();
  });

  it('renders UTC timestamps in Asia/Shanghai display time', () => {
    expect(DISPLAY_TIME_ZONE).toBe('Asia/Shanghai');
    expect(toLocalDateTime('2025-04-08T03:49:36.000Z')).toBe('2025-04-08T11:49:36');
    expect(toLocalDateTime(undefined)).toBeUndefined();
  });
});