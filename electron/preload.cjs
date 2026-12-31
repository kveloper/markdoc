const { contextBridge, ipcRenderer } = require('electron');
// Paint the saved paper color before the editor requests the document over IPC.
if (process.argv.includes('--markdoc-dark')) {
  document.addEventListener('readystatechange', () => {
    document.documentElement.dataset.theme ??= 'dark';
  }, { once: true });
}

contextBridge.exposeInMainWorld('markdoc', {
  onFlush: callback => ipcRenderer.on('document:flush', (_event, id) => { callback(); ipcRenderer.send('document:flushed', id); }),
  initial: () => ipcRenderer.invoke('document:initial'),
  changed: text => ipcRenderer.send('document:changed', text),
  autosave: text => ipcRenderer.send('document:autosave', text),
  action: (name, payload) => ipcRenderer.invoke('document:action', name, payload),
  onDocument: callback => ipcRenderer.on('document:load', (_event, data) => callback(data)),
  onPreferences: callback => ipcRenderer.on('preferences:update', (_event, data) => callback(data)),
  onCommand: callback => ipcRenderer.on('editor:command', (_event, data) => callback(data)),
  onStatus: callback => ipcRenderer.on('status:update', (_event, data) => callback(data)),
});
