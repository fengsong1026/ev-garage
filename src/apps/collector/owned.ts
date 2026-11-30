import type { IApiEnvelope } from '../../platform/envelope';
import { TRIP_VEHICLES_PATH } from '../../domains/trip/endpoints';
import { parseOwnedCars, selectOwnedCars, type IOwnedCar } from '../../domains/trip/vehicles';

export interface IOwnedVehicleRunOptions {
  post<TData>(path: string, body: Record<string, unknown>): Promise<IApiEnvelope<TData>>;
  sessionVid: string;
  onlyVid?: string;
  probe: boolean;
  label: string;
  run(car: IOwnedCar, vehicles: IApiEnvelope<Record<string, unknown>>): Promise<void>;
}

/** Fetch ownCarList once, then run one vehicle at a time. Returns true when any vehicle failed. */
export async function runForOwnedVehicles(options: IOwnedVehicleRunOptions): Promise<boolean> {
  const vehicles = await options.post<Record<string, unknown>>(TRIP_VEHICLES_PATH, {});
  const parsed = parseOwnedCars(vehicles.data);
  const selected = selectOwnedCars({
    cars: parsed.cars,
    onlyVid: options.onlyVid,
    probe: options.probe,
    sessionVid: options.sessionVid,
  });
  if (selected.error) {
    console.error(`[${options.label}] 采集失败`, selected.error);
    return true;
  }
  let failed = parsed.invalidCount > 0;
  if (parsed.invalidCount > 0) {
    console.error(`[${options.label}] 跳过无效车辆`, { count: parsed.invalidCount });
  }
  for (const car of selected.cars) {
    try {
      await options.run(car, vehicles);
    } catch (error) {
      failed = true;
      const message = error instanceof Error ? error.message : 'unknown error';
      console.error(`[${options.label}] 采集失败`, { carModel: car.carModel ?? '', message });
    }
  }
  return failed;
}
