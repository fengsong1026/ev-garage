import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportCharges } from '../src/domains/charge/export';
import { CHARGE_LIST_PATH } from '../src/domains/charge/endpoints';
import { spanFromChargeBounds } from '../src/domains/charge/capture';
import { exportTrips } from '../src/domains/trip/export';
import { spanFromTripMonths } from '../src/domains/trip/capture';
import { TRIP_LIST_PATH } from '../src/domains/trip/endpoints';
import { stableDirName } from '../src/platform/files';
import type { IApiEnvelope } from '../src/platform/envelope';
import type { ISession } from '../src/platform/session';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function tripSession(): ISession {
  return {
    origin: 'https://example.test',
    vid: 'fixture',
    headers: { accept: 'application/json' },
    cookie: 'a=b',
    requestHeaders: { [TRIP_LIST_PATH]: { accept: 'application/json' } },
    domains: { trip: { list_samples: [{ begin_date: '20251127', direction: 1 }] } },
  };
}

function chargeSession(): ISession {
  return {
    origin: 'https://example.test',
    vid: 'fixture',
    headers: {},
    cookie: 'a=b',
    requestHeaders: { [CHARGE_LIST_PATH]: { accept: 'application/json' } },
    domains: {
      charge: {
        list_samples: [{ path: CHARGE_LIST_PATH, cursor: '202511', cursor_kind: 'month', direction: 1 }],
      },
    },
  };
}

describe('collection range', () => {
  it('starts at the first month returned by the trip month API', () => {
    const span = spanFromTripMonths([{ year: '2025', months: ['4', '10'] }], '2025-11-27');
    expect(span.from).toBe('2025-04-01');
    expect(span.to).toBe('2025-11-27');
    expect(span.months[0]).toBe('2025-04');
    expect(span.months.at(-1)).toBe('2025-11');
  });

  it('starts the charge walk at the latest month from queryMonths', () => {
    const span = spanFromChargeBounds(
      { beginYear: '2025', endYear: '2025', beginMonth: '4', endMonth: '11' },
      '2025-11-27',
    );
    expect(span.startCursor).toBe('202511');
    expect(span.stopBefore).toBe('202504');
    expect(span.from).toBe('2025-04-01');
  });
});

describe('exportTrips', () => {
  it('writes the new trip archive and does not create an index directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-trip-export-'));
    roots.push(root);
    const calls: string[] = [];
    await exportTrips({
      session: tripSession(),
      vid: 'fixture',
      outDir: root,
      today: '2025-11-27',
      maxMonthStats: 0,
      remote: {
        async post<TData>(path: string): Promise<IApiEnvelope<TData>> {
          calls.push(path);
          if (path.endsWith('/getUserCarListV3')) {
            return {
              code: 0,
              data: {
                ownCarList: [
                  { vid: 'fixture', carModel: 'test', vin: 'keep-me' },
                  { vid: 'other', carModel: 'other', vin: 'hide-me' },
                ],
              } as TData,
            };
          }
          if (path.endsWith('/queryTripMonths')) {
            return { code: 0, data: { list: [{ year: '2025', months: ['11'] }] } as TData };
          }
          if (path.endsWith('/list')) {
            return {
              code: 0,
              data: [{ dayStr: '20251127', carTripList: [{ tripId: 'alpha', tripStartTime: 1_763_000_000_000 }] }] as TData,
            };
          }
          return { code: 0, data: { locationTrack: [] } as TData };
        },
      },
    });
    const list = JSON.parse(await readFile(join(root, 'raw/trip/list/20251127.json'), 'utf8')) as { code: number };
    expect(list.code).toBe(0);
    const vehicles = await readFile(join(root, 'raw/trip/vehicles.json'), 'utf8');
    expect(vehicles).toContain('keep-me');
    expect(vehicles).not.toContain('hide-me');
    expect(vehicles).not.toContain('other');
    await expect(readFile(join(root, 'raw/trip/items', stableDirName('alpha'), 'detail.json'), 'utf8')).resolves.toContain('"code": 0');
    await expect(readFile(join(root, 'index/trips.json'), 'utf8')).rejects.toThrow();
    expect(calls.some((path) => path.includes('control'))).toBe(false);
  });
});

describe('exportCharges', () => {
  it('archives list pages and does not create a per-record detail file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-charge-export-'));
    roots.push(root);
    await exportCharges({
      session: chargeSession(),
      vid: 'fixture',
      outDir: root,
      today: '2025-11-27',
      maxPages: 1,
      maxMonthStats: 0,
      remote: {
        async post<TData>(path: string): Promise<IApiEnvelope<TData>> {
          if (path.endsWith('/queryMonths')) {
            return {
              code: 0,
              data: { beginYear: '2025', endYear: '2025', beginMonth: '11', endMonth: '11' } as TData,
            };
          }
          return {
            code: 0,
            data: [
              {
                month: '202511',
                list: [{ chargeId: 'c1', startTime: 1_763_000_000_000, energy: '1.5', type: 'DC', duration: 10, batteryEnergy: '2' }],
              },
            ] as TData,
          };
        },
      },
    });
    const page = await readFile(join(root, 'raw/charge/list/202511.json'), 'utf8');
    expect(page).toContain('c1');
    await expect(readFile(join(root, 'raw/charge/items/c1/detail.json'), 'utf8')).rejects.toThrow();
  });
});
