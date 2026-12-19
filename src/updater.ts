import { app, BrowserWindow, ipcMain, net, shell } from 'electron';
import { autoUpdater } from 'electron-updater';

const REPO = 'neonparticle/totp'; // keep in sync with build.publish in package.json
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'downloading' | 'ready' | 'available' | 'current' | 'error' | 'disabled';
  appVersion: string;
  newVersion?: string;
}

// Only the Windows installer build can replace itself. The portable exe has no
// install location, and macOS refuses to self-update apps that aren't signed,
// so those builds are told about new versions and sent to the download page.
const canSelfInstall = process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE;

let status: UpdateStatus = {
  state: app.isPackaged ? 'idle' : 'disabled',
  appVersion: app.getVersion()
};

function setStatus(state: UpdateStatus['state'], newVersion?: string): void {
  status = { state, newVersion, appVersion: app.getVersion() };
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('update-status', status);
  }
}

function isNewer(candidate: string, current: string): boolean {
  return candidate.localeCompare(current, undefined, { numeric: true }) > 0;
}

async function checkLatestRelease(): Promise<void> {
  const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
  if (!response.ok) throw new Error(`GitHub responded with ${response.status}`);
  const version = String((await response.json()).tag_name).replace(/^v/, '');
  if (isNewer(version, app.getVersion())) {
    setStatus('available', version);
  } else {
    setStatus('current');
  }
}

async function checkForUpdates(): Promise<void> {
  // Don't restart a check that is running, or discard an update already downloaded
  if (['disabled', 'checking', 'downloading', 'ready'].includes(status.state)) return;

  setStatus('checking');
  try {
    if (canSelfInstall) {
      await autoUpdater.checkForUpdates(); // the events below report the result
    } else {
      await checkLatestRelease();
    }
  } catch (error) {
    console.error('Update check failed:', error);
    setStatus('error');
  }
}

export function setupUpdater(): void {
  ipcMain.handle('get-update-status', () => status);
  ipcMain.handle('check-for-updates', checkForUpdates);
  ipcMain.handle('apply-update', async () => {
    if (status.state === 'ready') {
      autoUpdater.quitAndInstall(true, true);
    } else {
      await shell.openExternal(`https://github.com/${REPO}/releases/latest`);
    }
  });

  if (!app.isPackaged) return;

  if (canSelfInstall) {
    autoUpdater.on('update-available', info => setStatus('downloading', info.version));
    autoUpdater.on('update-not-available', () => setStatus('current'));
    autoUpdater.on('update-downloaded', info => setStatus('ready', info.version));
    autoUpdater.on('error', () => setStatus('error'));
  }

  checkForUpdates();
  setInterval(checkForUpdates, CHECK_INTERVAL_MS);
}
