import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  openAudioFiles: () => ipcRenderer.invoke('dialog:openAudioFiles'),
  readAudioFile: (filePath) => ipcRenderer.invoke('fs:readAudioFile', filePath)
})
