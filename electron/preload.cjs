const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  platform: process.platform,
  getCaptureSources: () => ipcRenderer.invoke('capture:get-sources'),
  setPendingSource: (sourceId) => ipcRenderer.invoke('capture:set-pending-source', sourceId),
  startProcessAudio: (pid) => ipcRenderer.invoke('audio-capture:start', pid),
  stopProcessAudio: () => ipcRenderer.invoke('audio-capture:stop'),
  onAudioChunk: (callback) => subscribe('audio-capture:data', callback),
  getAppVersion: () => ipcRenderer.invoke('app:get-version'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setStartWithWindows: (enabled) => ipcRenderer.invoke('settings:set-start-with-windows', Boolean(enabled)),
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('settings:set-minimize-to-tray', Boolean(enabled)),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) => subscribe('update-status', callback),
  onUpdateChecking: (callback) => subscribe('update-checking', callback),
  onUpdateAvailable: (callback) => subscribe('update-available', callback),
  onUpdateNotAvailable: (callback) => subscribe('update-not-available', callback),
  onUpdateProgress: (callback) => subscribe('update-progress', callback),
  onUpdateDownloaded: (callback) => subscribe('update-downloaded', callback),
  onUpdateError: (callback) => subscribe('update-error', callback),
  onBeforeQuit: (callback) => subscribe('app:before-quit', callback),
  notifyQuitReady: () => ipcRenderer.send('app:quit-ready'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  onAuthCallback: (callback) => subscribe('auth:callback', callback)
});
