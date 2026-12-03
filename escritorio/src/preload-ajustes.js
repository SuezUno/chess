const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ajustesApi', {
  leer: () => ipcRenderer.invoke('ajustes:leer'),
  guardar: (cambios) => ipcRenderer.invoke('ajustes:guardar', cambios),
  probar: () => ipcRenderer.invoke('ajustes:probar'),
});
