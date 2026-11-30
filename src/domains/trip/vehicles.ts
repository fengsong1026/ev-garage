import { isVehicleId } from '../../platform/vehicle';

export interface IOwnedCar {
  vid: string;
  carModel?: string;
  car: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Cars this account owns. Other lists in the same response are ignored. */
export function parseOwnedCars(data: unknown): { cars: IOwnedCar[]; invalidCount: number } {
  const own = asRecord(data)?.ownCarList;
  const items = Array.isArray(own) ? own : [];
  const cars: IOwnedCar[] = [];
  let invalidCount = 0;
  for (const item of items) {
    const car = asRecord(item);
    const vid = typeof car?.vid === 'string' ? car.vid : '';
    if (!car || !isVehicleId(vid)) {
      invalidCount += 1;
      continue;
    }
    cars.push({
      vid,
      carModel: typeof car.carModel === 'string' ? car.carModel : undefined,
      car,
    });
  }
  return { cars, invalidCount };
}

/** Choose which owned cars a command should collect. */
export function selectOwnedCars(options: {
  cars: IOwnedCar[];
  onlyVid?: string;
  probe: boolean;
  sessionVid: string;
}): { cars: IOwnedCar[]; error?: string } {
  if (options.onlyVid) {
    if (!isVehicleId(options.onlyVid)) return { cars: [], error: '车辆标识无效' };
    const car = options.cars.find((item) => item.vid === options.onlyVid);
    if (!car) return { cars: [], error: '指定的车辆不在名下车辆列表中' };
    return { cars: [car] };
  }
  if (options.probe) {
    const car = options.cars.find((item) => item.vid === options.sessionVid);
    if (!car) return { cars: [], error: '会话中的车辆不在名下车辆列表中' };
    return { cars: [car] };
  }
  if (options.cars.length === 0) return { cars: [], error: '名下没有车辆' };
  return { cars: options.cars };
}
