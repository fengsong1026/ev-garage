import { describe, expect, it } from 'vitest';
import { buildDriveCalendar, summarizeCharges, summarizeTrips } from './summary';

describe('summarizeTrips', () => {
  it('handles an empty list', () => {
    const summary = summarizeTrips([]);
    expect(summary.count).toBe(0);
    expect(summary.totalKm).toBe(0);
    expect(summary.avgKm).toBe(0);
    expect(summary.months).toEqual([]);
    expect(summary.days).toEqual([]);
  });

  it('skips undefined mileage and duration but keeps the trip count', () => {
    const summary = summarizeTrips([
      { startTimeLocal: '2025-01-02T08:00:00', mileageKm: 10, durationSec: 600, hasTrack: true, hasDetail: true },
      { startTimeLocal: '2025-01-03T09:00:00', hasTrack: false, hasDetail: false },
      { startTimeLocal: '2025-02-01T10:00:00', mileageKm: 30, durationSec: 1200, hasTrack: true, hasDetail: true },
    ]);

    expect(summary.count).toBe(3);
    expect(summary.totalKm).toBe(40);
    expect(summary.totalDurationSec).toBe(1800);
    expect(summary.avgKm).toBe(20);
    expect(summary.withTrack).toBe(2);
    expect(summary.withDetail).toBe(2);
    expect(summary.months).toEqual([
      { month: '2025-01', count: 2, km: 10 },
      { month: '2025-02', count: 1, km: 30 },
    ]);
    expect(summary.days).toEqual([
      { date: '2025-01-02', km: 10, trips: 1 },
      { date: '2025-01-03', km: 0, trips: 1 },
      { date: '2025-02-01', km: 30, trips: 1 },
    ]);
  });
});

describe('summarizeCharges', () => {
  it('parses raw strings and marks missing stats', () => {
    const summary = summarizeCharges(
      [
        { month: '2025-02', count: 2 },
        { month: '2025-01', count: 1 },
        { month: '2025-03', count: 3 },
      ],
      {
        '2025-01': {
          totalChargeEnergy: '12.5',
          totalPrice: '15.00',
          totalAcEnergy: '4.5',
          totalDcEnergy: '8.0',
        },
        '2025-02': {
          totalChargeEnergy: 'oops',
          totalPrice: '',
          totalAcEnergy: '3',
          totalDcEnergy: '2',
        },
        '2025-03': null,
      },
    );

    expect(summary.months).toEqual([
      { month: '2025-01', count: 1, energy: 12.5, price: 15, ac: 4.5, dc: 8, missing: false },
      { month: '2025-02', count: 2, energy: 0, price: 0, ac: 3, dc: 2, missing: false },
      { month: '2025-03', count: 3, energy: 0, price: 0, ac: 0, dc: 0, missing: true },
    ]);
    expect(summary.totalEnergy).toBe(12.5);
    expect(summary.totalPrice).toBe(15);
    expect(summary.totalCount).toBe(6);
    expect(summary.totalAc).toBe(7.5);
    expect(summary.totalDc).toBe(10);
  });
});

describe('buildDriveCalendar', () => {
  it('builds a Monday-first grid for 2025', () => {
    const calendar = buildDriveCalendar('2025', [
      { date: '2025-01-01', km: 12, trips: 1 },
      { date: '2025-01-02', km: 40, trips: 2 },
      { date: '2025-12-31', km: 2, trips: 1 },
    ]);

    expect(calendar.cells).toHaveLength(365);
    expect(calendar.weeks).toBe(53);
    expect(calendar.cells[0]).toMatchObject({ date: '2025-01-01', weekday: 2, week: 0, level: 2 });
    expect(calendar.cells[1]).toMatchObject({ date: '2025-01-02', level: 4 });
    expect(calendar.activeDays).toBe(3);
    expect(calendar.yearTrips).toBe(4);
    expect(calendar.yearKm).toBe(54);
    expect(calendar.monthLabels).toHaveLength(12);
    expect(calendar.monthLabels[0]?.key).toBe('2025-01');
  });
});