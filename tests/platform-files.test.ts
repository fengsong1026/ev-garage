import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeJsonFile } from '../src/platform/files';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('writeJsonFile', () => {
  it('writes atomically with directory 0700 and file 0600', async () => {
    const root = await mkdtemp(join(tmpdir(), 'garage-files-'));
    roots.push(root);
    const path = join(root, 'nested', 'note.json');
    await writeJsonFile(path, { ok: true });
    expect((await stat(join(root, 'nested'))).mode & 0o777).toBe(0o700);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(join(root, 'nested'))).toEqual(['note.json']);
  });
});
