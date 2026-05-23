import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,

  // 本地文件
  openAudioFiles: () => ipcRenderer.invoke('dialog:openAudioFiles'),
  readAudioFile: (filePath) => ipcRenderer.invoke('fs:readAudioFile', filePath),

  // 外挂 LRC
  readLrcFile: () => ipcRenderer.invoke('lrc:readFile'),

  // B 站登录
  checkBiliLogin: () => ipcRenderer.invoke('bilibili:checkLogin'),
  biliLogin: () => ipcRenderer.invoke('bilibili:login'),
  biliLogout: () => ipcRenderer.invoke('bilibili:logout'),

  // B 站同步
  syncBiliPlaylist: (mediaId) => ipcRenderer.invoke('bilibili:syncPlaylist', mediaId),

  // 字幕
  getBiliSubtitle: (bvid, cid, videoTitle, source) => ipcRenderer.invoke('bilibili:getSubtitle', bvid, cid, videoTitle, source),
  neteaseSearchManual: (keyword) => ipcRenderer.invoke('netease:searchManual', keyword),

  // 封面
  coverToBase64: (coverUrl) => ipcRenderer.invoke('cover:toBase64', coverUrl),

  // 数据库
  getPlaylists: () => ipcRenderer.invoke('db:getPlaylists'),
  getSongs: (playlistId) => ipcRenderer.invoke('db:getSongs', playlistId),
  deletePlaylist: (playlistId) => ipcRenderer.invoke('db:deletePlaylist', playlistId),
  deleteSong: (bvid) => ipcRenderer.invoke('db:deleteSong', bvid),

  // 自定义歌单
  createCustomPlaylist: (name) => ipcRenderer.invoke('custom:createPlaylist', name),
  getCustomPlaylists: () => ipcRenderer.invoke('custom:getPlaylists'),
  deleteCustomPlaylist: (id) => ipcRenderer.invoke('custom:deletePlaylist', id),
  addSongToCustomPlaylist: (pid, song) => ipcRenderer.invoke('custom:addSong', pid, song),
  removeSongFromCustomPlaylist: (pid, bvid) => ipcRenderer.invoke('custom:removeSong', pid, bvid),
  getCustomPlaylistSongs: (pid) => ipcRenderer.invoke('custom:getSongs', pid),

  // 代理
  getProxyPort: () => ipcRenderer.invoke('proxy:getPort'),

  // 窗口控制
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  maximizeWindow: () => ipcRenderer.invoke('window:maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close')
})
