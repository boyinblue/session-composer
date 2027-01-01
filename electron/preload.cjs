const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('files', {
  open: () => ipcRenderer.invoke('open'),
  save: (text, title, saveAs) => ipcRenderer.invoke('save', { text, title, saveAs }),
  exportFile: (kind, bytes, title) => ipcRenderer.invoke('export', { kind, bytes, title }),
  adopt: (opened) => ipcRenderer.invoke('adopt', opened),
  confirmDiscard: () => ipcRenderer.invoke('confirm-discard'),
  setDirty: (dirty) => ipcRenderer.send('dirty', dirty),
  closeNow: () => ipcRenderer.send('close-now'),
  onSaveAndClose: (fn) => ipcRenderer.on('save-and-close', () => fn()),
});
contextBridge.exposeInMainWorld('updates', {
  version: () => ipcRenderer.invoke('app-version'),
  start: () => ipcRenderer.send('update-start'),
  check: () => ipcRenderer.send('update-check'),
  install: () => ipcRenderer.invoke('update-install'),
  onState: (fn) => ipcRenderer.on('update-state', (_e, state) => fn(state)),
});
