import { app, BrowserWindow, shell, dialog, ipcMain } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { readFile } from 'fs/promises'
import { initDatabase, closeDatabase, upsertPlaylist, importSongs, getAllPlaylists, getSongsByPlaylist, getAllSongs, deletePlaylist, deleteSong } from './database.js'
import { fetchFavPlaylist } from './bilibili-api.js'
import { startProxyServer, getProxyPort, stopProxyServer } from './proxy-server.js'

let mainWindow = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    show: false,
    title: 'EchoStream',
    backgroundColor: '#0a0a0a',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// 注册所有 IPC handlers
function registerIpcHandlers() {
  // —— 本地文件（阶段一保留） ——
  ipcMain.handle('dialog:openAudioFiles', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '音频文件', extensions: ['mp3', 'flac', 'wav', 'ogg', 'm4a', 'aac', 'wma', 'ape', 'wv'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return []
    return result.filePaths
  })

  ipcMain.handle('fs:readAudioFile', async (_event, filePath) => {
    const buffer = await readFile(filePath)
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  })

  // —— B 站收藏夹同步 ——
  ipcMain.handle('bilibili:syncPlaylist', async (_event, mediaId) => {
    const data = await fetchFavPlaylist(mediaId)
    const info = data.info

    // 写入歌单
    upsertPlaylist(info.id.toString(), info.title, info.cover, data.medias?.length || 0)

    // 解析歌曲（过滤已失效 attr=1）
    const validMedias = (data.medias || []).filter(m => m.attr !== 1)
    const songs = validMedias.map(m => ({
      id: m.bvid,
      title: m.title,
      artist: m.upper?.name || '',
      coverUrl: m.cover || '',
      duration: m.duration || 0,
      cid: m.ugc?.first_cid || m.id
    }))

    importSongs(info.id.toString(), songs)

    return {
      playlistId: info.id.toString(),
      playlistTitle: info.title,
      count: songs.length,
      skipped: (data.medias || []).length - songs.length
    }
  })

  // —— 数据库查询 ——
  ipcMain.handle('db:getPlaylists', () => getAllPlaylists())
  ipcMain.handle('db:getSongs', (_event, playlistId) => {
    return playlistId ? getSongsByPlaylist(playlistId) : getAllSongs()
  })
  ipcMain.handle('db:deletePlaylist', (_event, playlistId) => deletePlaylist(playlistId))
  ipcMain.handle('db:deleteSong', (_event, bvid) => deleteSong(bvid))

  // —— 代理端口 ——
  ipcMain.handle('proxy:getPort', () => getProxyPort())
}

app.whenReady().then(async () => {
  // 1. 初始化数据库
  initDatabase()

  // 2. 启动 HTTP 代理
  await startProxyServer()

  // 3. 注册 IPC
  registerIpcHandlers()

  // 4. 创建窗口
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  stopProxyServer()
  closeDatabase()
})
