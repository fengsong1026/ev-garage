import { chmod, copyFile, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { writeJsonFile } from '../files';
import {
  extractArchive,
  isGzipFile,
  listArchive,
  packArchive,
  validateExtractedTree,
} from './archive';
import { decryptFile, encryptFile, isEncryptedFile } from './crypto';
import { CPackageError } from './error';

export const PACKAGE_FORMAT = 'garage-data-package';
export const PACKAGE_VERSION = 3;

export interface IPackageManifest {
  format: typeof PACKAGE_FORMAT;
  version: typeof PACKAGE_VERSION;
  createdAt: string;
  encrypted: boolean;
}

export type TPackageMode = 'merge' | 'replace';

export interface ICreatePackageOptions {
  dataDir: string;
  outFile: string;
  passphrase?: string;
  encrypt: boolean;
}

export interface IImportPackageOptions {
  dataDir: string;
  archivePath: string;
  passphrase: string;
  mode: TPackageMode;
  backupDir?: string;
}

export interface IImportPackageResult {
  mode: TPackageMode;
  backupFile?: string;
}

let busy = false;

async function withLock<TResult>(fn: () => Promise<TResult>): Promise<TResult> {
  if (busy) throw new CPackageError('busy');
  busy = true;
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function pathIsNonEmptyDir(path: string): Promise<boolean> {
  try {
    return (await readdir(path)).length > 0;
  } catch {
    return false;
  }
}

function shouldCopy(source: string): boolean {
  const name = basename(source);
  if (name.endsWith('.tmp')) return false;
  if (name === 'garage.db' || name.startsWith('garage.db-')) return false;
  return true;
}

/** Local-time `YYYYMMDD-HHmmss-SSS` stamp used in package and backup filenames. */
export function packageFileStamp(): string {
  const now = new Date();
  const pad = (value: number, length = 2) => String(value).padStart(length, '0');
  return [
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    pad(now.getMilliseconds(), 3),
  ].join('-');
}

async function requireManifest(extractDir: string): Promise<void> {
  const manifest = await readJson(join(extractDir, 'manifest.json'));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new CPackageError('manifest-unsupported');
  }
  const record = manifest as Record<string, unknown>;
  if (record.format !== PACKAGE_FORMAT || record.version !== PACKAGE_VERSION) {
    throw new CPackageError('manifest-unsupported');
  }
}

async function createPreImportBackup(dataDir: string, passphrase: string, backupDir?: string): Promise<string> {
  const dir = backupDir ?? join(dirname(dataDir), 'backups');
  const staging = await mkdtemp(join(tmpdir(), 'garage-backup-'));
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
    await cp(dataDir, join(staging, 'data'), {
      recursive: true,
      force: true,
      filter: (source) => basename(source) === basename(dataDir) || !basename(source).endsWith('.tmp'),
    });
    const plain = join(staging, 'backup.tar.gz');
    await packArchive(staging, plain, ['data']);
    const outFile = join(dir, `ev-garage-pre-import-${packageFileStamp()}.tar.gz.enc`);
    await encryptFile(plain, outFile, passphrase);
    return outFile;
  } catch (error) {
    if (error instanceof CPackageError && error.code === 'passphrase-required') throw error;
    throw new CPackageError('backup-failed');
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Export data/vehicles as a version-3 manifest + data/ tar.gz. The database is rebuilt after import. */
export async function createDataPackage(options: ICreatePackageOptions): Promise<IPackageManifest> {
  return withLock(async () => {
    if (!(await pathExists(options.dataDir))) throw new CPackageError('invalid-package');
    if (options.encrypt && !options.passphrase) throw new CPackageError('passphrase-required');

    const staging = await mkdtemp(join(tmpdir(), 'garage-package-'));
    try {
      const packageData = join(staging, 'data');
      await cp(options.dataDir, packageData, { recursive: true, force: true, filter: shouldCopy });
      const manifest: IPackageManifest = {
        format: PACKAGE_FORMAT,
        version: PACKAGE_VERSION,
        createdAt: new Date().toISOString(),
        encrypted: options.encrypt,
      };
      await writeJsonFile(join(staging, 'manifest.json'), manifest);
      const archivePath = join(staging, 'package.tar.gz');
      await packArchive(staging, archivePath);
      if (options.encrypt) {
        await encryptFile(archivePath, options.outFile, options.passphrase ?? '');
      } else {
        await copyFile(archivePath, options.outFile);
        await chmod(options.outFile, 0o600);
      }
      return manifest;
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  });
}

/**
 * Import a version-3 package. Merge copies archive files over the current data
 * directory. Replace swaps the directory. Both write an encrypted backup first
 * when the current directory is not empty.
 */
export async function importDataPackage(options: IImportPackageOptions): Promise<IImportPackageResult> {
  return withLock(async () => {
    if (!options.passphrase) throw new CPackageError('passphrase-required');

    const staging = await mkdtemp(join(tmpdir(), 'garage-import-'));
    try {
      const plainArchive = join(staging, 'package.tar.gz');
      if (await isEncryptedFile(options.archivePath)) {
        await decryptFile(options.archivePath, plainArchive, options.passphrase);
      } else if (await isGzipFile(options.archivePath)) {
        await copyFile(options.archivePath, plainArchive);
        await chmod(plainArchive, 0o600);
      } else {
        throw new CPackageError('not-a-package');
      }

      await listArchive(plainArchive);

      const extractDir = join(staging, 'extract');
      await mkdir(extractDir, { recursive: true, mode: 0o700 });
      await chmod(extractDir, 0o700);
      await extractArchive(plainArchive, extractDir);
      await validateExtractedTree(extractDir);
      await requireManifest(extractDir);

      const packageData = join(extractDir, 'data');
      const packageStat = await stat(packageData).catch(() => null);
      if (!packageStat?.isDirectory()) throw new CPackageError('invalid-package');

      const backupFile = (await pathIsNonEmptyDir(options.dataDir))
        ? await createPreImportBackup(options.dataDir, options.passphrase, options.backupDir)
        : undefined;

      if (options.mode === 'replace') {
        const oldDir = `${options.dataDir}.replaced-${packageFileStamp()}`;
        let moved = false;
        try {
          if (await pathExists(options.dataDir)) {
            await rename(options.dataDir, oldDir);
            moved = true;
          }
          await rename(packageData, options.dataDir);
          await chmod(options.dataDir, 0o700);
        } catch (error) {
          if (moved) {
            await rename(oldDir, options.dataDir).catch(() => undefined);
          }
          if (error instanceof CPackageError) throw error;
          throw new CPackageError('io-error');
        }
        await rm(oldDir, { recursive: true, force: true });
      } else {
        await mkdir(options.dataDir, { recursive: true, mode: 0o700 });
        await chmod(options.dataDir, 0o700);
        await cp(packageData, options.dataDir, { recursive: true, force: true, filter: shouldCopy });
      }

      return { mode: options.mode, backupFile };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  });
}
