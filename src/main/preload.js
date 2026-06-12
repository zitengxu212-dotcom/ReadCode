const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('readcode', {
  getPort: () => ipcRenderer.invoke('get-port'),
  onExplain: (callback) => {
    ipcRenderer.on('explain-code', (event, data) => callback(data));
  },
  onAIResult: (callback) => {
    ipcRenderer.on('ai-result', (event, data) => callback(data));
  },
  translateCode: (code, language) => ipcRenderer.invoke('translate-code', { code, language }),
  // Shared state (main process is single source of truth)
  getState: () => ipcRenderer.invoke('get-state'),
  saveState: (state) => ipcRenderer.invoke('save-state', state),
  onStateChanged: (callback) => {
    ipcRenderer.on('state-changed', (event, state) => callback(state));
  }
});
