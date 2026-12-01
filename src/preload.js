const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vigia', {
  getState: () => ipcRenderer.invoke('get-state'),
  checkNow: () => ipcRenderer.invoke('check-now'),
  login: () => ipcRenderer.invoke('login'),
  newTopic: () => ipcRenderer.invoke('new-topic'),
  testPush: () => ipcRenderer.invoke('test-push'),
  openNtfy: () => ipcRenderer.invoke('open-ntfy'),
  openBotFather: () => ipcRenderer.invoke('open-botfather'),
  openCourse: id => ipcRenderer.invoke('open-course', id),
  openUpdate: () => ipcRenderer.invoke('open-update'),
  tgDetect: () => ipcRenderer.invoke('tg-detect'),
  saveConfig: cfg => ipcRenderer.invoke('save-config', cfg),
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
});
