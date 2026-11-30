import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';

export const DATABASE_FILE = 'garage.db';

/** Open a 0600 database file. The caller supplies every CREATE TABLE statement. */
export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  chmodSync(dirname(path), 0o700);
  const database = new DatabaseSync(path);
  chmodSync(path, 0o600);
  database.exec('PRAGMA journal_mode = DELETE');
  return database;
}

/** Delete the database file and open a new empty one. */
export function recreateDatabase(path: string): DatabaseSync {
  rmSync(path, { force: true });
  rmSync(`${path}-wal`, { force: true });
  rmSync(`${path}-shm`, { force: true });
  return openDatabase(path);
}
