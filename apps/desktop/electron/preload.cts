import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('repoBrainDesktop', {
  selectDirectory: (): Promise<string | null> => ipcRenderer.invoke('dialog:openDirectory'),
});
