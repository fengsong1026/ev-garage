import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, open, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { CPackageError } from './error';

/**
 * OpenSSL `enc` compatible container:
 *   "Salted__" + 8-byte salt + AES-256-CBC ciphertext.
 * Key material: PBKDF2-HMAC-SHA256(passphrase, salt, 10000, 48 bytes).
 * This matches `openssl enc -aes-256-cbc -pbkdf2 -salt`.
 */
const SALTED_MAGIC = Buffer.from('Salted__', 'latin1');
const SALT_BYTES = 8;
const HEADER_BYTES = SALTED_MAGIC.length + SALT_BYTES;
const PBKDF2_ITERATIONS = 10_000;
const PBKDF2_DIGEST = 'sha256';
const KEY_BYTES = 32;
const IV_BYTES = 16;

export function deriveKeyIv(passphrase: string, salt: Buffer): { key: Buffer; iv: Buffer } {
  const derived = pbkdf2Sync(
    Buffer.from(passphrase, 'utf8'),
    salt,
    PBKDF2_ITERATIONS,
    KEY_BYTES + IV_BYTES,
    PBKDF2_DIGEST,
  );
  return { key: derived.subarray(0, KEY_BYTES), iv: derived.subarray(KEY_BYTES) };
}

async function readHeader(path: string): Promise<{ salt: Buffer } | null> {
  const handle = await open(path, 'r');
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead !== HEADER_BYTES || !header.subarray(0, SALTED_MAGIC.length).equals(SALTED_MAGIC)) {
      return null;
    }
    return { salt: header.subarray(SALTED_MAGIC.length) };
  } finally {
    await handle.close();
  }
}

/** True when the file starts with the OpenSSL salted container header. */
export async function isEncryptedFile(path: string): Promise<boolean> {
  return (await readHeader(path)) !== null;
}

export async function encryptFile(inputPath: string, outputPath: string, passphrase: string): Promise<void> {
  if (!passphrase) throw new CPackageError('passphrase-required');
  const salt = randomBytes(SALT_BYTES);
  const { key, iv } = deriveKeyIv(passphrase, salt);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  try {
    const output = createWriteStream(outputPath, { mode: 0o600 });
    output.write(Buffer.concat([SALTED_MAGIC, salt]));
    await pipeline(createReadStream(inputPath), cipher, output);
    await chmod(outputPath, 0o600);
  } catch (error) {
    await rm(outputPath, { force: true });
    if (error instanceof CPackageError) throw error;
    throw new CPackageError('io-error');
  }
}

export async function decryptFile(inputPath: string, outputPath: string, passphrase: string): Promise<void> {
  if (!passphrase) throw new CPackageError('passphrase-required');
  const header = await readHeader(inputPath);
  if (!header) throw new CPackageError('not-a-package');
  const { key, iv } = deriveKeyIv(passphrase, header.salt);
  try {
    const decipher = createDecipheriv('aes-256-cbc', key, iv);
    await pipeline(
      createReadStream(inputPath, { start: HEADER_BYTES }),
      decipher,
      createWriteStream(outputPath, { mode: 0o600 }),
    );
    await chmod(outputPath, 0o600);
  } catch (error) {
    await rm(outputPath, { force: true });
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';
    if (code.startsWith('ERR_OSSL')) throw new CPackageError('bad-passphrase');
    if (error instanceof CPackageError) throw error;
    throw new CPackageError('io-error');
  }
}
