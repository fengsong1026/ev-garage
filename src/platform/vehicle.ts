import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export const VEHICLES_DIR = 'vehicles';

const VID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/** A vehicle id may be used as a single path segment. */
export function isVehicleId(value: string): boolean {
  return VID_PATTERN.test(value);
}

/** Directory that holds one vehicle's archive and database. */
export function vehicleDir(dataDir: string, vid: string): string {
  if (!isVehicleId(vid)) throw new Error('车辆标识无效');
  return join(dataDir, VEHICLES_DIR, vid);
}

/** Vehicle directories already on disk. Symbolic links are ignored. */
export async function listVehicleIds(dataDir: string): Promise<string[]> {
  const root = join(dataDir, VEHICLES_DIR);
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }
  const ids: string[] = [];
  for (const name of names) {
    if (!isVehicleId(name)) continue;
    const info = await lstat(join(root, name)).catch(() => null);
    if (info?.isDirectory() && !info.isSymbolicLink()) ids.push(name);
  }
  return ids.sort();
}

export async function vehicleDirExists(dataDir: string, vid: string): Promise<boolean> {
  if (!isVehicleId(vid)) return false;
  const info = await lstat(vehicleDir(dataDir, vid)).catch(() => null);
  return Boolean(info?.isDirectory() && !info.isSymbolicLink());
}
