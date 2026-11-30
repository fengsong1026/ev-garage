export type TPackageErrorCode =
  | 'bad-passphrase'
  | 'passphrase-required'
  | 'not-a-package'
  | 'unsafe-archive'
  | 'too-large'
  | 'manifest-unsupported'
  | 'invalid-package'
  | 'backup-failed'
  | 'archive-failed'
  | 'io-error'
  | 'busy';

/** Error with a stable, non-sensitive code safe to return to the local UI. */
export class CPackageError extends Error {
  readonly code: TPackageErrorCode;

  constructor(code: TPackageErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'CPackageError';
    this.code = code;
  }
}
