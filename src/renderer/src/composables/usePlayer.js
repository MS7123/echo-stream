import { ref, computed, onMounted, onUnmounted, shallowRef } from 'vue'

const LOCAL_PLAYLIST_ID = '__local__'
const ALL_PLAYLIST_ID = '__all__'
const LYRICS_CACHE_MAX = 100

function getMimeType(filePath) {
  const ext = filePath.split('.').pop()?.toLowerCase()
  const map = {
    mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav',
    ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
    wma: 'audio/x-ms-wma', ape: 'audio/ape', wv: 'audio/wavpack'
  }
  return map[ext] || 'audio/mpeg'
}

/**
 * 解析 LRC 文本 → [{ startTime, endTime, text }]
 */
function parseLrc(lrcText) {
  const lines = lrcText.split(/\r?\n/)
  const raw = []
  const timeRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{2,3}))?\]/g

  for (const line of lines) {
    const matches = [...line.matchAll(timeRe)]
    if (matches.length === 0) continue
    const text = line.replace(timeRe, '').trim()
    if (!text) continue
    for (const m of matches) {
      const min = parseInt(m[1], 10)
      const sec = parseInt(m[2], 10)
      const ms = parseInt((m[3] || '0').padEnd(3, '0'), 10)
      raw.push({ time: min * 60000 + sec * 1000 + ms, text })
    }
  }
  raw.sort((a, b) => a.time - b.time)

  // 合并同一时间戳的多行（原文 + 翻译）
  const merged = []
  for (let i = 0; i < raw.length; i++) {
    if (i > 0 && raw[i].time === raw[i-1].time) {
      merged[merged.length - 1].text += '\n' + raw[i].text
    } else {
      merged.push({ time: raw[i].time, text: raw[i].text })
    }
  }

  const result = []
  for (let i = 0; i < merged.length; i++) {
    const nextTime = i < merged.length - 1 ? merged[i + 1].time : merged[i].time + 5000
    result.push({ startTime: merged[i].time, endTime: nextTime, text: merged[i].text })
  }
  return result
}

