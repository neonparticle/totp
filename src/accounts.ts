import { app, dialog, safeStorage } from 'electron';
import * as crypto from 'crypto';
import * as fs from 'fs';
import Store from 'electron-store';
import { accountKey, BackupAccount } from './backup';

export interface TOTPAccount {
  id: string;
  name: string;
  issuer: string;
  secret: string;
  password?: string;
  createdAt: number;
}

interface StoreSchema {
  /** Accounts encrypted with a key the OS ties to this user, base64. */
  vault?: string;
  /** Accounts protected only by the fixed key below: versions before 1.1.0, or keyCheck pending. */
  accounts?: TOTPAccount[];
  /** Encrypted on one launch and decrypted on the next, to prove the OS key was kept. */
  keyCheck?: string;
  windowBounds?: { width: number; height: number; x?: number; y?: number };
}

// This key is public, so it only obfuscates the file. It has to stay for older
// versions' files to be readable; the vault is what protects the accounts.
export const store = new Store<StoreSchema>({ encryptionKey: 'totp-secure-key-2024' });

const KEY_CHECK = 'key-check';

// Electron writes a newly created key to disk about 10 seconds after startup. If
// the app died before that, anything encrypted with the key would be lost for
// good, so the vault is only used once data from an earlier launch has decrypted.
let keyIsPersisted = false;

function encrypt(text: string): string {
  return safeStorage.encryptString(text).toString('base64');
}

function decrypt(data: string): string {
  return safeStorage.decryptString(Buffer.from(data, 'base64'));
}

/** Adds accounts that are missing, and saved passwords that are missing. Returns how many of either. */
export function mergeAccounts(accounts: TOTPAccount[], incoming: BackupAccount[]): number {
  const known = new Map(accounts.map(account => [accountKey(account), account]));
  let changed = 0;
  for (const account of incoming) {
    const key = accountKey(account);
    const existing = known.get(key);
    if (!existing) {
      const added = { ...account, id: crypto.randomUUID(), createdAt: account.createdAt ?? Date.now() };
      accounts.push(added);
      known.set(key, added);
      changed++;
    } else if (account.password && !existing.password) {
      // Never overwrite a saved password, but don't drop one we're missing
      existing.password = account.password;
      changed++;
    }
  }
  return changed;
}

/** Throws if the vault can't be decrypted. */
export function loadAccounts(): TOTPAccount[] {
  const vault = store.get('vault');
  const unprotected = store.get('accounts') ?? [];
  if (!vault) return unprotected;

  const accounts: TOTPAccount[] = JSON.parse(decrypt(vault));
  // Both exist if an older version of the app was used after the vault was created
  mergeAccounts(accounts, unprotected);
  return accounts;
}

export function saveAccounts(accounts: TOTPAccount[]): void {
  const { vault: _vault, accounts: _accounts, ...rest } = store.store;
  if (!keyIsPersisted) {
    store.store = { ...rest, accounts };
    return;
  }

  const json = JSON.stringify(accounts);
  const vault = encrypt(json);
  if (decrypt(vault) !== json) throw new Error('Encrypted accounts did not read back correctly');
  // A single atomic write, so the old copy never goes before the new one exists
  store.store = { ...rest, vault };
}

function checkKey(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  const previous = store.get('keyCheck');
  try {
    if (previous && decrypt(previous) === KEY_CHECK) return true;
  } catch {
    // The key was lost or replaced since the last launch, so start over
  }
  store.set('keyCheck', encrypt(KEY_CHECK));
  return false;
}

/** Call once the app is ready, before using accounts. Returns false if the app should quit. */
export function openAccounts(): boolean {
  if (store.get('vault')) {
    try {
      loadAccounts();
      keyIsPersisted = true;
    } catch (error) {
      console.error('Failed to decrypt accounts:', error);
      const choice = dialog.showMessageBoxSync({
        type: 'error',
        title: app.getName(),
        message: "Your saved accounts can't be unlocked",
        detail:
          'They can only be opened by the user account and computer that saved them. ' +
          'If you copied them from another computer, use Export backup there instead.\n\n' +
          'Starting fresh keeps the locked file, and lets you import a backup.',
        buttons: ['Quit', 'Start Fresh'],
        defaultId: 0,
        cancelId: 0
      });
      if (choice === 0) return false;
      fs.copyFileSync(store.path, `${store.path}.locked-${Date.now()}`);
      store.clear();
    }
  }

  keyIsPersisted ||= checkKey();
  // Move accounts from an older version into the vault
  if (keyIsPersisted && store.get('accounts')) saveAccounts(loadAccounts());
  return true;
}
