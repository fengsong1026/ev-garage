/**
 * Synthetic demo data for ev-garage.
 *
 * Writes a fictional vehicle, a year of synthetic trips and charging sessions
 * into a separate data root (default `data-demo/`) and rebuilds its garage.db.
 * The geometry is a loop around West Lake drawn as a rough polygon, so it is not
 * a road-accurate route and contains nothing from the owner's real archive.
 */
import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { rebuildProjection } from '../../src/apps/project';
import { stableDirName, writeJsonFile } from '../../src/platform/files';
import { vehicleDir } from '../../src/platform/vehicle';
import { wgs84ToGcj02 } from '../../web/src/replay/coords';

const VID = 'demo';
const CAR_MODEL = 'Xiaomi SU7';
/** Rough loop following 北山街 → 湖滨路 → 南山路 → 杨公堤 in WGS-84; the trip API returns GCJ-02, so the seed converts it. */
const ROUTE_WGS: Array<[number, number]> = [
  [120.1334, 30.2545],
  [120.1385, 30.2577],
  [120.1415, 30.2599],
  [120.1439, 30.2615],
  [120.1455, 30.2618],
  [120.1472, 30.2619],
  [120.1493, 30.2621],
  [120.1498, 30.2624],
  [120.1528, 30.2615],
  [120.154, 30.2603],
  [120.1558, 30.2577],
  [120.1582, 30.2539],
  [120.1578, 30.2526],
  [120.1559, 30.251],
  [120.1558, 30.2494],
  [120.156, 30.2482],
  [120.1559, 30.2478],
  [120.1555, 30.2471],
  [120.1549, 30.2458],
  [120.1543, 30.2448],
  [120.1538, 30.2441],
  [120.1532, 30.2434],
  [120.1534, 30.2418],
  [120.151, 30.238],
  [120.148, 30.233],
  [120.144, 30.229],
  [120.14, 30.227],
  [120.135, 30.2285],
  [120.1339, 30.2297],
  [120.1325, 30.2316],
  [120.1306, 30.2342],
  [120.1287, 30.2355],
  [120.126, 30.2374],
  [120.1257, 30.2377],
  [120.125, 30.2389],
  [120.1258, 30.242],
  [120.127, 30.246],
  [120.129, 30.249],
  [120.131, 30.252],
];
const PLACES = ['杨公堤', '北山街', '苏堤', '南山路', '湖滨路', '白堤'];

interface ITripPlan {
  tripId: string;
  date: string;
  hour: number;
  minute: number;
  from: number;
  to: number;
  maxKmh: number;
}

