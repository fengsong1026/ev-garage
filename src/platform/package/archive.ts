import { spawn } from 'node:child_process';
import { chmod, lstat, open, readdir, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { CPackageError } from './error';

export const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;
export const MAX_EXTRACTED_BYTES = 4 * 1024 * 1024 * 1024;
export const MAX_MEMBERS = 200_000;

const TAR_ENV = {
  ...process.env,
  LANG: 'C',
  LC_ALL: 'C',
  COPYFILE_DISABLE: '1',
};

interface ITarResult {
  stdout: string;
}

function runTar(args: string[]): Promise<ITarResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('tar', args, { env: TAR_ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    child.stdout?.on('data', (chunk: Buffer) => stdout.push(Buffer.from(chunk)));
    child.stderr?.on('data', () => {
      // Drain stderr; never surface tar output (it can contain file paths).
    });
    child.on('error', () => reject(new CPackageError('archive-failed')));
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise({ stdout: Buffer.concat(stdout).toString('utf8') });
        return;
      }
      reject(new CPackageError('archive-failed'));
    });
  });
}

function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Members must be a manifest at the root or files under data/. */
export function isSafeMemberName(name: string): boolean {
  if (!name || hasControlCharacters(name)) return false;
  if (name.includes('\\') || name.startsWith('/')) return false;
  const normalized = name.replace(/^\.\//, '').replace(/\/+$/, '');
  if (normalized === '' || normalized === '.') return true;
  if (normalized === 'manifest.json' || normalized === 'data') return true;
  if (!normalized.startsWith('data/')) return false;
  return normalized.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

export async function isGzipFile(path: string): Promise<boolean> {
  const handle = await open(path, 'r');
  try {
    const magic = Buffer.alloc(2);
    const { bytesRead } = await handle.read(magic, 0, magic.length, 0);
    return bytesRead === 2 && magic[0] === 0x1f && magic[1] === 0x8b;
  } finally {
    await handle.close();
  }
}

/** Create a gzip tar from the given members, relative to `root`. */
export async function packArchive(
  root: string,
  outPath: string,
  members: readonly string[] = ['manifest.json', 'data'],
): Promise<void> {
  await runTar(['-czf', outPath, '-C', root, ...members]);
  await chmod(outPath, 0o600);
}

/**
 * Validate archive members before extraction: safe names, only regular files
 * and directories (no symlinks/hardlinks/devices), bounded member count.
 */
export async function listArchive(archivePath: string): Promise<string[]> {
  const { stdout } = await runTar(['-tzf', archivePath]);
  const names = stdout.split('\n').filter((line) => line.length > 0);
  if (names.length === 0) throw new CPackageError('invalid-package');
  if (names.length > MAX_MEMBERS) throw new CPackageError('too-large');
  for (const name of names) {
    if (!isSafeMemberName(name)) throw new CPackageError('unsafe-archive');
  }

  const verbose = await runTar(['-tvzf', archivePath]);
  let declaredBytes = 0;
  for (const line of verbose.stdout.split('\n')) {
    if (!line) continue;
    const kind = line[0];
    if (kind !== '-' && kind !== 'd') throw new CPackageError('unsafe-archive');
    const size = Number(line.trim().split(/\s+/)[4]);
    if (Number.isFinite(size)) declaredBytes += size;
    if (declaredBytes > MAX_EXTRACTED_BYTES) throw new CPackageError('too-large');
  }
  return names;
}

export async function extractArchive(archivePath: string, destDir: string): Promise<void> {
  await runTar(['-xzf', archivePath, '-C', destDir]);
}

interface ITreeTotals {
  bytes: number;
  files: number;
}

async function walkTree(dir: string, rootReal: string, totals: ITreeTotals, strict: boolean): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(dir, entry.name);
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      if (strict) throw new CPackageError('unsafe-archive');
      continue;
    }
    if (info.isDirectory()) {
      await chmod(full, 0o700);
      await walkTree(full, rootReal, totals, strict);
      continue;
    }
    if (!info.isFile()) {
      if (strict) throw new CPackageError('unsafe-archive');
      continue;
    }
    if (strict) {
      const resolved = await realpath(full);
      if (resolved !== rootReal && !resolved.startsWith(`${rootReal}${sep}`)) {
        throw new CPackageError('unsafe-archive');
      }
      totals.bytes += info.size;
      totals.files += 1;
      if (totals.bytes > MAX_EXTRACTED_BYTES || totals.files > MAX_MEMBERS) {
        throw new CPackageError('too-large');
      }
    }
    await chmod(full, 0o600);
  }
}

/** Reject links and oversized trees, and normalize permissions to 0700/0600. */
export async function validateExtractedTree(root: string): Promise<ITreeTotals> {
  const totals: ITreeTotals = { bytes: 0, files: 0 };
  await chmod(root, 0o700);
  await walkTree(root, await realpath(root), totals, true);
  return totals;
}

/** Normalize an existing data directory without failing on pre-existing links. */
export async function normalizeTreePermissions(root: string): Promise<void> {
  await chmod(root, 0o700);
  const totals: ITreeTotals = { bytes: 0, files: 0 };
  await walkTree(root, await realpath(root), totals, false);
}
