import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decryptFile, encryptFile, isEncryptedFile } from '../src/platform/package/crypto';

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'garage-crypto-test-'));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('package crypto', () => {
  it('round-trips a Unicode passphrase and writes the OpenSSL salted header', async () => {
    const root = await tempRoot();
    const input = join(root, 'input.txt');
    const encrypted = join(root, 'output.enc');
    const decrypted = join(root, 'output.txt');
    await writeFile(input, '轨迹 hello\n', { mode: 0o600 });

    await encryptFile(input, encrypted, '口令-🚗-abc');

    const header = (await readFile(encrypted)).subarray(0, 8).toString('latin1');
    expect(header).toBe('Salted__');
    expect(await isEncryptedFile(encrypted)).toBe(true);
    expect((await stat(encrypted)).mode & 0o777).toBe(0o600);

    await decryptFile(encrypted, decrypted, '口令-🚗-abc');
    expect(await readFile(decrypted, 'utf8')).toBe('轨迹 hello\n');
  });

  it('decrypts a fixture produced by openssl enc -aes-256-cbc -pbkdf2', async () => {
    const root = await tempRoot();
    const encrypted = join(root, 'fixture.enc');
    const decrypted = join(root, 'fixture.txt');
    // printf 'hello garage\n' | openssl enc -aes-256-cbc -pbkdf2 -salt -pass pass:'测试口令-abc'
    await writeFile(encrypted, Buffer.from('U2FsdGVkX1+dOxCvpN+RQfCJZy06oBy4UG8SdVGCn88=', 'base64'), {
      mode: 0o600,
    });

    await decryptFile(encrypted, decrypted, '测试口令-abc');
    expect(await readFile(decrypted, 'utf8')).toBe('hello garage\n');
  });

  it('rejects a wrong passphrase without leaving plaintext behind', async () => {
    const root = await tempRoot();
    const input = join(root, 'input.txt');
    const encrypted = join(root, 'output.enc');
    const decrypted = join(root, 'output.txt');
    await writeFile(input, 'secret trip data\n', { mode: 0o600 });
    await encryptFile(input, encrypted, 'correct-passphrase');

    await expect(decryptFile(encrypted, decrypted, 'wrong-passphrase')).rejects.toMatchObject({
      code: 'bad-passphrase',
    });
    await expect(stat(decrypted)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects files without the salted header', async () => {
    const root = await tempRoot();
    const plain = join(root, 'plain.txt');
    const output = join(root, 'output.txt');
    await writeFile(plain, 'not encrypted', { mode: 0o600 });

    expect(await isEncryptedFile(plain)).toBe(false);
    await expect(decryptFile(plain, output, 'whatever')).rejects.toMatchObject({
      code: 'not-a-package',
    });
  });
});
