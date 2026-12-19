const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['state', 'data', 'ghost', 'widgetState', 'page', 'ring'];

contextBridge.exposeInMainWorld('rc', {
  act: (name, payload) => ipcRenderer.invoke('act', name, payload),
  on: (event, fn) => {
    if (!EVENTS.includes(event)) throw new Error(`Unknown event ${event}`);
    ipcRenderer.on(event, (_e, ...args) => fn(...args));
  },
});
