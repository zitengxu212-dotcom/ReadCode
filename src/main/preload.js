const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('readcode', {
  getPort: () => ipcRenderer.invoke('get-port'),
  onExplain: (callback) => {
    ipcRenderer.on('explain-code', (event, data) => callback(data));
  },
  onAIResult: (callback) => {
    ipcRenderer.on('ai-result', (event, data) => callback(data));
  },
  translateCode: (code, language) => ipcRenderer.invoke('translate-code', { code, language })
});
