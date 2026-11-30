import type { TDayPhase } from './types';

export interface ISunPosition {
  /** Degrees above the horizon. Negative means below. */
  elevation: number;
  /** Compass bearing of the sun: 0 = north, clockwise. */
  azimuth: number;
}

const DAY_MS = 86_400_000;
const J1970 = 2_440_588;
const J2000 = 2_451_545;
const OBLIQUITY = (Math.PI / 180) * 23.4397;
const RAD = Math.PI / 180;

function toDays(ms: number): number {
  return ms / DAY_MS - 0.5 + J1970 - J2000;
}

function rightAscension(eclipticLon: number, eclipticLat: number): number {
  return Math.atan2(
    Math.sin(eclipticLon) * Math.cos(OBLIQUITY) - Math.tan(eclipticLat) * Math.sin(OBLIQUITY),
    Math.cos(eclipticLon),
  );
}

function declination(eclipticLon: number, eclipticLat: number): number {
  return Math.asin(
    Math.sin(eclipticLat) * Math.cos(OBLIQUITY) +
      Math.cos(eclipticLat) * Math.sin(OBLIQUITY) * Math.sin(eclipticLon),
  );
}

function sunCoords(days: number): { dec: number; ra: number } {
  const anomaly = RAD * (357.5291 + 0.98560028 * days);
  const equation =
    RAD * (1.9148 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly) + 0.0003 * Math.sin(3 * anomaly));
  const longitude = anomaly + equation + RAD * 102.9372 + Math.PI;
  return { dec: declination(longitude, 0), ra: rightAscension(longitude, 0) };
}

/** Solar position from the suncalc / NOAA approximation. No network. */
export function sunPosition(timeMs: number, lat: number, lng: number): ISunPosition {
  const lw = RAD * -lng;
  const phi = RAD * lat;
  const days = toDays(timeMs);
  const coords = sunCoords(days);
  const hourAngle = RAD * (280.16 + 360.9856235 * days) - lw - coords.ra;
  const elevation =
    (Math.asin(Math.sin(phi) * Math.sin(coords.dec) + Math.cos(phi) * Math.cos(coords.dec) * Math.cos(hourAngle)) *
      180) /
    Math.PI;
  const azFromSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(coords.dec) * Math.cos(phi),
  );
  const azimuth = (180 + (azFromSouth * 180) / Math.PI + 360) % 360;
  return { elevation, azimuth };
}

export function dayPhase(elevation: number): TDayPhase {
  if (elevation < -6) return 'night';
  if (elevation < 6) return 'twilight';
  return 'day';
}
