const { contextBridge, ipcRenderer } = require('electron');
if (location.search === '?render') {
  contextBridge.exposeInMainWorld('renderSource', () => ipcRenderer.invoke('source'));
} else {
  contextBridge.exposeInMainWorld('desktop', {
    open: (key) => ipcRenderer.invoke('open', key),
    save: (bytes, name, mode) => ipcRenderer.invoke('save', bytes, name, mode),
    history: () => ipcRenderer.invoke('history'),
    dirty: (value) => ipcRenderer.send('dirty', value),
    export: (bytes, opts) => ipcRenderer.invoke('export', bytes, opts),
    control: (cmd) => ipcRenderer.send('control', cmd),
    progress: (listen) => ipcRenderer.on('progress', (_, message) => listen(message)),
  });
}
