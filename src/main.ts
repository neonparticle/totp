import { app, BrowserWindow, ipcMain, dialog, nativeTheme, clipboard } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { authenticator } from 'otplib';
import { loadAccounts, mergeAccounts, openAccounts, saveAccounts, store, TOTPAccount } from './accounts';
import { BackupFile, decryptBackup, encryptBackup, parseBackupFile } from './backup';
import { setupUpdater } from './updater';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  const savedBounds = store.get('windowBounds');
  
  mainWindow = new BrowserWindow({
    width: savedBounds?.width || 440,
    height: savedBounds?.height || 680,
    x: savedBounds?.x,
    y: savedBounds?.y,
    minWidth: 380,
    minHeight: 500,
    frame: false,
    transparent: false,
    backgroundColor: '#070504',
    titleBarStyle: 'hidden',
    titleBarOverlay: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    icon: path.join(__dirname, '../assets/icon.ico')
  });

  mainWindow.loadFile(path.join(__dirname, '../src/renderer/index.html'));

  // Save window bounds on resize/move
  const saveBounds = () => {
    if (mainWindow && !mainWindow.isMaximized() && !mainWindow.isMinimized()) {
      store.set('windowBounds', mainWindow.getBounds());
    }
  };

  mainWindow.on('resized', saveBounds);
  mainWindow.on('moved', saveBounds);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('get-accounts', (): TOTPAccount[] => {
  return loadAccounts();
});

ipcMain.handle('add-account', (_event, account: Omit<TOTPAccount, 'id' | 'createdAt'>): TOTPAccount => {
  const accounts = loadAccounts();
  const newAccount: TOTPAccount = {
    ...account,
    id: crypto.randomUUID(),
    createdAt: Date.now()
  };
  accounts.push(newAccount);
  saveAccounts(accounts);
  return newAccount;
});

ipcMain.handle('delete-account', (_event, id: string): boolean => {
  const accounts = loadAccounts();
  const filtered = accounts.filter(acc => acc.id !== id);
  saveAccounts(filtered);
  return true;
});

ipcMain.handle('update-account-password', (_event, id: string, password: string): boolean => {
  const accounts = loadAccounts();
  const account = accounts.find(acc => acc.id === id);
  if (account) {
    account.password = password;
    saveAccounts(accounts);
    return true;
  }
  return false;
});

ipcMain.handle('reorder-accounts', (_event, orderedIds: string[]): boolean => {
  const accounts = loadAccounts();
  const reordered: TOTPAccount[] = [];
  
  for (const id of orderedIds) {
    const account = accounts.find(acc => acc.id === id);
    if (account) {
      reordered.push(account);
    }
  }
  
  // Add any accounts that weren't in the ordered list (shouldn't happen, but safety)
  for (const account of accounts) {
    if (!reordered.find(a => a.id === account.id)) {
      reordered.push(account);
    }
  }
  
  saveAccounts(reordered);
  return true;
});

ipcMain.handle('generate-totp', (_event, secret: string): { current: string; next: string } => {
  try {
    const current = authenticator.generate(secret);
    
    // Generate next code by creating a TOTP for 30 seconds in the future
    // We need to calculate what the code will be in the next time window
    const step = 30;
    const now = Math.floor(Date.now() / 1000);
    const currentWindow = Math.floor(now / step);
    const nextWindowStart = (currentWindow + 1) * step * 1000; // ms timestamp for start of next window
    
    // Must be an authenticator clone: otplib's totp doesn't base32-decode the secret
    const nextTotp = authenticator.clone();
    nextTotp.options = { epoch: nextWindowStart };
    const next = nextTotp.generate(secret);
    
    return { current, next };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error('TOTP generation error:', errorMessage);
    // Return the current code at minimum if we can
    try {
      const current = authenticator.generate(secret);
      return { current, next: current };
    } catch {
      return { current: '------', next: '------' };
    }
  }
});

ipcMain.handle('get-time-remaining', (): { remaining: number; window: number } => {
  const step = 30;
  const now = Math.floor(Date.now() / 1000);
  return {
    remaining: step - (now % step),
    window: Math.floor(now / step)
  };
});

