import { describe, expect, it } from 'vitest';
import { convertLngLat, gcj02ToWgs84, wgs84ToGcj02 } from './coords';
import { distanceMeters } from './geo';

const WGS_LNG = 116.3974;
const WGS_LAT = 39.9093;

describe('coords', () => {
  it('leaves raw coordinates untouched', () => {
    expect(convertLngLat('raw', WGS_LNG, WGS_LAT)).toEqual([WGS_LNG, WGS_LAT]);
  });

  it('converts WGS-84 to GCJ-02 for AMap', () => {
    const [lng, lat] = convertLngLat('wgs-to-gcj', WGS_LNG, WGS_LAT);
    const offset = distanceMeters(WGS_LNG, WGS_LAT, lng, lat);
    expect(offset).toBeGreaterThan(100);
    expect(offset).toBeLessThan(1_000);
  });

  it('round-trips GCJ-02 back to WGS-84', () => {
    const [gcjLng, gcjLat] = wgs84ToGcj02(WGS_LNG, WGS_LAT);
    const [lng, lat] = gcj02ToWgs84(gcjLng, gcjLat);
    expect(lng).toBeCloseTo(WGS_LNG, 5);
    expect(lat).toBeCloseTo(WGS_LAT, 5);
  });

  it('converts GCJ-02 for the WGS-84 basemap A/B toggle', () => {
    const [gcjLng, gcjLat] = wgs84ToGcj02(WGS_LNG, WGS_LAT);
    const [lng, lat] = convertLngLat('gcj-to-wgs', gcjLng, gcjLat);
    expect(lng).toBeCloseTo(WGS_LNG, 5);
    expect(lat).toBeCloseTo(WGS_LAT, 5);
  });

  it('ignores the GCJ-02 offset outside China', () => {
    expect(convertLngLat('wgs-to-gcj', -0.1276, 51.5072)).toEqual([-0.1276, 51.5072]);
    expect(wgs84ToGcj02(-0.1276, 51.5072)).toEqual([-0.1276, 51.5072]);
  });
});
