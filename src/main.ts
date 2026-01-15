import { app, BrowserWindow, ipcMain, dialog, nativeTheme } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import Store from 'electron-store';
import { authenticator } from 'otplib';

interface TOTPAccount {
  id: string;
  name: string;
  issuer: string;
  secret: string;
  password?: string;
  createdAt: number;
}

interface StoreSchema {
  accounts: TOTPAccount[];
}

const store = new Store<StoreSchema>({
  defaults: {
    accounts: []
  },
  encryptionKey: 'totp-secure-key-2024'
});

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 680,
    minWidth: 380,
    minHeight: 500,
    frame: false,
    transparent: false,
    backgroundColor: '#0a0a0f',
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('get-accounts', (): TOTPAccount[] => {
  return store.get('accounts');
});

ipcMain.handle('add-account', (_event, account: Omit<TOTPAccount, 'id' | 'createdAt'>): TOTPAccount => {
  const accounts = store.get('accounts');
  const newAccount: TOTPAccount = {
    ...account,
    id: crypto.randomUUID(),
    createdAt: Date.now()
  };
  accounts.push(newAccount);
  store.set('accounts', accounts);
  return newAccount;
});

ipcMain.handle('delete-account', (_event, id: string): boolean => {
  const accounts = store.get('accounts');
  const filtered = accounts.filter(acc => acc.id !== id);
  store.set('accounts', filtered);
  return true;
});

ipcMain.handle('update-account-password', (_event, id: string, password: string): boolean => {
  const accounts = store.get('accounts');
  const account = accounts.find(acc => acc.id === id);
  if (account) {
    account.password = password;
    store.set('accounts', accounts);
    return true;
  }
  return false;
});

ipcMain.handle('generate-totp', (_event, secret: string): string => {
  try {
    return authenticator.generate(secret);
  } catch {
    return '------';
  }
});

ipcMain.handle('get-time-remaining', (): number => {
  return authenticator.timeRemaining();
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

// Google Authenticator Migration Parser
// The otpauth-migration:// URI contains protobuf-encoded data
ipcMain.handle('parse-google-migration', (_event, uri: string): { name: string; issuer: string; secret: string }[] | null => {
  try {
    if (!uri.startsWith('otpauth-migration://offline?data=')) {
      return null;
    }

    const dataParam = uri.replace('otpauth-migration://offline?data=', '');
    const decoded = Buffer.from(decodeURIComponent(dataParam), 'base64');
    
    // Parse the protobuf manually (simplified parser for Google Authenticator format)
    const accounts: { name: string; issuer: string; secret: string }[] = [];
    let offset = 0;
    
    while (offset < decoded.length) {
      // Read field tag
      const tag = decoded[offset];
      offset++;
      
      if (tag === 0x0a) { // Field 1 (otp_parameters), wire type 2 (length-delimited)
        // Read length (varint)
        let length = 0;
        let shift = 0;
        while (offset < decoded.length) {
          const byte = decoded[offset];
          offset++;
          length |= (byte & 0x7f) << shift;
          if ((byte & 0x80) === 0) break;
          shift += 7;
        }
        
        // Parse the nested message
        const endOffset = offset + length;
        let secret = '';
        let name = '';
        let issuer = '';
        
        while (offset < endOffset) {
          const innerTag = decoded[offset];
          offset++;
          
          // Read length for length-delimited fields
          let innerLength = 0;
          let innerShift = 0;
          while (offset < decoded.length) {
            const byte = decoded[offset];
            offset++;
            innerLength |= (byte & 0x7f) << innerShift;
            if ((byte & 0x80) === 0) break;
            innerShift += 7;
          }
          
          if (innerTag === 0x0a) { // Field 1: secret (bytes)
            const secretBytes = decoded.slice(offset, offset + innerLength);
            secret = base32Encode(secretBytes);
            offset += innerLength;
          } else if (innerTag === 0x12) { // Field 2: name (string)
            const nameStr = decoded.slice(offset, offset + innerLength).toString('utf-8');
            // Name often contains "issuer:account" format
            if (nameStr.includes(':')) {
              const parts = nameStr.split(':');
              if (!issuer) issuer = parts[0].trim();
              name = parts.slice(1).join(':').trim();
            } else {
              name = nameStr;
            }
            offset += innerLength;
          } else if (innerTag === 0x1a) { // Field 3: issuer (string)
            issuer = decoded.slice(offset, offset + innerLength).toString('utf-8');
            offset += innerLength;
          } else {
            // Skip unknown fields
            offset += innerLength;
          }
        }
        
        if (secret && (name || issuer)) {
          accounts.push({
            name: name || 'Unknown',
            issuer: issuer || 'Unknown',
            secret
          });
        }
      } else {
        // Skip other fields - read varint length and skip
        let length = 0;
        let shift = 0;
        if ((tag & 0x07) === 2) { // Length-delimited
          while (offset < decoded.length) {
            const byte = decoded[offset];
            offset++;
            length |= (byte & 0x7f) << shift;
            if ((byte & 0x80) === 0) break;
            shift += 7;
          }
          offset += length;
        } else if ((tag & 0x07) === 0) { // Varint
          while (offset < decoded.length && (decoded[offset] & 0x80) !== 0) {
            offset++;
          }
          offset++;
        }
      }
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
  const existingAccounts = store.get('accounts');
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
  
  store.set('accounts', existingAccounts);
  return newAccounts;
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

app.whenReady().then(createWindow);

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
