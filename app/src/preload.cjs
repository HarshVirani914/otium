// What the dashboard and the app's own page may ask of the app. A page gets these few calls and
// nothing else of Electron; main.ts checks again who is asking.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("otiumApp", {
  state: () => ipcRenderer.invoke("app:state"),
  onState: (told) => {
    const listener = (_event, state) => told(state);
    ipcRenderer.on("app:state", listener);
    return () => ipcRenderer.off("app:state", listener);
  },
  set: (change) => ipcRenderer.invoke("app:set", change),
  start: () => ipcRenderer.invoke("app:start"),
  look: () => ipcRenderer.invoke("app:look"),
  update: () => ipcRenderer.invoke("app:update"),
  open: (hash) => ipcRenderer.invoke("app:open", hash),
  showPdf: (name, content) => ipcRenderer.invoke("app:pdf", { name, content }),
  fit: (height) => ipcRenderer.invoke("app:fit", height),
});
