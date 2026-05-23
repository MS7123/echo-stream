import { app, BrowserWindow, shell, dialog, ipcMain } from 'electron'
import { join } from 'path'
import { is } from '@electron-toolkit/utils'
import { readFile } from 'fs/promises'
import { initDatabase, closeDatabase, upsertPlaylist, importSongs, getAllPlaylists, getSongsByPlaylist, getAllSongs, deletePlaylist, deleteSong, createCustomPlaylist, getAllCustomPlaylists, deleteCustomPlaylist, addSongToCustomPlaylist, removeSongFromCustomPlaylist, getCustomPlaylistSongs } from './database.js'
import { fetchFavPlaylist, getBiliSubtitle, searchNeteaseSongsManual } from './bilibili-api.js'
import { startProxyServer, getProxyPort, stopProxyServer } from './proxy-server.js'
import { session } from 'electron'

// 在主进程请求 B 站时，动态获取当前 Electron 容器里持有的 B 站 Cookie
async function getBiliCookieString() {
  const cookies = await session.defaultSession.cookies.get({ url: 'https://www.bilibili.com' })
  return cookies.map(c => `${c.name}=${c.value}`).join('; ')
}

let mainWindow = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    frame: false,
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

function registerIpcHandlers() {
  // —— 本地文件 ——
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

  // —— 外挂 LRC ——
  ipcMain.handle('lrc:readFile', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: '歌词文件', extensions: ['lrc', 'txt'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const content = await readFile(result.filePaths[0], 'utf-8')
    return content
  })

  // —— B 站收藏夹同步（全量翻页版） ——
  ipcMain.handle('bilibili:syncPlaylist', async (_event, mediaId) => {
    let page = 1
    let hasMore = true
    let allSongs = []
    let playlistInfo = null

    console.log(`[EchoStream] 开始全量翻页同步，收藏夹 ID: ${mediaId}`)

    while (hasMore) {
      try {
        console.log(`[EchoStream] 正在抓取第 ${page} 页...`)
        const data = await fetchFavPlaylist(mediaId, page)

        if (page === 1) playlistInfo = data.info

        const medias = data.medias || []
        if (medias.length === 0) { hasMore = false; break }

        const valid = medias.filter(m => m.attr !== 1)
        allSongs = allSongs.concat(valid.map(m => ({
          id: m.bvid, title: m.title, artist: m.upper?.name || '未知UP主',
          coverUrl: m.cover || '', duration: m.duration || 0, cid: m.ugc?.first_cid || m.id
        })))

        hasMore = data.has_more || false
        if (hasMore) page++
      } catch (err) {
        console.error(`[EchoStream] 第 ${page} 页中断:`, err.message)
        hasMore = false
        if (page === 1) throw err
      }
    }

    if (!playlistInfo) throw new Error('未解析到歌单元数据')

    // 反转数组：最新收藏 rowid 最大 → ORDER BY rowid DESC 时即 B 站原生顺序
    allSongs.reverse()
    upsertPlaylist(playlistInfo.id.toString(), playlistInfo.title, playlistInfo.cover, allSongs.length)
    importSongs(playlistInfo.id.toString(), allSongs)

    console.log(`[EchoStream] 全量同步完成: ${allSongs.length} 首`)

    return { playlistId: playlistInfo.id.toString(), playlistTitle: playlistInfo.title, count: allSongs.length, skipped: 0 }
  })

  // —— 字幕 ——
  ipcMain.handle('bilibili:getSubtitle', async (_event, bvid, cid, videoTitle, source) => {
    return await getBiliSubtitle(bvid, cid, videoTitle, source)
  })
  ipcMain.handle('netease:searchManual', async (_event, keyword) => {
    return await searchNeteaseSongsManual(keyword)
  })

  // —— 封面 Base64 ——
  ipcMain.handle('cover:toBase64', async (_event, coverUrl) => {
    try {
      const resp = await fetch(coverUrl, {
        headers: { 'Referer': 'https://www.bilibili.com', 'User-Agent': 'EchoStream/1.0' }
      })
      const buffer = await resp.arrayBuffer()
      const base64 = Buffer.from(buffer).toString('base64')
      const contentType = resp.headers.get('content-type') || 'image/jpeg'
      return `data:${contentType};base64,${base64}`
    } catch {
      return null
    }
  })

  // —— 数据库 ——
  ipcMain.handle('db:getPlaylists', () => getAllPlaylists())
  ipcMain.handle('db:getSongs', (_event, playlistId) => {
    return playlistId ? getSongsByPlaylist(playlistId) : getAllSongs()
  })
  ipcMain.handle('db:deletePlaylist', (_event, playlistId) => deletePlaylist(playlistId))
  ipcMain.handle('db:deleteSong', (_event, bvid) => deleteSong(bvid))

  // —— 自定义歌单 ——
  ipcMain.handle('custom:createPlaylist', (_event, name) => createCustomPlaylist(name))
  ipcMain.handle('custom:getPlaylists', () => getAllCustomPlaylists())
  ipcMain.handle('custom:deletePlaylist', (_event, id) => deleteCustomPlaylist(id))
  ipcMain.handle('custom:addSong', (_event, playlistId, song) => addSongToCustomPlaylist(playlistId, song))
  ipcMain.handle('custom:removeSong', (_event, playlistId, bvid) => removeSongFromCustomPlaylist(playlistId, bvid))
  ipcMain.handle('custom:getSongs', (_event, playlistId) => getCustomPlaylistSongs(playlistId))

  // —— B站登录 ——
  ipcMain.handle('bilibili:checkLogin', async () => {
    const cookies = await session.defaultSession.cookies.get({ url: 'https://www.bilibili.com' })
    const uid = cookies.find(c => c.name === 'DedeUserID')
    const name = cookies.find(c => c.name === 'DedeUserID__ckMd5')
    const uname = name?.value ? decodeURIComponent(name.value.replace(/\\x/g, '%')) : ''
    return { loggedIn: !!uid, uid: uid?.value || '', uname }
  })

  ipcMain.handle('bilibili:login', async () => {
    const loginWin = new BrowserWindow({
      width: 420,
      height: 550,
      title: 'B站登录',
      parent: mainWindow,
      modal: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true }
    })
    loginWin.loadURL('https://passport.bilibili.com/login')
    // 轮询检测登录成功
    return new Promise((resolve) => {
      const timer = setInterval(async () => {
        try {
          const cookies = await session.defaultSession.cookies.get({ url: 'https://www.bilibili.com' })
          const uid = cookies.find(c => c.name === 'DedeUserID')
          if (uid) {
            clearInterval(timer)
            const nameCookie = cookies.find(c => c.name === 'DedeUserID__ckMd5')
            const val = nameCookie?.value || ''
            const uname = val ? decodeURIComponent(val.replace(/\\x/g, '%')) : ''
            loginWin.close()
            resolve({ success: true, uid: uid.value, uname })
          }
          if (loginWin.isDestroyed()) {
            clearInterval(timer)
            resolve({ success: false })
          }
        } catch {
          if (loginWin.isDestroyed()) {
            clearInterval(timer)
            resolve({ success: false })
          }
        }
      }, 2000)
    })
  })

  ipcMain.handle('bilibili:logout', async () => {
    await session.defaultSession.cookies.remove('https://www.bilibili.com', 'DedeUserID')
    await session.defaultSession.cookies.remove('https://www.bilibili.com', 'DedeUserID__ckMd5')
    await session.defaultSession.cookies.remove('https://www.bilibili.com', 'SESSDATA')
    await session.defaultSession.cookies.remove('https://www.bilibili.com', 'bili_jct')
    return true
  })

  // —— 代理端口 ——
  ipcMain.handle('proxy:getPort', () => getProxyPort())

  // —— 窗口控制 ——
  ipcMain.handle('window:minimize', () => mainWindow?.minimize())
  ipcMain.handle('window:maximize', () => {
    if (mainWindow?.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow?.maximize()
    }
  })
  ipcMain.handle('window:close', () => mainWindow?.close())
}

app.whenReady().then(async () => {
  initDatabase()
  await startProxyServer()
  registerIpcHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  stopProxyServer()
  closeDatabase()
})