export function usePlayer() {
  const audio = shallowRef(null)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(parseFloat(localStorage.getItem('echostream_volume')) || 0.7)
  const isMuted = ref(false)
  const lastVolume = ref(0.7)
  const currentTrack = ref(null)
  const isRestoring = ref(false)
  const isSyncing = ref(false)
  const statusMessage = ref('')

  // 歌单
  const biliPlaylists = ref([])
  const allBiliSongs = ref([])
  const localTracks = ref([])
  const currentPlaylistId = ref(ALL_PLAYLIST_ID)

  // 歌词
  const lyricsCache = new Map()
  const currentLyrics = ref([])
  const currentLyricsSource = ref('') // 'cache' | 'lrc' | 'online' | 'netease' | ''
  const currentSongOffset = ref(0)     // 歌词时间偏移（毫秒）
  const offsetMap = new Map()          // 每首歌的偏移记忆
  const OFFSET_KEY = 'echostream_offset'
  const SOURCE_KEY = 'echostream_global_source'
  const SONG_SOURCE_KEY = 'echostream_song_sources'
  const LRC_STORAGE_PREFIX = 'echostream_lrc_'

  // 全局默认歌词源（从 localStorage 恢复，带保护）
  const globalLyricSource = ref('auto')
  try { const v = localStorage.getItem(SOURCE_KEY); if (v) globalLyricSource.value = v } catch {}
  // 每首歌独立的源覆盖
  let songSourceMap = new Map()
  try {
    const saved = localStorage.getItem(SONG_SOURCE_KEY)
    if (saved) {
      const obj = JSON.parse(saved)
      songSourceMap = new Map(Object.entries(obj))
    }
  } catch { /* 数据损坏，忽略 */ }
  const lyricSource = ref(globalLyricSource.value)
  const customPlaylists = ref([])      // 用户自建歌单
  // 封面
  const coverBase64 = ref('')
  const coverColors = ref([])

  const activeTrackList = computed(() => {
    if (currentPlaylistId.value === LOCAL_PLAYLIST_ID) return localTracks.value
    if (currentPlaylistId.value === ALL_PLAYLIST_ID) {
      return [...allBiliSongs.value, ...localTracks.value, ...customPlaylists.value.flatMap(pl => getCustomPlaylistTracks(pl.id))]
    }
    if (currentPlaylistId.value.startsWith('custom_')) return getCustomPlaylistTracks(currentPlaylistId.value)
    return allBiliSongs.value.filter((s) => s.playlistId === currentPlaylistId.value)
  })

  const activePlaylistName = computed(() => {
    if (currentPlaylistId.value === ALL_PLAYLIST_ID) return '全部歌曲'
    if (currentPlaylistId.value === LOCAL_PLAYLIST_ID) return '本地文件'
    const pl = biliPlaylists.value.find((p) => p.id === currentPlaylistId.value)
    return pl ? pl.title : '未选择'
  })

  const currentTrackIndex = ref(-1)
  const blobUrls = []
  let proxyPort = 0
  let networkRetries = 0
  let stallTimer = null
  const MAX_RETRIES = 1
  const STALL_TIMEOUT_MS = 10000

  // ---- LRU 缓存 ----

  function lruTouch(bvid) {
    if (!lyricsCache.has(bvid)) return
    const entry = lyricsCache.get(bvid)
    lyricsCache.delete(bvid)
    lyricsCache.set(bvid, entry)
  }

  function lruSet(bvid, lyrics) {
    if (lyricsCache.has(bvid)) lyricsCache.delete(bvid)
    lyricsCache.set(bvid, lyrics)
    // 超过上限，删除最久未用（Map 第一个 key）
    if (lyricsCache.size > LYRICS_CACHE_MAX) {
      const firstKey = lyricsCache.keys().next().value
      lyricsCache.delete(firstKey)
    }
  }

  // ---- Audio 生命周期 ----

  function initAudio() {
    if (audio.value) return
    audio.value = new Audio()
    audio.value.volume = volume.value
    audio.value.addEventListener('loadedmetadata', () => { duration.value = audio.value.duration })
    audio.value.addEventListener('timeupdate', () => { currentTime.value = audio.value.currentTime })
    audio.value.addEventListener('ended', () => { nextTrack() })
    audio.value.addEventListener('play', () => {
      isPlaying.value = true; networkRetries = 0
      if (audio.value) audio.value.volume = isMuted.value ? 0 : volume.value
    })
    audio.value.addEventListener('pause', () => { isPlaying.value = false })
    audio.value.addEventListener('error', onAudioError)
    audio.value.addEventListener('stalled', onStalled)
    audio.value.addEventListener('canplay', () => { clearStallTimer() })
  }

  function onAudioError(e) {
    console.error('[EchoStream] 音频错误:', e.target?.error?.message)
    clearStallTimer()
    if (networkRetries < MAX_RETRIES) {
      networkRetries++
      statusMessage.value = `网络异常，重试中 (${networkRetries}/${MAX_RETRIES})...`
      setTimeout(() => { if (audio.value) { audio.value.load(); play() } }, 2000)
    } else {
      statusMessage.value = '播放失败，自动跳下一曲'
      networkRetries = 0
      setTimeout(() => skipAndNext(), 800)
    }
  }

  function onStalled() {
    clearStallTimer()
    stallTimer = setTimeout(() => { console.warn('[EchoStream] 缓冲超时'); skipAndNext() }, STALL_TIMEOUT_MS)
  }

  function clearStallTimer() {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null }
  }

  function skipAndNext() {
    if (currentTrack.value) {
      const trackId = currentTrack.value.id
      const inBili = allBiliSongs.value.find((s) => s.id === trackId)
      if (inBili) inBili.hasError = true
      const inLocal = localTracks.value.find((t) => t.id === trackId)
      if (inLocal) inLocal.hasError = true
    }
    nextTrack()
  }

  // ---- 歌词加载（三级优先级） ----

  async function loadLyrics(bvid, cid, videoTitle) {
    // 恢复该歌曲历史偏移
    currentSongOffset.value = offsetMap.get(bvid) || 0
    // 恢复该歌曲独立歌词源
    const effectiveSource = getSongSource(bvid)
    lyricSource.value = effectiveSource.startsWith('netease_id:') ? 'netease' : effectiveSource

    // 1. 内存缓存命中
    if (lyricsCache.has(bvid)) {
      currentLyrics.value = lyricsCache.get(bvid)
      currentLyricsSource.value = 'cache'
      lruTouch(bvid)
      return
    }

    // 2. 检查是否有本地保存的 LRC（纯音乐模式跳过）
    const savedLrc = effectiveSource !== 'instrumental' ? localStorage.getItem(LRC_STORAGE_PREFIX + bvid) : null
    if (savedLrc) {
      const parsed = parseLrc(savedLrc)
      if (parsed.length > 0) {
        lruSet(bvid, parsed)
        currentLyrics.value = parsed
        currentLyricsSource.value = 'lrc'
        lyricSource.value = 'local'
        return
      }
    }

    // 3. 本地模式且无本地文件 → 优雅刹车
    if (effectiveSource === 'local') {
      currentLyrics.value = []
      currentLyricsSource.value = ''
      return
    }

    // 4. 线上拉取（按歌级源：B站 → 网易云兜底）
    if (cid || effectiveSource === 'instrumental') {
      const subtitle = await window.electronAPI.getBiliSubtitle(
        bvid, cid, videoTitle || currentTrack.value?.title || '', effectiveSource
      )
      if (subtitle && subtitle.length > 0) {
        lruSet(bvid, subtitle)
        currentLyrics.value = subtitle
        currentLyricsSource.value = 'online'
        return
      }
    }
    // 4. 无歌词
    currentLyrics.value = []
    currentLyricsSource.value = ''
  }

  // ---- 封面颜色提取 ----

  /**
   * 切换歌词源
   * @param {string} source - 'auto' | 'bilibili' | 'netease' | 'local'
   * @param {boolean} isGlobalSetting - true=全局偏好, false=仅当前歌
   */
  function changeLyricSource(source, isGlobalSetting = false) {
    const bvid = currentTrack.value?.id
    if (!bvid) return

    // 红线 1：解耦全局与单曲
    if (isGlobalSetting) {
      globalLyricSource.value = source
      localStorage.setItem(SOURCE_KEY, source)
    }
    // 单曲精准写入（不与全局混淆）
    songSourceMap.set(bvid, source)
    localStorage.setItem(SONG_SOURCE_KEY, JSON.stringify(Object.fromEntries(songSourceMap)))

    lyricSource.value = source.startsWith('netease_id:') ? 'netease' : source

    // 粉碎缓存 + 强制清空旧歌词
    lyricsCache.delete(bvid)
    currentLyrics.value = []
    currentLyricsSource.value = ''

    // 精准绑定 / 纯音乐模式：清除可能冲突的历史本地 LRC
    if (source.startsWith('netease_id:') || source === 'instrumental') {
      localStorage.removeItem(LRC_STORAGE_PREFIX + bvid)
    }

    const track = currentTrack.value
    loadLyrics(bvid, track?.cid || 0, track?.title || '')
  }

  function getSongSource(bvid) {
    return songSourceMap.get(bvid) || globalLyricSource.value || 'auto'
  }

  function saveOffset(bvid, value) {
    offsetMap.set(bvid, value)
    const all = {}
    for (const [k, v] of offsetMap) all[k] = v
    localStorage.setItem(OFFSET_KEY, JSON.stringify(all))
    currentSongOffset.value = value
  }

  function loadOffsets() {
    try {
      const raw = localStorage.getItem(OFFSET_KEY)
      if (!raw) return
      const data = JSON.parse(raw)
      for (const [k, v] of Object.entries(data)) {
        offsetMap.set(k, v)
      }
    } catch { /* ignore */ }
  }

  async function loadCoverColors(coverUrl) {
    coverColors.value = []
    if (!coverUrl) return
    try {
      const base64 = await window.electronAPI.coverToBase64(coverUrl)
      if (base64) {
        coverBase64.value = base64
        coverColors.value = extractColors(base64)
      }
    } catch { /* 忽略 */ }
  }

  function extractColors(base64) {
    if (typeof document === 'undefined') return []
    const canvas = document.createElement('canvas')
    canvas.width = 50
    canvas.height = 50
    const ctx = canvas.getContext('2d')
    if (!ctx) return []
    const img = new Image()
    img.src = base64
    return new Promise((resolve) => {
      img.onload = () => {
        ctx.drawImage(img, 0, 0, 50, 50)
        const data = ctx.getImageData(0, 0, 50, 50).data
        const buckets = []
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2]
          const brightness = (r + g + b) / 3
          if (brightness < 20 || brightness > 235) continue
          buckets.push([r, g, b])
        }
        if (buckets.length < 3) {
          resolve(['#2dd4bf', '#a855f7', '#ec4899'])
          return
        }
        // 简化为取分段的平均色
        const step = Math.floor(buckets.length / 3)
        const colors = []
        for (let j = 0; j < 3; j++) {
          const slice = buckets.slice(j * step, (j + 1) * step)
          const avg = slice.reduce((a, c) => [a[0] + c[0], a[1] + c[1], a[2] + c[2]], [0, 0, 0])
          const n = slice.length || 1
          const [r, g, b] = avg.map(v => v / n)
          // 降低亮度 30%
          const dim = dimColor([r, g, b], 0.7)
          colors.push(`rgb(${dim[0]},${dim[1]},${dim[2]})`)
        }
        resolve(colors)
      }
      img.onerror = () => resolve([])
    })
  }

  function dimColor([r, g, b], factor) {
    // 转 HSL → 降低 L → 转回 RGB
    r /= 255; g /= 255; b /= 255
    const max = Math.max(r, g, b), min = Math.min(r, g, b)
    let h = 0, s = 0, l = (max + min) / 2
    if (max !== min) {
      const d = max - min
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
      else if (max === g) h = ((b - r) / d + 2) / 6
      else h = ((r - g) / d + 4) / 6
    }
    l = Math.max(0, Math.min(1, l * factor))
    if (s === 0) { r = g = b = l }
    else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s
      const p = 2 * l - q
      r = hue2rgb(p, q, h + 1 / 3)
      g = hue2rgb(p, q, h)
      b = hue2rgb(p, q, h - 1 / 3)
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)]
  }

  function hue2rgb(p, q, t) {
    if (t < 0) t += 1; if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }

  // 外挂 LRC
  async function loadExternalLrc() {
    const content = await window.electronAPI.readLrcFile()
    if (!content) return
    const parsed = parseLrc(content)
    if (parsed.length === 0) return
    const bvid = currentTrack.value?.id
    if (bvid) {
      // 存到缓存
      lruSet(bvid, parsed)
      currentLyrics.value = parsed
      currentLyricsSource.value = 'lrc'
      // 持久化 LRC 文本到 localStorage（跨启动恢复）
      localStorage.setItem(LRC_STORAGE_PREFIX + bvid, content)
      // 标记这首歌源为 local（仅单曲，非全局）
      songSourceMap.set(bvid, 'local')
      localStorage.setItem(SONG_SOURCE_KEY, JSON.stringify(Object.fromEntries(songSourceMap)))
      lyricSource.value = 'local'
      statusMessage.value = '外挂歌词已加载'
      setTimeout(() => { statusMessage.value = '' }, 2000)
    }
  }

  // ---- Track Control ----

  function loadTrack(index) {
    if (!audio.value) initAudio()
    const list = activeTrackList.value
    if (index < 0 || index >= list.length) return
    clearStallTimer()
    networkRetries = 0
    currentTrackIndex.value = index
    currentTrack.value = list[index]
    currentTime.value = 0
    duration.value = 0
    currentLyrics.value = []
    currentLyricsSource.value = ''
    coverColors.value = []
    coverBase64.value = ''

    const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
    if (url) {
      audio.value.src = url
      audio.value.load()
      audio.value.volume = isMuted.value ? 0 : volume.value
    }

    // 加载歌词 + 封面颜色
    const bvid = currentTrack.value.id
    const cid = currentTrack.value.cid
    loadLyrics(bvid, cid, currentTrack.value.title)
    loadCoverColors(currentTrack.value.coverUrl || currentTrack.value.displayCoverUrl)
  }

  function togglePlay() {
    if (!audio.value || !currentTrack.value) return
    if (!audio.value.src) {
      const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
      if (url) { audio.value.src = url; audio.value.load() }
    }
    if (isPlaying.value) { audio.value.pause() }
    else { audio.value.play().catch((err) => console.error('[EchoStream] 播放失败:', err)) }
  }

  function play() {
    if (!audio.value || !currentTrack.value) return
    const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
    if (url && !audio.value.src) { audio.value.src = url; audio.value.load() }
    audio.value.play().catch((err) => console.error('[EchoStream] 播放失败:', err))
  }

  function pause() { if (audio.value) audio.value.pause() }

  const playMode = ref(localStorage.getItem('echostream_play_mode') || 'list')

  function togglePlayMode() {
    playMode.value = playMode.value === 'list' ? 'random' : 'list'
    localStorage.setItem('echostream_play_mode', playMode.value)
  }

  function nextTrack() {
    const list = activeTrackList.value
    if (list.length === 0) return
    clearStallTimer()

    let next
    if (playMode.value === 'random' && list.length > 1) {
      let rand = currentTrackIndex.value
      while (rand === currentTrackIndex.value) rand = Math.floor(Math.random() * list.length)
      next = rand
    } else {
      next = (currentTrackIndex.value + 1) % list.length
    }

    let tries = 0
    while (list[next]?.hasError && tries < list.length) { next = (next + 1) % list.length; tries++ }
    if (tries >= list.length) { statusMessage.value = '当前歌单所有歌曲均无法播放'; isPlaying.value = false; return }
    loadTrack(next)
    if (audio.value?.src) { setTimeout(() => play(), 150) }
  }

  function prevTrack() {
    const list = activeTrackList.value
    if (list.length === 0) return
    clearStallTimer()
    const prev = (currentTrackIndex.value - 1 + list.length) % list.length
    loadTrack(prev)
    if (audio.value?.src) { setTimeout(() => play(), 150) }
  }

  function seek(time) { if (audio.value) audio.value.currentTime = time }
  function setVolume(vol) {
    volume.value = vol; if (audio.value) audio.value.volume = vol; if (vol > 0) isMuted.value = false
    localStorage.setItem('echostream_volume', String(vol))
  }

  function toggleMute() {
    if (isMuted.value) { isMuted.value = false; setVolume(lastVolume.value || 0.7) }
    else { lastVolume.value = volume.value; isMuted.value = true; if (audio.value) audio.value.volume = 0 }
  }

  function formatTime(seconds) {
    if (!seconds || !isFinite(seconds)) return '0:00'
    return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`
  }

  function switchPlaylist(playlistId) {
    if (currentPlaylistId.value === playlistId) return
    currentPlaylistId.value = playlistId
    // 仅切换视图，不打断当前播放
    const idx = activeTrackList.value.findIndex(t => t.id === currentTrack.value?.id)
    currentTrackIndex.value = idx >= 0 ? idx : -1
    statusMessage.value = ''
  }

  // ---- B 站同步 ——

  async function syncBiliPlaylist(mediaId) {
    isSyncing.value = true
    statusMessage.value = '正在同步 B 站收藏夹...'
    try {
      const result = await window.electronAPI.syncBiliPlaylist(mediaId)
      await restoreFromDB()
      switchPlaylist(result.playlistId)
      statusMessage.value = `同步完成：${result.count} 首歌曲`
      setTimeout(() => { statusMessage.value = '' }, 3000)
      return result
    } catch (err) {
      statusMessage.value = `同步失败: ${err.message}`
      setTimeout(() => { statusMessage.value = '' }, 4000)
      throw err
    } finally { isSyncing.value = false }
  }

  async function restoreFromDB() {
    isRestoring.value = true
    try {
      if (!proxyPort) proxyPort = await window.electronAPI.getProxyPort()
      biliPlaylists.value = await window.electronAPI.getPlaylists()
      applyOrder(biliPlaylists.value, BILI_ORDER_KEY)
      const songs = await window.electronAPI.getSongs()
      allBiliSongs.value = songs.map((s) => ({
        id: s.id, playlistId: s.playlist_id, title: s.title, artist: s.artist || '',
        coverUrl: s.cover_url || '', displayCoverUrl: s.cover_url || '',
        duration: s.duration || 0, cid: s.cid,
        streamUrl: `http://127.0.0.1:${proxyPort}/stream?bvid=${encodeURIComponent(s.id)}&cid=${s.cid}`,
        audioUrl: null, hasError: false
      }))
      const stillExists = biliPlaylists.value.some((p) => p.id === currentPlaylistId.value)
        || currentPlaylistId.value === LOCAL_PLAYLIST_ID
        || currentPlaylistId.value === ALL_PLAYLIST_ID
      if (!stillExists) currentPlaylistId.value = ALL_PLAYLIST_ID
      await loadCustomPlaylists()
      if (!currentTrack.value && activeTrackList.value.length > 0) loadTrack(0)
    } catch (err) {
      console.error('[EchoStream] 数据库恢复失败:', err)
    } finally { isRestoring.value = false }
  }

  async function addTracksFromPaths(filePaths) {
    const rawDataArray = await Promise.all(filePaths.map((fp) => window.electronAPI.readAudioFile(fp)))
    const newTracks = filePaths.map((filePath, i) => {
      const fileName = filePath.replace(/^.*[\\/]/, '')
      const nameWithoutExt = fileName.replace(/\.[^.]+$/, '')
      const blob = new Blob([rawDataArray[i]], { type: getMimeType(filePath) })
      blobUrls.push(URL.createObjectURL(blob))
      return {
        id: `local_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        title: nameWithoutExt, artist: '本地文件', coverUrl: '', displayCoverUrl: '',
        audioUrl: URL.createObjectURL(blob), streamUrl: null, filePath, hasError: false
      }
    })
    localTracks.value = [...localTracks.value, ...newTracks]
    if (currentPlaylistId.value !== LOCAL_PLAYLIST_ID) currentPlaylistId.value = LOCAL_PLAYLIST_ID
    if (!currentTrack.value) switchPlaylist(LOCAL_PLAYLIST_ID)
  }

  async function removePlaylist(playlistId) {
    await window.electronAPI.deletePlaylist(playlistId)
    await restoreFromDB()
    statusMessage.value = '歌单已删除'
    setTimeout(() => { statusMessage.value = '' }, 2000)
  }

  async function removeSong(bvid) {
    await window.electronAPI.deleteSong(bvid)
    const idx = allBiliSongs.value.findIndex(s => s.id === bvid)
    if (idx !== -1) allBiliSongs.value.splice(idx, 1)
    if (currentTrack.value?.id === bvid) {
      audio.value?.pause()
      if (activeTrackList.value.length > 0) loadTrack(0)
      else { currentTrack.value = null; currentTrackIndex.value = -1 }
    }
    statusMessage.value = '歌曲已删除'
    setTimeout(() => { statusMessage.value = '' }, 2000)
  }

  // ---- 自定义歌单 ----

  const BILI_ORDER_KEY = 'echostream_bili_order'
  const CUSTOM_ORDER_KEY = 'echostream_custom_order'

  function updatePlaylistsOrder(type, draggedIndex, targetIndex) {
    if (type === 'bili') {
      const list = [...biliPlaylists.value]
      const [item] = list.splice(draggedIndex, 1)
      list.splice(targetIndex, 0, item)
      biliPlaylists.value = list
      localStorage.setItem(BILI_ORDER_KEY, JSON.stringify(list.map(p => p.id)))
    } else if (type === 'custom') {
      const list = [...customPlaylists.value]
      const [item] = list.splice(draggedIndex, 1)
      list.splice(targetIndex, 0, item)
      customPlaylists.value = list
      localStorage.setItem(CUSTOM_ORDER_KEY, JSON.stringify(list.map(p => p.id)))
    }
  }

  function applyOrder(arr, orderKey) {
    try {
      const order = JSON.parse(localStorage.getItem(orderKey))
      if (order?.length) arr.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    } catch { /* ignore */ }
  }

  async function loadCustomPlaylists() {
    customPlaylists.value = await window.electronAPI.getCustomPlaylists()
    applyOrder(customPlaylists.value, CUSTOM_ORDER_KEY)
    for (const pl of customPlaylists.value) {
      if (!pl._songs) {
        pl._songs = await window.electronAPI.getCustomPlaylistSongs(pl.id)
      }
    }
  }

  async function createCustomPlaylist(name) {
    await window.electronAPI.createCustomPlaylist(name)
    await loadCustomPlaylists()
  }

  async function deleteCustomPlaylistById(id) {
    await window.electronAPI.deleteCustomPlaylist(id)
    await loadCustomPlaylists()
    if (currentPlaylistId.value === id) switchPlaylist(ALL_PLAYLIST_ID)
  }

  async function addToCustomPlaylist(playlistId, track) {
    await window.electronAPI.addSongToCustomPlaylist(playlistId, {
      id: track.id, title: track.title, artist: track.artist,
      coverUrl: track.coverUrl || track.displayCoverUrl || '',
      duration: track.duration || 0, cid: track.cid || 0
    })
    await loadCustomPlaylists()
    statusMessage.value = '已添加到歌单'
    setTimeout(() => { statusMessage.value = '' }, 2000)
  }

  function getCustomPlaylistTracks(playlistId) {
    const pl = customPlaylists.value.find(p => p.id === playlistId)
    if (!pl?._songs) return []
    return pl._songs.map(s => ({
      id: s.bvid, title: s.title, artist: s.artist,
      coverUrl: s.cover_url, displayCoverUrl: s.cover_url,
      duration: s.duration, cid: s.cid,
      streamUrl: `http://127.0.0.1:${proxyPort}/stream?bvid=${encodeURIComponent(s.bvid)}&cid=${s.cid}`,
      audioUrl: null, hasError: false
    }))
  }

  // ---- Lifecycle ----

  onMounted(async () => {
    initAudio()
    loadOffsets()
    try { proxyPort = await window.electronAPI.getProxyPort() } catch { /* */ }
    await restoreFromDB()
  })

  onUnmounted(() => {
    clearStallTimer()
    if (audio.value) { audio.value.pause(); audio.value.src = ''; audio.value = null }
    blobUrls.forEach((url) => URL.revokeObjectURL(url))
  })

  return {
    activeTrackList, biliPlaylists, localTracks, currentPlaylistId, activePlaylistName,
    currentTrack, currentTrackIndex,
    isPlaying, currentTime, duration, volume, isMuted,
    isRestoring, isSyncing, statusMessage,
    currentLyrics, currentLyricsSource, lyricSource, currentSongOffset, coverColors, coverBase64,
    togglePlay, play, pause, nextTrack, prevTrack,
    seek, setVolume, toggleMute, formatTime, loadTrack,
    addTracksFromPaths, syncBiliPlaylist, switchPlaylist, removePlaylist, removeSong,
    playMode, togglePlayMode,
    loadExternalLrc, saveOffset, changeLyricSource,
    customPlaylists, createCustomPlaylist, deleteCustomPlaylistById, addToCustomPlaylist, loadCustomPlaylists,
    updatePlaylistsOrder
  }
}
