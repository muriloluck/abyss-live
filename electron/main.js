import { app, BrowserWindow, desktopCapturer, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import updaterPkg from 'electron-updater';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { autoUpdater } = updaterPkg;
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

let mainWindow = null;
let activeAudioCapture = null;
let pendingSourceId = null;
let tray = null;
let isQuitting = false;
let isQuittingForUpdate = false;
let isCleaningUp = false;
let hasFinishedCleanup = false;

const DEFAULT_SETTINGS = {
  startWithWindows: true,
  minimizeToTray: false
};

let appSettings = { ...DEFAULT_SETTINGS };

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'desktop-settings.json');
}

function loadSettings() {
  try {
    const filePath = getSettingsPath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      appSettings = {
        startWithWindows: typeof parsed.startWithWindows === 'boolean' ? parsed.startWithWindows : DEFAULT_SETTINGS.startWithWindows,
        minimizeToTray: typeof parsed.minimizeToTray === 'boolean' ? parsed.minimizeToTray : DEFAULT_SETTINGS.minimizeToTray
      };
    }
  } catch (err) {
    console.error('Falha ao carregar configurações:', err);
  }
  return appSettings;
}

function saveSettings(next) {
  appSettings = { ...appSettings, ...next };
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getSettingsPath(), JSON.stringify(appSettings, null, 2), 'utf-8');
  } catch (err) {
    console.error('Falha ao salvar configurações:', err);
  }
  return appSettings;
}

function applyStartWithWindows(enabled) {
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: app.getPath('exe')
    });
  }
}

function getTrayIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '../public/icon.ico');
}

function getAppNativeIcon() {
  const iconPath = getTrayIconPath();
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) return img;
  }
  const iconDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAKUlEQVR42mNgGAWjYBSMAiKAwYGBgYHBn4GBgQGJw4AEMDAwMDAwAABkAAH+R38gVQAAAABJRU5ErkJggg==';
  return nativeImage.createFromDataURL(iconDataUrl);
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createTray() {
  if (tray) return tray;
  tray = new Tray(getAppNativeIcon());
  tray.setToolTip('Abyss Live');
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open',
      click: () => showMainWindow()
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => showMainWindow());
  return tray;
}

function loadLoopbackCapture() {
  try {
    return require('loopback-capture');
  } catch (err) {
    try {
      const unpackedAddon = path.join(
        process.resourcesPath || '',
        'app.asar.unpacked',
        'node_modules',
        'loopback-capture',
        'prebuilds',
        `${process.platform}-${process.arch}`,
        'loopback_capture_addon.node'
      );
      if (fs.existsSync(unpackedAddon)) {
        return require(unpackedAddon);
      }
    } catch {}
    console.error('Falha ao carregar loopback-capture:', err);
    return null;
  }
}

function resolveWindowsPids(hwndList) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !hwndList.length) {
      resolve({});
      return;
    }

    const joined = hwndList.join(',');
    const psScript = [
      `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinPid { [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId); }'`,
      `$hwnds = @(${joined})`,
      '$procs = @{}',
      'Get-Process | ForEach-Object { $procs[[int]$_.Id] = $_.ProcessName }',
      '$out = @{}',
      'foreach ($h in $hwnds) {',
      '  [uint32]$wpid = 0',
      '  [WinPid]::GetWindowThreadProcessId([IntPtr][int64]$h, [ref]$wpid) | Out-Null',
      '  if ($wpid -gt 0) {',
      '    $pname = $procs[[int]$wpid]',
      '    $out["$h"] = @{ pid = [int]$wpid; processName = $pname }',
      '  }',
      '}',
      '$out | ConvertTo-Json -Compress'
    ].join('; ');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 10000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({});
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(parsed && typeof parsed === 'object' ? parsed : {});
        } catch {
          resolve({});
        }
      }
    );
  });
}

function stopActiveAudioCapture() {
  if (!activeAudioCapture) return;
  try {
    activeAudioCapture.stop();
  } catch {
    // Ignore stop errors if session already ended
  }
  activeAudioCapture = null;
}

function createWindow() {
  const appIcon = getAppNativeIcon();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    icon: appIcon.isEmpty() ? undefined : appIcon,
    backgroundColor: '#121212',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const devUrl = process.env.ELECTRON_START_URL;
  const distIndex = path.join(__dirname, '../dist/index.html');

  if (app.isPackaged) {
    mainWindow.loadFile(distIndex);
  } else if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL('http://localhost:3000');
  }

  mainWindow.webContents.on('did-start-navigation', (_event, _url, isInPlace) => {
    if (!isInPlace) {
      stopActiveAudioCapture();
    }
  });

  mainWindow.webContents.on('render-process-gone', () => {
    stopActiveAudioCapture();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingAuthUrl) {
      const urlToSend = pendingAuthUrl;
      pendingAuthUrl = null;
      mainWindow.webContents.send('auth:callback', urlToSend);
    }

    const currentVersion = app.getVersion();
    if (app.isPackaged) {
      sendUpdateEvent('update-status', { status: 'checking', currentVersion });
      autoUpdater.checkForUpdates().catch((err) => {
        sendUpdateEvent('update-status', {
          status: 'error',
          currentVersion,
          message: err?.message || String(err)
        });
      });
    } else {
      sendUpdateEvent('update-status', { status: 'dev-skip', currentVersion });
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && !isQuittingForUpdate && appSettings.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    stopActiveAudioCapture();
    mainWindow = null;
  });
}

