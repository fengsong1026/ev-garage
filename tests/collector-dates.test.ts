import { describe, expect, it } from 'vitest';
import {
  addDays,
  detectBeginDateFormat,
  formatBeginDate,
  formatMonthKey,
  monthsBetween,
  normalizeDayStr,
} from '../src/domains/trip/dates';

describe('collector date helpers', () => {
  it('detects and formats the observed compact beginDate format', () => {
    expect(detectBeginDateFormat('20251127')).toBe('compact');
    expect(formatBeginDate('2025-04-08', 'compact')).toBe('20250408');
    expect(formatBeginDate('2025-04-08', 'iso')).toBe('2025-04-08');
  });

  it('normalises dayStr values to ISO dates', () => {
    expect(normalizeDayStr('20251123')).toBe('2025-11-23');
    expect(normalizeDayStr('2025-11-23')).toBe('2025-11-23');
    expect(normalizeDayStr('nope')).toBeNull();
  });

  it('walks days across month boundaries', () => {
    expect(addDays('2025-04-08', -1)).toBe('2025-04-07');
    expect(addDays('2025-11-30', 1)).toBe('2025-12-01');
  });

  it('lists inclusive months and month keys', () => {
    expect(monthsBetween('2025-04-08', '2025-11-27')).toEqual([
      '2025-04',
      '2025-05',
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
    ]);
    expect(formatMonthKey('2025-10')).toBe('202510');
  });
});