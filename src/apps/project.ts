import { join } from 'node:path';
import { projectCharges } from '../domains/charge/project';
import { projectTrips } from '../domains/trip/project';
import { ensureCoverageTable } from '../platform/projection';
import { DATABASE_FILE, recreateDatabase } from '../platform/sqlite';
import { listVehicleIds, vehicleDir } from '../platform/vehicle';

/** Rebuild one vehicle directory's garage.db from its raw archive. Does not call the network. */
export async function rebuildProjection(vehicleDirectory: string): Promise<string> {
  const databasePath = join(vehicleDirectory, DATABASE_FILE);
  const database = recreateDatabase(databasePath);
  try {
    ensureCoverageTable(database);
    await projectTrips(database, vehicleDirectory);
    await projectCharges(database, vehicleDirectory);
  } finally {
    database.close();
  }
  return databasePath;
}

/** Rebuild every vehicle directory under a data root. */
export async function rebuildAllVehicles(dataDir: string): Promise<number> {
  const ids = await listVehicleIds(dataDir);
  for (const vid of ids) {
    await rebuildProjection(vehicleDir(dataDir, vid));
  }
  return ids.length;
}
