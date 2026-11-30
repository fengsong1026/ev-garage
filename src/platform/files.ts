import { createHash } from 'node:crypto';
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Write pretty JSON atomically with directory 0700 and file 0600. */
export async function writeJsonFile(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tempPath = `${path}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await chmod(tempPath, 0o600);
  await rename(tempPath, path);
  await chmod(path, 0o600);
}

export function safeSegment(value: string, maxLength = 80): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_');
  return (cleaned || '_').slice(0, maxLength);
}

/** Stable directory name for a business id. The hash avoids collisions after sanitizing. */
export function stableDirName(id: string): string {
  const hash = createHash('sha1').update(id).digest('hex').slice(0, 8);
  return `${safeSegment(id)}-${hash}`;
}
