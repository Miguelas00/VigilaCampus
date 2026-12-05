const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vigia', {
  getState: () => ipcRenderer.invoke('get-state'),
  checkNow: () => ipcRenderer.invoke('check-now'),
  markRead: () => ipcRenderer.invoke('mark-read'),
  login: () => ipcRenderer.invoke('login'),
  relogin: () => ipcRenderer.invoke('relogin'),
  setTheme: dark => ipcRenderer.invoke('set-theme', Boolean(dark)),
  newTopic: () => ipcRenderer.invoke('new-topic'),
  testPush: () => ipcRenderer.invoke('test-push'),
  openNtfy: () => ipcRenderer.invoke('open-ntfy'),
  openBotFather: () => ipcRenderer.invoke('open-botfather'),
  openCampus: path => ipcRenderer.invoke('open-campus', path),
  openUpdate: () => ipcRenderer.invoke('open-update'),
  tgDetect: () => ipcRenderer.invoke('tg-detect'),
  saveConfig: cfg => ipcRenderer.invoke('save-config', cfg),
  chooseSyncDir: () => ipcRenderer.invoke('choose-sync-dir'),
  clearSyncDir: () => ipcRenderer.invoke('clear-sync-dir'),
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
});
