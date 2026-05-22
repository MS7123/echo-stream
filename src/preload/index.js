import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,

  // 本地文件
  openAudioFiles: () => ipcRenderer.invoke('dialog:openAudioFiles'),
  readAudioFile: (filePath) => ipcRenderer.invoke('fs:readAudioFile', filePath),

  // B 站同步
  syncBiliPlaylist: (mediaId) => ipcRenderer.invoke('bilibili:syncPlaylist', mediaId),

  // 数据库
  getPlaylists: () => ipcRenderer.invoke('db:getPlaylists'),
  getSongs: (playlistId) => ipcRenderer.invoke('db:getSongs', playlistId),
  deletePlaylist: (playlistId) => ipcRenderer.invoke('db:deletePlaylist', playlistId),
  deleteSong: (bvid) => ipcRenderer.invoke('db:deleteSong', bvid),

  // 代理
  getProxyPort: () => ipcRenderer.invoke('proxy:getPort')
})