ipcMain.handle('parse-otpauth-uri', (_event, uri: string): { name: string; issuer: string; secret: string } | null => {
  try {
    const url = new URL(uri);
    if (url.protocol !== 'otpauth:') return null;
    
    const secret = url.searchParams.get('secret') || '';
    const issuer = url.searchParams.get('issuer') || '';
    const pathParts = decodeURIComponent(url.pathname).split(':');
    const name = pathParts.length > 1 ? pathParts[1] : pathParts[0].replace(/^\/+/, '');
    
    return { name, issuer: issuer || pathParts[0].replace(/^\/+/, ''), secret };
  } catch {
    return null;
  }
});

ipcMain.handle('select-qr-image', async (): Promise<string | null> => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'] }]
  });
  
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  
  return result.filePaths[0];
});

ipcMain.handle('read-qr-from-clipboard', async (): Promise<{ name: string; issuer: string; secret: string } | null> => {
  try {
    const image = clipboard.readImage();
    if (image.isEmpty()) {
      return null;
    }

    const jsQR = require('jsqr') as typeof import('jsqr')['default'];
    const { width, height } = image.getSize();
    const bitmap = image.toBitmap();
    const imageData = new Uint8ClampedArray(bitmap);
    const qrResult = jsQR(imageData, width, height);
    const uri: string | undefined = qrResult?.data;

    if (!uri || !uri.startsWith('otpauth://')) {
      return null;
    }

    const url = new URL(uri);
    if (url.protocol !== 'otpauth:') return null;

    const secret = url.searchParams.get('secret') || '';
    const issuer = url.searchParams.get('issuer') || '';
    const pathParts = decodeURIComponent(url.pathname).split(':');
    const name = pathParts.length > 1 ? pathParts[1] : pathParts[0].replace(/^\/+/, '');

    return { name, issuer: issuer || pathParts[0].replace(/^\/+/, ''), secret };
  } catch (error) {
    console.error('Failed to read QR from clipboard:', error);
    return null;
  }
});

// Google Authenticator Migration Parser
// The otpauth-migration:// URI contains protobuf-encoded data
ipcMain.handle('parse-google-migration', (_event, uri: string): { name: string; issuer: string; secret: string }[] | null => {
  try {
    if (!uri.startsWith('otpauth-migration://offline?data=')) {
      return null;
    }

    const dataParam = uri.replace('otpauth-migration://offline?data=', '');
    const decoded = Buffer.from(decodeURIComponent(dataParam), 'base64');
    
    function readVarint(buf: Buffer, pos: number): { value: number; bytesRead: number } {
      let value = 0;
      let shift = 0;
      let bytesRead = 0;
      while (pos + bytesRead < buf.length) {
        const byte = buf[pos + bytesRead];
        bytesRead++;
        value |= (byte & 0x7f) << shift;
        if ((byte & 0x80) === 0) break;
        shift += 7;
        if (shift > 35) break; // guard against malformed varints
      }
      if (bytesRead === 0) bytesRead = 1; // never return 0 to prevent infinite loops
      return { value, bytesRead };
    }

    // Helper to skip a field based on wire type
    function skipField(buf: Buffer, pos: number, wireType: number): number {
      if (wireType === 0) { // Varint
        const { bytesRead } = readVarint(buf, pos);
        return pos + bytesRead;
      } else if (wireType === 1) { // 64-bit
        return pos + 8;
      } else if (wireType === 2) { // Length-delimited
        const { value: length, bytesRead } = readVarint(buf, pos);
        return pos + bytesRead + length;
      } else if (wireType === 5) { // 32-bit
        return pos + 4;
      }
      return pos + 1; // Unknown, skip 1 byte
    }

    // Parse the protobuf
    const accounts: { name: string; issuer: string; secret: string }[] = [];
    let offset = 0;
    
    while (offset < decoded.length) {
      const prevOffset = offset;
      const { value: tag, bytesRead: tagBytes } = readVarint(decoded, offset);
      offset += tagBytes;
      
      const fieldNumber = tag >> 3;
      const wireType = tag & 0x07;
      
      if (fieldNumber === 1 && wireType === 2) {
        const { value: length, bytesRead: lenBytes } = readVarint(decoded, offset);
        offset += lenBytes;
        
        const endOffset = Math.min(offset + length, decoded.length);
        let secret = '';
        let name = '';
        let issuer = '';
        
        while (offset < endOffset) {
          const innerPrev = offset;
          const { value: innerTag, bytesRead: innerTagBytes } = readVarint(decoded, offset);
          offset += innerTagBytes;
          
          const innerFieldNumber = innerTag >> 3;
          const innerWireType = innerTag & 0x07;
          
          if (innerWireType === 2) {
            const { value: innerLength, bytesRead: innerLenBytes } = readVarint(decoded, offset);
            offset += innerLenBytes;
            
            if (innerFieldNumber === 1) {
              const secretBytes = decoded.slice(offset, offset + innerLength);
              secret = base32Encode(secretBytes);
            } else if (innerFieldNumber === 2) {
              const nameStr = decoded.slice(offset, offset + innerLength).toString('utf-8');
              if (nameStr.includes(':')) {
                const parts = nameStr.split(':');
                if (!issuer) issuer = parts[0].trim();
                name = parts.slice(1).join(':').trim();
              } else {
                name = nameStr;
              }
            } else if (innerFieldNumber === 3) {
              issuer = decoded.slice(offset, offset + innerLength).toString('utf-8');
            }
            offset += innerLength;
          } else {
            offset = skipField(decoded, offset, innerWireType);
          }
          if (offset <= innerPrev) break; // no progress — bail out
        }
        
        if (secret && (name || issuer)) {
          accounts.push({
            name: name || 'Unknown',
            issuer: issuer || 'Unknown',
            secret
          });
        }
      } else {
        offset = skipField(decoded, offset, wireType);
      }
      if (offset <= prevOffset) break; // no progress — bail out
    }
    
    return accounts.length > 0 ? accounts : null;
  } catch (error) {
    console.error('Failed to parse Google migration URI:', error);
    return null;
  }
});