/** Deterministic PRNG so screenshots and tests see the same synthetic archive. */
function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function createTrips(): ITripPlan[] {
  const random = mulberry32(20250703);
  const plans: ITripPlan[] = [];
  let index = 1;

  for (let month = 1; month <= 11; month += 1) {
    const count = 9 + Math.floor(random() * 5);
    for (let item = 0; item < count; item += 1) {
      const day = 1 + Math.floor(random() * 27);
      const from = random() * 0.76;
      const to = Math.min(1, from + 0.12 + random() * 0.2);
      plans.push({
        tripId: `demo-trip-${String(index).padStart(3, '0')}`,
        date: `2025-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        hour: 7 + Math.floor(random() * 13),
        minute: Math.floor(random() * 60),
        from,
        to: Math.max(to, from + 0.06),
        maxKmh: 35 + Math.floor(random() * 31),
      });
      index += 1;
    }
  }

  return plans.sort((a, b) =>
    `${a.date} ${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`.localeCompare(
      `${b.date} ${String(b.hour).padStart(2, '0')}:${String(b.minute).padStart(2, '0')}`,
    ),
  );
}

const TRIPS: ITripPlan[] = createTrips();

interface IChargePlan {
  chargeId: string;
  date: string;
  hour: number;
  minute: number;
  energyKwh: number;
  minutes: number;
  type: string;
}

function createCharges(): IChargePlan[] {
  const random = mulberry32(90210);
  const plans: IChargePlan[] = [];
  let index = 1;

  for (let month = 1; month <= 11; month += 1) {
    const count = 1 + (random() > 0.45 ? 1 : 0);
    for (let item = 0; item < count; item += 1) {
      const dc = random() > 0.45;
      plans.push({
        chargeId: `demo-charge-${String(index).padStart(3, '0')}`,
        date: `2025-${String(month).padStart(2, '0')}-${String(1 + Math.floor(random() * 27)).padStart(2, '0')}`,
        hour: 7 + Math.floor(random() * 14),
        minute: Math.floor(random() * 60),
        energyKwh: dc ? 24 + random() * 28 : 16 + random() * 24,
        minutes: dc ? 25 + Math.floor(random() * 30) : 150 + Math.floor(random() * 150),
        type: dc ? 'dc' : 'ac',
      });
      index += 1;
    }
  }

  return plans.sort((a, b) => a.date.localeCompare(b.date));
}

const CHARGES: IChargePlan[] = createCharges();

const SAMPLE_MS = 3000;

function haversineMeters(a: [number, number], b: [number, number]): number {
  const radius = 6371000;
  const toRad = (value: number): number => (value * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

const LOOP: Array<[number, number]> = ROUTE_WGS;
const CUMULATIVE: number[] = [];
let loopMeters = 0;
for (let index = 0; index < LOOP.length; index += 1) {
  CUMULATIVE.push(loopMeters);
  loopMeters += haversineMeters(LOOP[index]!, LOOP[(index + 1) % LOOP.length]!);
}

/** Position at a distance along the closed loop. */
function pointAtDistance(distance: number): [number, number] {
  const wrapped = ((distance % loopMeters) + loopMeters) % loopMeters;
  for (let index = 0; index < LOOP.length; index += 1) {
    const start = CUMULATIVE[index]!;
    const end = index + 1 < LOOP.length ? CUMULATIVE[index + 1]! : loopMeters;
    if (wrapped < end || index === LOOP.length - 1) {
      const fraction = end > start ? (wrapped - start) / (end - start) : 0;
      const a = LOOP[index]!;
      const b = LOOP[(index + 1) % LOOP.length]!;
      return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
    }
  }
  return LOOP[0]!;
}

/** Local (Asia/Shanghai) wall clock to epoch milliseconds. */
function localEpoch(date: string, hour: number, minute: number): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!, hour - 8, minute, 0, 0);
}

interface IBuiltTrip {
  tripId: string;
  startMs: number;
  endMs: number;
  meters: number;
  maxKmh: number;
  points: Array<{ timeMs: number; lng: number; lat: number }>;
}

function buildTrip(plan: ITripPlan): IBuiltTrip {
  const startMs = localEpoch(plan.date, plan.hour, plan.minute);
  const startDistance = plan.from * loopMeters;
  const endDistance = plan.to * loopMeters;
  const span = endDistance - startDistance;
  const maxMps = plan.maxKmh / 3.6;
  const points: IBuiltTrip['points'] = [];
  let distance = startDistance;
  let elapsed = 0;
  let maxSpeed = 0;
  let traveled = 0;
  let previous: [number, number] | null = null;
  while (distance < endDistance && points.length < 2000) {
    const progress = span > 0 ? (distance - startDistance) / span : 1;
    const speed = maxMps * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, progress)) ** 0.8);
    const lngLat = pointAtDistance(distance);
    if (previous) traveled += haversineMeters(previous, lngLat);
    points.push({ timeMs: startMs + elapsed, lng: lngLat[0], lat: lngLat[1] });
    previous = lngLat;
    maxSpeed = Math.max(maxSpeed, speed);
    distance += speed * (SAMPLE_MS / 1000);
    elapsed += SAMPLE_MS;
  }
  const endMs = startMs + elapsed;
  return {
    tripId: plan.tripId,
    startMs,
    endMs,
    meters: Math.round(traveled),
    maxKmh: Math.round(maxSpeed * 3.6 * 10) / 10,
    points,
  };
}

function placeName(plan: ITripPlan, atEnd: boolean): string {
  const index = TRIPS.indexOf(plan);
  const base = (index * 2 + (atEnd ? 1 : 0)) % PLACES.length;
  return PLACES[base]!;
}

async function writeTripArchive(vehicleDirectory: string, trips: IBuiltTrip[], plans: ITripPlan[]): Promise<void> {
  const rawTrip = join(vehicleDirectory, 'raw', 'trip');
  await writeJsonFile(join(rawTrip, 'vehicles.json'), {
    code: 0,
    message: 'ok',
    data: { ownCarList: [{ vid: VID, carModel: CAR_MODEL }] },
  });

  const groups = trips.map((trip, index) => {
    const plan = plans[index]!;
    return {
      dayStr: plan.date,
      timeLineList: [],
      carTripList: [
        {
          tripId: trip.tripId,
          tripStartTime: trip.startMs,
          tripEndTime: trip.endMs,
          drivingMileage: trip.meters,
          drivingDuration: trip.endMs - trip.startMs,
          startLocation: placeName(plan, false),
          endLocation: placeName(plan, true),
        },
      ],
    };
  });
  const monthKeys = [...new Set(groups.map((group) => group.dayStr.slice(0, 7).replace('-', '')))];
  for (const monthKey of monthKeys) {
    const prefix = `${monthKey.slice(0, 4)}-${monthKey.slice(4)}`;
    await writeJsonFile(join(rawTrip, 'list', `${monthKey}.json`), {
      code: 0,
      message: 'ok',
      data: groups.filter((group) => group.dayStr.startsWith(prefix)),
    });
  }

  for (const trip of trips) {
    const itemDirectory = join(rawTrip, 'items', stableDirName(trip.tripId));
    const track = trip.points.map((point) => {
      const [lng, lat] = wgs84ToGcj02(point.lng, point.lat);
      return { times: String(point.timeMs), longitude: lng, latitude: lat };
    });
    await writeJsonFile(join(itemDirectory, 'track.json'), {
      code: 0,
      message: 'ok',
      data: { locationTrack: track },
    });
    const durationHours = (trip.endMs - trip.startMs) / 3600000;
    const averageKmh = durationHours > 0 ? (trip.meters / 1000) / durationHours : 0;
    await writeJsonFile(join(itemDirectory, 'detail.json'), {
      code: 0,
      message: 'ok',
      data: {
        avgSpeed: Math.round(averageKmh * 10) / 10,
        maxSpeed: trip.maxKmh,
        tripEnergyConsumption: 13.6,
        totalPowerConsumption: Math.round(((trip.meters / 1000) * 0.136) * 100) / 100,
      },
    });
  }

  const dates = plans.map((plan) => plan.date).sort();
  await writeJsonFile(join(rawTrip, 'run.json'), {
    collectedAt: new Date().toISOString(),
    listPages: monthKeys.length,
    recordCount: trips.length,
    missingCount: 0,
    errorCount: 0,
    earliest: dates[0],
    latest: dates[dates.length - 1],
    errors: [],
  });
}

async function writeChargeArchive(vehicleDirectory: string): Promise<void> {
  const rawCharge = join(vehicleDirectory, 'raw', 'charge');
  const groups = new Map<string, Array<Record<string, unknown>>>();
  for (const plan of CHARGES) {
    const month = plan.date.slice(0, 7).replace('-', '');
    const records = groups.get(month) ?? [];
    records.push({
      chargeId: plan.chargeId,
      startTime: localEpoch(plan.date, plan.hour, plan.minute),
      energy: plan.energyKwh.toFixed(1),
      duration: plan.minutes,
      batteryEnergy: (plan.energyKwh / 3.2).toFixed(1),
      type: plan.type,
    });
    groups.set(month, records);
  }
  for (const [month, list] of groups) {
    await writeJsonFile(join(rawCharge, 'list', `${month}.json`), {
      code: 0,
      message: 'ok',
      data: [{ month, list }],
    });
    await writeJsonFile(join(rawCharge, 'month-stats', `${month}.json`), {
      code: 0,
      message: 'ok',
      data: {
        totalChargeEnergy: list.reduce((sum, record) => sum + Number(record.energy), 0).toFixed(1),
        totalPrice: (list.reduce((sum, record) => sum + Number(record.energy), 0) * 1.2).toFixed(2),
        totalAcEnergy: list.filter((record) => record.type === 'ac').reduce((sum, record) => sum + Number(record.energy), 0).toFixed(1),
        totalDcEnergy: list.filter((record) => record.type === 'dc').reduce((sum, record) => sum + Number(record.energy), 0).toFixed(1),
      },
    });
  }
  await writeJsonFile(join(rawCharge, 'run.json'), {
    collectedAt: new Date().toISOString(),
    listPages: groups.size,
    recordCount: CHARGES.length,
    missingCount: 0,
    errorCount: 0,
    earliest: CHARGES[0]!.date,
    latest: CHARGES[CHARGES.length - 1]!.date,
    errors: [],
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string', default: 'data-demo' } },
    allowPositionals: false,
  });
  const outDir = resolve(values.out ?? 'data-demo');
  const directory = vehicleDir(outDir, VID);
  await rm(directory, { recursive: true, force: true });

  const trips = TRIPS.map(buildTrip);
  await writeTripArchive(directory, trips, TRIPS);
  await writeChargeArchive(directory);
  const database = await rebuildProjection(directory);

  console.log('[demo] 示例数据已生成', {
    out: outDir,
    trips: trips.length,
    charges: CHARGES.length,
    database: database.endsWith('garage.db'),
  });
  console.log('[demo] 启动页面：npm run replay:demo   清除：rm -rf data-demo');
}

main().catch((error: unknown) => {
  console.error('[demo] 生成失败', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
});