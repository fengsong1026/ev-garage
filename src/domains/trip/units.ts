export function metersToKm(meters: number | undefined): number | undefined {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return undefined;
  return meters / 1000;
}

export function millisToSeconds(milliseconds: number | undefined): number | undefined {
  if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) return undefined;
  return milliseconds / 1000;
}