// Base32 encoding helper
function base32Encode(buffer: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let result = '';
  let bits = 0;
  let value = 0;
  
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  
  if (bits > 0) {
    result += alphabet[(value << (5 - bits)) & 31];
  }
  
  return result;
}

ipcMain.handle('import-accounts-batch', async (_event, accounts: { name: string; issuer: string; secret: string }[]): Promise<TOTPAccount[]> => {
  const existingAccounts = loadAccounts();
  const newAccounts: TOTPAccount[] = [];
  
  for (const account of accounts) {
    const newAccount: TOTPAccount = {
      ...account,
      id: crypto.randomUUID(),
      createdAt: Date.now()
    };
    existingAccounts.push(newAccount);
    newAccounts.push(newAccount);
  }
  
  saveAccounts(existingAccounts);
  return newAccounts;
});

// Encrypted backup, for moving accounts to another computer
const BACKUP_FILTERS = [{ name: 'TOTP Backup', extensions: ['totpbackup'] }];

ipcMain.handle('export-backup', async (_event, passphrase: string): Promise<{ count: number } | null> => {
  const accounts = loadAccounts();
  const date = new Date().toLocaleDateString('sv'); // YYYY-MM-DD in local time
  const result = await dialog.showSaveDialog(mainWindow!, {
    defaultPath: path.join(app.getPath('documents'), `totp-${date}.totpbackup`),
    filters: BACKUP_FILTERS
  });
  if (result.canceled || !result.filePath) return null;

  const backup = await encryptBackup(accounts.map(({ id, ...account }) => account), passphrase);
  await fs.promises.writeFile(result.filePath, JSON.stringify(backup, null, 2), 'utf8');
  return { count: accounts.length };
});

let selectedBackup: BackupFile | null = null;

ipcMain.handle('select-backup', async (): Promise<{ fileName: string; valid: boolean } | null> => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    properties: ['openFile'],
    filters: BACKUP_FILTERS
  });
  if (result.canceled || result.filePaths.length === 0) return null;

  selectedBackup = parseBackupFile(await fs.promises.readFile(result.filePaths[0], 'utf8'));
  return { fileName: path.basename(result.filePaths[0]), valid: selectedBackup !== null };
});

// Returns null if the password is wrong (or the file is damaged)
ipcMain.handle('import-backup', async (_event, passphrase: string): Promise<{ accounts: TOTPAccount[]; imported: number; skipped: number } | null> => {
  if (!selectedBackup) return null;

  let incoming;
  try {
    incoming = await decryptBackup(selectedBackup, passphrase);
  } catch {
    return null;
  }

  const accounts = loadAccounts();
  const imported = mergeAccounts(accounts, incoming);
  saveAccounts(accounts);
  selectedBackup = null;
  return { accounts, imported, skipped: incoming.length - imported };
});

// Window controls
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});
ipcMain.on('window-close', () => mainWindow?.close());

app.whenReady().then(() => {
  if (!openAccounts()) {
    app.quit();
    return;
  }
  createWindow();
  setupUpdater();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