ipcMain.handle('capture:get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['window', 'screen'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: true
  });

  const selfTitle = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getTitle() : '';
  const filtered = sources.filter((s) => s.name && (s.id.startsWith('screen:') || s.name !== selfTitle));

  const hwnds = [];
  const hwndBySourceId = new Map();

  for (const s of filtered) {
    const match = /^window:(\d+):/.exec(s.id);
    if (match) {
      hwnds.push(match[1]);
      hwndBySourceId.set(s.id, match[1]);
    }
  }

  const pidMap = await resolveWindowsPids(hwnds);

  return filtered.map((s) => {
    const hwnd = hwndBySourceId.get(s.id);
    const procInfo = hwnd ? pidMap[hwnd] : null;
    return {
      id: s.id,
      type: s.id.startsWith('screen:') ? 'screen' : 'window',
      name: s.name,
      thumbnail: s.thumbnail ? s.thumbnail.toDataURL() : '',
      appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.resize({ width: 24, height: 24 }).toDataURL() : null,
      pid: procInfo && procInfo.pid ? procInfo.pid : null,
      processName: procInfo && procInfo.processName ? procInfo.processName : ''
    };
  });
});

ipcMain.handle('audio-capture:start', (_event, pid) => {
  stopActiveAudioCapture();

  if (process.platform !== 'win32') {
    return { ok: false, error: 'Captura de áudio isolada por processo requer Windows 10/11 (build 20348+).' };
  }

  const numericPid = Number(pid);
  if (!Number.isInteger(numericPid) || numericPid <= 0) {
    return { ok: false, error: 'PID do processo inválido para captura de áudio.' };
  }

  const mod = loadLoopbackCapture();
  if (!mod || !mod.LoopbackCapture) {
    return { ok: false, error: 'Módulo nativo loopback-capture não disponível.' };
  }

  try {
    const capture = new mod.LoopbackCapture();
    capture.start(numericPid, (chunk) => {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isDestroyed() &&
        chunk &&
        chunk.length > 0
      ) {
        mainWindow.webContents.send('audio-capture:data', chunk);
      }
    });
    activeAudioCapture = capture;
    return { ok: true };
  } catch (err) {
    stopActiveAudioCapture();
    return { ok: false, error: err && err.message ? err.message : 'Erro ao iniciar WASAPI Process Loopback.' };
  }
});

ipcMain.handle('capture:set-pending-source', (_event, sourceId) => {
  pendingSourceId = typeof sourceId === 'string' && sourceId ? sourceId : null;
  return { ok: true };
});

ipcMain.handle('audio-capture:stop', () => {
  stopActiveAudioCapture();
  return { ok: true };
});

