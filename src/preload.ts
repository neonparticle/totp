import { contextBridge, ipcRenderer } from 'electron';
import type { UpdateStatus } from './updater';

interface TOTPAccount {
  id: string;
  name: string;
  issuer: string;
  secret: string;
  password?: string;
  createdAt: number;
}

interface ElectronAPI {
  getAccounts: () => Promise<TOTPAccount[]>;
  addAccount: (account: { name: string; issuer: string; secret: string; password?: string }) => Promise<TOTPAccount>;
  deleteAccount: (id: string) => Promise<boolean>;
  updateAccountPassword: (id: string, password: string) => Promise<boolean>;
  reorderAccounts: (orderedIds: string[]) => Promise<boolean>;
  generateTOTP: (secret: string) => Promise<{ current: string; next: string }>;
  getTimeRemaining: () => Promise<{ remaining: number; window: number }>;
  parseOtpauthUri: (uri: string) => Promise<{ name: string; issuer: string; secret: string } | null>;
  parseGoogleMigration: (uri: string) => Promise<{ name: string; issuer: string; secret: string }[] | null>;
  importAccountsBatch: (accounts: { name: string; issuer: string; secret: string }[]) => Promise<TOTPAccount[]>;
  selectQRImage: () => Promise<string | null>;
  readQRFromClipboard: () => Promise<{ name: string; issuer: string; secret: string } | null>;
  exportBackup: (passphrase: string) => Promise<{ count: number } | null>;
  selectBackup: () => Promise<{ fileName: string; valid: boolean } | null>;
  importBackup: (passphrase: string) => Promise<{ accounts: TOTPAccount[]; imported: number; skipped: number } | null>;
  getUpdateStatus: () => Promise<UpdateStatus>;
  checkForUpdates: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  onUpdateStatus: (callback: (status: UpdateStatus) => void) => void;
  windowMinimize: () => void;
  windowMaximize: () => void;
  windowClose: () => void;
}

const api: ElectronAPI = {
  getAccounts: () => ipcRenderer.invoke('get-accounts'),
  addAccount: (account) => ipcRenderer.invoke('add-account', account),
  deleteAccount: (id) => ipcRenderer.invoke('delete-account', id),
  updateAccountPassword: (id, password) => ipcRenderer.invoke('update-account-password', id, password),
  reorderAccounts: (orderedIds) => ipcRenderer.invoke('reorder-accounts', orderedIds),
  generateTOTP: (secret) => ipcRenderer.invoke('generate-totp', secret),
  getTimeRemaining: () => ipcRenderer.invoke('get-time-remaining'),
  parseOtpauthUri: (uri) => ipcRenderer.invoke('parse-otpauth-uri', uri),
  parseGoogleMigration: (uri) => ipcRenderer.invoke('parse-google-migration', uri),
  importAccountsBatch: (accounts) => ipcRenderer.invoke('import-accounts-batch', accounts),
  selectQRImage: () => ipcRenderer.invoke('select-qr-image'),
  readQRFromClipboard: () => ipcRenderer.invoke('read-qr-from-clipboard'),
  exportBackup: (passphrase) => ipcRenderer.invoke('export-backup', passphrase),
  selectBackup: () => ipcRenderer.invoke('select-backup'),
  importBackup: (passphrase) => ipcRenderer.invoke('import-backup', passphrase),
  getUpdateStatus: () => ipcRenderer.invoke('get-update-status'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  applyUpdate: () => ipcRenderer.invoke('apply-update'),
  onUpdateStatus: (callback) => {
    ipcRenderer.on('update-status', (_event, status: UpdateStatus) => callback(status));
  },
  windowMinimize: () => ipcRenderer.send('window-minimize'),
  windowMaximize: () => ipcRenderer.send('window-maximize'),
  windowClose: () => ipcRenderer.send('window-close')
};

contextBridge.exposeInMainWorld('electronAPI', api);
