const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scoutSettings', {
  read: () => ipcRenderer.invoke('scout:settings'),
  save: (address, key) => ipcRenderer.invoke('scout:save-settings', { address, key }),
});
