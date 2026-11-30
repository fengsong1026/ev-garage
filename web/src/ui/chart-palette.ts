export interface IChartPalette {
  drive: string;
  driveFill: string;
  driveDim: string;
  charge: string;
  text: string;
  grid: string;
  label: string;
  cursor: string;
  bg: string;
}

function cssVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function rgba(rgb: string, alpha: number): string {
  return `rgba(${rgb}, ${alpha})`;
}

/**
 * Canvas cannot inherit CSS variables. Read the theme tokens once per theme
 * change instead of calling getComputedStyle on every animation frame.
 */
export function readChartPalette(): IChartPalette {
  const driveRgb = cssVar('--drive-rgb', '100, 227, 193');
  const chargeRgb = cssVar('--charge-rgb', '242, 166, 90');
  const textRgb = cssVar('--text-rgb', '233, 242, 243');
  const gridRgb = cssVar('--grid-rgb', '182, 201, 204');

  return {
    drive: `rgb(${driveRgb})`,
    driveFill: rgba(driveRgb, 0.14),
    driveDim: rgba(driveRgb, 0.35),
    charge: `rgb(${chargeRgb})`,
    text: rgba(textRgb, 0.9),
    grid: rgba(gridRgb, 0.14),
    label: rgba(gridRgb, 0.72),
    cursor: rgba(textRgb, 0.92),
    bg: cssVar('--bg', '#080d10'),
  };
}