import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeJsonFile } from '../src/platform/files';
import { isSafeMemberName, packArchive } from '../src/platform/package/archive';
import { createDataPackage, importDataPackage } from '../src/platform/package/data-package';

const PASS = 'test-口令-123';
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'garage-package-'));
  roots.push(root);
  return root;
}

describe('data package', () => {
  it('rejects member paths that could escape the archive', () => {
    expect(isSafeMemberName('data/raw/trip/list/202511.json')).toBe(true);
    expect(isSafeMemberName('../etc/passwd')).toBe(false);
    expect(isSafeMemberName('data/../../secret')).toBe(false);
  });

  it('exports and replaces a version-3 archive, and rejects older versions', async () => {
    const root = await tempRoot();
    const source = join(root, 'source');
    const target = join(root, 'target');
    await writeJsonFile(join(source, 'raw/trip/months.json'), { code: 0, data: { list: [] } });
    await writeJsonFile(join(target, 'raw/charge/months.json'), { code: 0, data: {} });
    const packed = join(root, 'package.tar.gz.enc');
    const manifest = await createDataPackage({ dataDir: source, outFile: packed, passphrase: PASS, encrypt: true });
    expect(manifest.version).toBe(3);

    await expect(
      importDataPackage({ dataDir: target, archivePath: packed, passphrase: 'wrong', mode: 'replace' }),
    ).rejects.toMatchObject({ code: 'bad-passphrase' });
    expect(await readFile(join(target, 'raw/charge/months.json'), 'utf8')).toContain('code');

    const result = await importDataPackage({
      dataDir: target,
      archivePath: packed,
      passphrase: PASS,
      mode: 'replace',
      backupDir: join(root, 'backups'),
    });
    expect(result.backupFile).toBeTruthy();
    expect(await readFile(join(target, 'raw/trip/months.json'), 'utf8')).toContain('list');
    await expect(readFile(join(target, 'raw/charge/months.json'), 'utf8')).rejects.toThrow();

    const legacy = join(root, 'legacy');
    await mkdir(legacy, { mode: 0o700 });
    await writeJsonFile(join(legacy, 'manifest.json'), { format: 'garage-data-package', version: 1 });
    await writeJsonFile(join(legacy, 'data/index/trips.json'), []);
    const legacyArchive = join(root, 'legacy.tar.gz');
    await packArchive(legacy, legacyArchive, ['manifest.json', 'data']);
    await expect(
      importDataPackage({ dataDir: target, archivePath: legacyArchive, passphrase: PASS, mode: 'replace' }),
    ).rejects.toMatchObject({ code: 'manifest-unsupported' });

    const version2 = join(root, 'version2');
    await mkdir(version2, { mode: 0o700 });
    await writeJsonFile(join(version2, 'manifest.json'), { format: 'garage-data-package', version: 2 });
    await writeJsonFile(join(version2, 'data/raw/trip/months.json'), { code: 0, data: {} });
    const version2Archive = join(root, 'version2.tar.gz');
    await packArchive(version2, version2Archive, ['manifest.json', 'data']);
    await expect(
      importDataPackage({ dataDir: target, archivePath: version2Archive, passphrase: PASS, mode: 'replace' }),
    ).rejects.toMatchObject({ code: 'manifest-unsupported' });
  });

  it('rejects an archive that contains a symlink', async () => {
    const root = await tempRoot();
    const staging = join(root, 'stage');
    await mkdir(join(staging, 'data'), { recursive: true, mode: 0o700 });
    await writeJsonFile(join(staging, 'manifest.json'), { format: 'garage-data-package', version: 3 });
    await writeFile(join(staging, 'data', 'note.txt'), 'x', { mode: 0o600 });
    await symlink('note.txt', join(staging, 'data', 'link.txt'));
    const archive = join(root, 'linked.tar.gz');
    await packArchive(staging, archive);
    await expect(
      importDataPackage({ dataDir: join(root, 'dest'), archivePath: archive, passphrase: PASS, mode: 'replace' }),
    ).rejects.toMatchObject({ code: 'unsafe-archive' });
  });
});
