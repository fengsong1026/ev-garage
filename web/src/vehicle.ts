import { ref, watch } from 'vue';
import { apiGet } from './api';

export interface IVehicleOption {
  vid: string;
  carModel?: string;
}

export const vehicles = ref<IVehicleOption[]>([]);

function storedVid(): string {
  try {
    return localStorage.getItem('garage-vid') ?? '';
  } catch {
    return '';
  }
}

export const selectedVid = ref(storedVid());

watch(selectedVid, (vid) => {
  try {
    localStorage.setItem('garage-vid', vid);
  } catch {
    console.error('[vehicle] 无法记住车辆选择');
  }
});

export async function refreshVehicles(): Promise<void> {
  const body = await apiGet<{ vehicles: IVehicleOption[] }>('/api/vehicles');
  vehicles.value = body.vehicles;
  const known = body.vehicles.some((item) => item.vid === selectedVid.value);
  if (!known) selectedVid.value = body.vehicles[0]?.vid ?? '';
}

export function vehicleApi(path: string): string {
  return `/api/vehicles/${encodeURIComponent(selectedVid.value)}${path}`;
}

export function vehicleLabel(car: IVehicleOption, index: number, all: IVehicleOption[]): string {
  const model = car.carModel || '车辆';
  const duplicates = all.filter((item) => (item.carModel || '车辆') === model).length;
  return duplicates > 1 ? `${model} ${index + 1}` : model;
}
