import * as crypto from 'crypto';

// Password-encrypted backup files, used to move accounts between machines.
// The KDF parameters are fixed per format version rather than read from the
// file, so a crafted file can't request an absurd amount of memory.

export interface BackupAccount {
  name: string;
  issuer: string;
  secret: string;
  password?: string;
  createdAt?: number;
}

export interface BackupFile {
  format: typeof FORMAT;
  version: 1;
  exportedAt: string;
  salt: string;
  iv: string;
  tag: string;
  data: string;
}

const FORMAT = 'totp-authenticator-backup';
const SCRYPT_OPTIONS = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // NFKC so the same password typed on Windows and macOS yields the same key
    crypto.scrypt(passphrase.normalize('NFKC'), salt, 32, SCRYPT_OPTIONS, (err, key) =>
      err ? reject(err) : resolve(key)
    );
  });
}

export async function encryptBackup(accounts: BackupAccount[], passphrase: string): Promise<BackupFile> {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', await deriveKey(passphrase, salt), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify({ accounts }), 'utf8'), cipher.final()]);

  return {
    format: FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

/** Returns null if the text isn't a backup file this version can read. */
export function parseBackupFile(text: string): BackupFile | null {
  try {
    const file = JSON.parse(text);
    if (file?.format !== FORMAT || file.version !== 1) return null;
    const fields = [file.salt, file.iv, file.tag, file.data];
    return fields.every(field => typeof field === 'string') ? file : null;
  } catch {
    return null;
  }
}

/** Throws if the password is wrong or the file has been damaged. */
export async function decryptBackup(file: BackupFile, passphrase: string): Promise<BackupAccount[]> {
  const key = await deriveKey(passphrase, Buffer.from(file.salt, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'), {
    authTagLength: 16
  });
  decipher.setAuthTag(Buffer.from(file.tag, 'base64'));
  const json = Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]);
  return JSON.parse(json.toString('utf8')).accounts;
}

/** Identifies an account by content, so re-importing a backup doesn't duplicate it. */
export function accountKey(account: BackupAccount): string {
  const secret = account.secret.replace(/[\s=]/g, '').toUpperCase();
  return JSON.stringify([account.issuer, account.name, secret]);
}