function sendUpdateEvent(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.on('checking-for-update', () => {
    sendUpdateEvent('update-checking');
    sendUpdateEvent('update-status', {
      status: 'checking',
      currentVersion: app.getVersion()
    });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateEvent('update-available', { version: info?.version || '' });
    sendUpdateEvent('update-status', {
      status: 'available',
      currentVersion: app.getVersion(),
      latestVersion: info?.version || ''
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateEvent('update-not-available');
    sendUpdateEvent('update-status', {
      status: 'up-to-date',
      currentVersion: app.getVersion()
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.round(progress?.percent || 0);
    sendUpdateEvent('update-progress', { percent });
    sendUpdateEvent('update-status', {
      status: 'downloading',
      currentVersion: app.getVersion(),
      percent
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateEvent('update-downloaded', { version: info?.version || '' });
    sendUpdateEvent('update-status', {
      status: 'downloaded',
      currentVersion: app.getVersion(),
      latestVersion: info?.version || ''
    });
  });

  autoUpdater.on('error', (err) => {
    const message = err?.message || String(err);
    sendUpdateEvent('update-error', { message });
    sendUpdateEvent('update-status', {
      status: 'error',
      currentVersion: app.getVersion(),
      message
    });
  });
}

ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

ipcMain.handle('app:get-version', () => {
  return app.getVersion();
});

ipcMain.handle('update:check', async () => {
  const currentVersion = app.getVersion();
  if (!app.isPackaged) {
    sendUpdateEvent('update-status', { status: 'dev-skip', currentVersion });
    return { ok: true, devSkip: true };
  }
  try {
    sendUpdateEvent('update-status', { status: 'checking', currentVersion });
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err) {
    const message = err?.message || String(err);
    sendUpdateEvent('update-status', { status: 'error', currentVersion, message });
    return { ok: false, error: message };
  }
});

ipcMain.handle('update:install', () => {
  if (!app.isPackaged) {
    return { ok: false, error: 'Disponível apenas no app empacotado.' };
  }
  isQuittingForUpdate = true;
  isQuitting = true;
  stopActiveAudioCapture();
  autoUpdater.quitAndInstall(false, true);
  return { ok: true };
});

ipcMain.handle('settings:get', () => {
  return appSettings;
});

ipcMain.handle('settings:set-start-with-windows', (_event, enabled) => {
  const value = Boolean(enabled);
  saveSettings({ startWithWindows: value });
  applyStartWithWindows(value);
  return { ok: true, settings: appSettings };
});

ipcMain.handle('settings:set-minimize-to-tray', (_event, enabled) => {
  const value = Boolean(enabled);
  saveSettings({ minimizeToTray: value });
  if (value && !tray) {
    createTray();
  }
  return { ok: true, settings: appSettings };
});

ipcMain.handle('check-for-updates', async () => {
  if (!app.isPackaged) {
    return { ok: false, error: 'Disponível apenas no app empacotado.' };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err) {
    const message = err && err.message ? err.message : 'Erro ao verificar atualização.';
    sendUpdateEvent('update-error', { message });
    return { ok: false, error: message };
  }
});

ipcMain.handle('download-update', async () => {
  if (!app.isPackaged) {
    return { ok: false, error: 'Disponível apenas no app empacotado.' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    const message = err && err.message ? err.message : 'Erro ao baixar atualização.';
    sendUpdateEvent('update-error', { message });
    return { ok: false, error: message };
  }
});

ipcMain.handle('install-update', () => {
  if (!app.isPackaged) {
    return { ok: false, error: 'Disponível apenas no app empacotado.' };
  }
  isQuittingForUpdate = true;
  isQuitting = true;
  stopActiveAudioCapture();
  autoUpdater.quitAndInstall(true, true);
  return { ok: true };
});

let pendingAuthUrl = null;

function dispatchAuthCallback(url) {
  if (typeof url !== 'string' || !url.startsWith('abysslive://')) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('auth:callback', url);
  } else {
    pendingAuthUrl = url;
  }
}

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient('abysslive', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('abysslive');
}

ipcMain.handle('shell:open-external', async (_event, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) {
    await shell.openExternal(url);
    return { ok: true };
  }
  return { ok: false, error: 'URL inválida.' };
});

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const authArg = Array.isArray(commandLine) ? commandLine.find((arg) => typeof arg === 'string' && arg.startsWith('abysslive://')) : null;
    if (authArg) {
      dispatchAuthCallback(authArg);
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('open-url', (event, url) => {
    event.preventDefault();
    dispatchAuthCallback(url);
  });

  app.whenReady().then(() => {
  loadSettings();
  applyStartWithWindows(appSettings.startWithWindows);
  createTray();

  session.defaultSession.setPermissionCheckHandler((_webContents, permission, _requestingOrigin, details) => {
    if (permission === 'media') {
      return !details?.mediaTypes?.includes('audio');
    }
    return (
      permission === 'display-capture' ||
      permission === 'clipboard-sanitized-write' ||
      permission === 'clipboard-read'
    );
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (permission === 'media') {
      callback(!details?.mediaTypes?.includes('audio'));
      return;
    }
    callback(
      permission === 'display-capture' ||
      permission === 'clipboard-sanitized-write' ||
      permission === 'clipboard-read'
    );
  });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    let answered = false;
    const safeCallback = (result) => {
      if (answered) return;
      answered = true;
      try {
        callback(result);
      } catch {}
    };

    try {
      const sources = await desktopCapturer.getSources({ types: ['window', 'screen'] });
      const chosenId = pendingSourceId;
      pendingSourceId = null;
      const target = (chosenId && sources.find((s) => s.id === chosenId)) || sources[0];
      if (!target) {
        safeCallback({});
        return;
      }
      safeCallback({ video: target });
    } catch {
      safeCallback({});
    }
  }, { useSystemPicker: false });

  setupAutoUpdater();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      setupAutoUpdater();
  createWindow();
    }
  });
});
}

app.on('before-quit', (event) => {
  isQuitting = true;
  if (hasFinishedCleanup || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) {
    stopActiveAudioCapture();
    if (tray) {
      try { tray.destroy(); } catch {}
      tray = null;
    }
    return;
  }

  if (!isCleaningUp) {
    event.preventDefault();
    isCleaningUp = true;

    let finished = false;
    const finishQuit = () => {
      if (finished) return;
      finished = true;
      clearTimeout(fallbackTimer);
      hasFinishedCleanup = true;
      stopActiveAudioCapture();
      if (tray) {
        try { tray.destroy(); } catch {}
        tray = null;
      }
      if (!isQuittingForUpdate) {
        app.quit();
      } else {
        app.quit();
      }
    };

    const fallbackTimer = setTimeout(finishQuit, 1000);
    ipcMain.once('app:quit-ready', finishQuit);

    try {
      mainWindow.webContents.send('app:before-quit');
    } catch {
      finishQuit();
    }
  } else {
    event.preventDefault();
  }
});

app.on('window-all-closed', () => {
  stopActiveAudioCapture();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
