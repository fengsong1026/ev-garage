import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { runForOwnedVehicles } from '../src/apps/collector/owned';
import { rebuildAllVehicles } from '../src/apps/project';
import { exportTrips } from '../src/domains/trip/export';
import { TRIP_LIST_PATH } from '../src/domains/trip/endpoints';
import { selectOwnedCars } from '../src/domains/trip/vehicles';
import type { IApiEnvelope } from '../src/platform/envelope';
import { writeJsonFile } from '../src/platform/files';
import type { ISession } from '../src/platform/session';
import { vehicleDir } from '../src/platform/vehicle';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function session(): ISession {
  return {
    origin: 'https://example.test',
    vid: 'car-a',
    headers: { accept: 'application/json' },
    cookie: 'a=b',
    requestHeaders: { [TRIP_LIST_PATH]: { accept: 'application/json' } },
    domains: { trip: { list_samples: [{ begin_date: '20251127', direction: 1 }] } },
  };
}

function carsEnvelope(): IApiEnvelope<Record<string, unknown>> {
  return {
    code: 0,
    data: {
      ownCarList: [
        { vid: 'car-a', carModel: 'A', vin: 'VIN-A' },
        { vid: 'car-b', carModel: 'B', vin: 'VIN-B' },
        { vid: '../evil', carModel: 'nope' },
      ],
      authorizedCarList: [{ vid: 'car-c', carModel: 'C' }],
    },
  };
}

describe('selectOwnedCars', () => {
  const cars = [
    { vid: 'car-a', carModel: 'A', car: { vid: 'car-a' } },
    { vid: 'car-b', carModel: 'B', car: { vid: 'car-b' } },
  ];

  it('rejects a vid that is not in the owned list', () => {
    expect(selectOwnedCars({ cars, onlyVid: 'car-c', probe: false, sessionVid: 'car-a' }).error).toBe(
      '指定的车辆不在名下车辆列表中',
    );
  });
});

describe('vehicle directories', () => {
  it('writes each owned car into its own directory and keeps the other car out of the file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-vehicles-'));
    roots.push(root);
    const envelope = carsEnvelope();
    const failed = await runForOwnedVehicles({
      post: async () => envelope,
      sessionVid: 'car-a',
      probe: false,
      label: 'test',
      run: async (car, vehicles) => {
        await exportTrips({
          session: session(),
          vid: car.vid,
          outDir: vehicleDir(root, car.vid),
          today: '2025-11-27',
          maxMonthStats: 0,
          vehicles,
          remote: {
            async post<TData>(path: string, body: Record<string, unknown>): Promise<IApiEnvelope<TData>> {
              if (path.endsWith('/queryTripMonths')) {
                return { code: 0, data: { list: [{ year: '2025', months: ['11'] }] } as TData };
              }
              if (path.endsWith('/list')) {
                return {
                  code: 0,
                  data: [{ dayStr: '20251127', carTripList: [{ tripId: body.vid, tripStartTime: 1_763_000_000_000 }] }] as TData,
                };
              }
              return { code: 0, data: {} as TData };
            },
          },
        });
      },
    });
    expect(failed).toBe(true);
    const fileA = await readFile(join(vehicleDir(root, 'car-a'), 'raw/trip/vehicles.json'), 'utf8');
    const fileB = await readFile(join(vehicleDir(root, 'car-b'), 'raw/trip/vehicles.json'), 'utf8');
    expect(fileA).toContain('VIN-A');
    expect(fileA).not.toContain('VIN-B');
    expect(fileA).not.toContain('car-c');
    expect(fileB).toContain('VIN-B');
    expect(fileB).not.toContain('VIN-A');
    await expect(readFile(join(root, 'vehicles/..evil/raw/trip/vehicles.json'), 'utf8')).rejects.toThrow();
  });

  it('projects only the trips stored in that vehicle directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-project-vehicles-'));
    roots.push(root);
    for (const [vid, tripId] of [
      ['car-a', 'alpha'],
      ['car-b', 'beta'],
    ] as const) {
      await writeJsonFile(join(root, 'vehicles', vid, 'raw/trip/vehicles.json'), {
        code: 0,
        data: { ownCarList: [{ vid, carModel: vid }] },
      });
      await writeJsonFile(join(root, 'vehicles', vid, 'raw/trip/list/20251127.json'), {
        code: 0,
        data: [{ dayStr: '20251127', carTripList: [{ tripId, tripStartTime: 1_763_000_000_000 }] }],
      });
    }
    expect(await rebuildAllVehicles(root)).toBe(2);
    const ids = (vid: string) => {
      const database = new DatabaseSync(join(vehicleDir(root, vid), 'garage.db'), { readOnly: true });
      try {
        return (database.prepare('SELECT trip_id FROM trip').all() as Array<{ trip_id: string }>).map((row) => row.trip_id);
      } finally {
        database.close();
      }
    };
    expect(ids('car-a')).toEqual(['alpha']);
    expect(ids('car-b')).toEqual(['beta']);
  });
});
