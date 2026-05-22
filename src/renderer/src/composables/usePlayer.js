import { ref, computed, onMounted, onUnmounted, shallowRef } from 'vue'

const LOCAL_PLAYLIST_ID = '__local__'
const ALL_PLAYLIST_ID = '__all__'

function getMimeType(filePath) {
  const ext = filePath.split('.').pop()?.toLowerCase()
  const map = {
    mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav',
    ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
    wma: 'audio/x-ms-wma', ape: 'audio/ape', wv: 'audio/wavpack'
  }
  return map[ext] || 'audio/mpeg'
}

export function usePlayer() {
  const audio = shallowRef(null)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(0.7)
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

  // 当前歌单的歌曲列表
  const activeTrackList = computed(() => {
    if (currentPlaylistId.value === LOCAL_PLAYLIST_ID) {
      return localTracks.value
    }
    if (currentPlaylistId.value === ALL_PLAYLIST_ID) {
      return [...allBiliSongs.value, ...localTracks.value]
    }
    return allBiliSongs.value.filter((s) => s.playlistId === currentPlaylistId.value)
  })

  // 当前歌单名称（用于 UI 展示）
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

  // ---- Audio 生命周期 ----

  function initAudio() {
    if (audio.value) return
    audio.value = new Audio()
    audio.value.volume = volume.value
    audio.value.addEventListener('loadedmetadata', () => {
      duration.value = audio.value.duration
    })
    audio.value.addEventListener('timeupdate', () => {
      currentTime.value = audio.value.currentTime
    })
    audio.value.addEventListener('ended', () => {
      nextTrack()
    })
    audio.value.addEventListener('play', () => {
      isPlaying.value = true
      networkRetries = 0
    })
    audio.value.addEventListener('pause', () => {
      isPlaying.value = false
    })
    audio.value.addEventListener('error', onAudioError)
    audio.value.addEventListener('stalled', onStalled)
    audio.value.addEventListener('canplay', () => {
      clearStallTimer()
    })
  }

  // ---- 网络异常兜底 ----

  function onAudioError(e) {
    console.error('[EchoStream] 音频错误:', e.target?.error?.message)
    clearStallTimer()

    if (networkRetries < MAX_RETRIES) {
      networkRetries++
      statusMessage.value = `网络异常，重试中 (${networkRetries}/${MAX_RETRIES})...`
      setTimeout(() => {
        if (audio.value) { audio.value.load(); play() }
      }, 2000)
    } else {
      statusMessage.value = '播放失败，自动跳下一曲'
      networkRetries = 0
      setTimeout(() => skipAndNext(), 800)
    }
  }

  function onStalled() {
    clearStallTimer()
    stallTimer = setTimeout(() => {
      console.warn('[EchoStream] 缓冲超时，跳过当前歌曲')
      skipAndNext()
    }, STALL_TIMEOUT_MS)
  }

  function clearStallTimer() {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null }
  }

  function skipAndNext() {
    if (currentTrack.value) {
      // 标记出错：修改 allBiliSongs 或 localTracks 中的对应条目
      const trackId = currentTrack.value.id
      const inBili = allBiliSongs.value.find((s) => s.id === trackId)
      if (inBili) inBili.hasError = true
      const inLocal = localTracks.value.find((t) => t.id === trackId)
      if (inLocal) inLocal.hasError = true
    }
    nextTrack()
  }

  // 根据当前活跃列表的索引加载歌曲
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

    const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
    if (url) {
      audio.value.src = url
      audio.value.load()
    }
  }

  function togglePlay() {
    if (!audio.value || !currentTrack.value) return
    if (!audio.value.src) {
      const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
      if (url) { audio.value.src = url; audio.value.load() }
    }
    if (isPlaying.value) {
      audio.value.pause()
    } else {
      audio.value.play().catch((err) => console.error('[EchoStream] 播放失败:', err))
    }
  }

  function play() {
    if (!audio.value || !currentTrack.value) return
    const url = currentTrack.value.audioUrl || currentTrack.value.streamUrl
    if (url && !audio.value.src) { audio.value.src = url; audio.value.load() }
    audio.value.play().catch((err) => console.error('[EchoStream] 播放失败:', err))
  }

  function pause() {
    if (audio.value) audio.value.pause()
  }

  function nextTrack() {
    const list = activeTrackList.value
    if (list.length === 0) return
    clearStallTimer()

    let tries = 0
    let next = (currentTrackIndex.value + 1) % list.length
    while (list[next]?.hasError && tries < list.length) {
      next = (next + 1) % list.length
      tries++
    }

    if (tries >= list.length) {
      statusMessage.value = '当前歌单所有歌曲均无法播放'
      isPlaying.value = false
      return
    }

    loadTrack(next)
    if (audio.value?.src) {
      setTimeout(() => play(), 150)
    }
  }

  function prevTrack() {
    const list = activeTrackList.value
    if (list.length === 0) return
    clearStallTimer()
    const prev = (currentTrackIndex.value - 1 + list.length) % list.length
    loadTrack(prev)
    if (audio.value?.src) {
      setTimeout(() => play(), 150)
    }
  }

  function seek(time) {
    if (audio.value) audio.value.currentTime = time
  }

  function setVolume(vol) {
    volume.value = vol
    if (audio.value) audio.value.volume = vol
    if (vol > 0) isMuted.value = false
  }

  function toggleMute() {
    if (isMuted.value) {
      isMuted.value = false
      setVolume(lastVolume.value || 0.7)
    } else {
      lastVolume.value = volume.value
      isMuted.value = true
      if (audio.value) audio.value.volume = 0
    }
  }

  function formatTime(seconds) {
    if (!seconds || !isFinite(seconds)) return '0:00'
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  // ---- 歌单切换 ----

  function switchPlaylist(playlistId) {
    if (currentPlaylistId.value === playlistId) return
    currentPlaylistId.value = playlistId
    // 切歌单后默认加载第一首
    if (activeTrackList.value.length > 0) {
      loadTrack(0)
      audio.value?.pause()
    } else {
      currentTrack.value = null
      currentTrackIndex.value = -1
    }
    statusMessage.value = ''

    // 如果切到的歌单中所有歌曲都没有 streamUrl（比如切回了本地但本地也没加载），
    // 在 loadTrack 中 src 会是 undefined，不会报错
  }

  // ---- B 站收藏夹同步 ----

  async function syncBiliPlaylist(mediaId) {
    isSyncing.value = true
    statusMessage.value = '正在同步 B 站收藏夹...'
    try {
      const result = await window.electronAPI.syncBiliPlaylist(mediaId)
      await restoreFromDB()
      // 同步完成后自动切换到刚同步的歌单
      switchPlaylist(result.playlistId)
      statusMessage.value = `同步完成：${result.count} 首歌曲`
      setTimeout(() => { statusMessage.value = '' }, 3000)
      return result
    } catch (err) {
      statusMessage.value = `同步失败: ${err.message}`
      setTimeout(() => { statusMessage.value = '' }, 4000)
      throw err
    } finally {
      isSyncing.value = false
    }
  }

  // ---- 数据库恢复 ----

  async function restoreFromDB() {
    isRestoring.value = true
    try {
      if (!proxyPort) {
        proxyPort = await window.electronAPI.getProxyPort()
      }

      // 1. 加载歌单列表
      biliPlaylists.value = await window.electronAPI.getPlaylists()

      // 2. 加载所有 B 站歌曲
      const songs = await window.electronAPI.getSongs()
      allBiliSongs.value = songs.map((s) => ({
        id: s.id,
        playlistId: s.playlist_id,
        title: s.title,
        artist: s.artist || '',
        coverUrl: s.cover_url || '',
        displayCoverUrl: s.cover_url || '',
        duration: s.duration || 0,
        cid: s.cid,
        streamUrl: `http://127.0.0.1:${proxyPort}/stream?bvid=${encodeURIComponent(s.id)}&cid=${s.cid}`,
        audioUrl: null,
        hasError: false
      }))

      // 3. 如果当前歌单还能选到就保持，否则回到"全部"
      const stillExists = biliPlaylists.value.some((p) => p.id === currentPlaylistId.value)
        || currentPlaylistId.value === LOCAL_PLAYLIST_ID
        || currentPlaylistId.value === ALL_PLAYLIST_ID
      if (!stillExists) {
        currentPlaylistId.value = ALL_PLAYLIST_ID
      }

      // 4. 若还没有选中歌曲，自动加载一首
      if (!currentTrack.value && activeTrackList.value.length > 0) {
        loadTrack(0)
      }
    } catch (err) {
      console.error('[EchoStream] 数据库恢复失败:', err)
    } finally {
      isRestoring.value = false
    }
  }

  // ---- 本地文件导入（阶段一保留） ----

  async function addTracksFromPaths(filePaths) {
    const rawDataArray = await Promise.all(
      filePaths.map((fp) => window.electronAPI.readAudioFile(fp))
    )

    const newTracks = filePaths.map((filePath, i) => {
      const fileName = filePath.replace(/^.*[\\/]/, '')
      const nameWithoutExt = fileName.replace(/\.[^.]+$/, '')
      const mimeType = getMimeType(filePath)
      const blob = new Blob([rawDataArray[i]], { type: mimeType })
      const audioUrl = URL.createObjectURL(blob)
      blobUrls.push(audioUrl)

      return {
        id: `local_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        title: nameWithoutExt,
        artist: '本地文件',
        coverUrl: '',
        displayCoverUrl: '',
        audioUrl,
        streamUrl: null,
        filePath,
        hasError: false
      }
    })

    localTracks.value = [...localTracks.value, ...newTracks]

    // 如果当前不在本地歌单，切过去
    if (currentPlaylistId.value !== LOCAL_PLAYLIST_ID) {
      currentPlaylistId.value = LOCAL_PLAYLIST_ID
    }

    if (!currentTrack.value) {
      switchPlaylist(LOCAL_PLAYLIST_ID)
    }
  }

  // ---- 删除歌单 ----

  async function removePlaylist(playlistId) {
    await window.electronAPI.deletePlaylist(playlistId)
    await restoreFromDB()
    statusMessage.value = '歌单已删除'
    setTimeout(() => { statusMessage.value = '' }, 2000)
  }

  async function removeSong(bvid) {
    await window.electronAPI.deleteSong(bvid)
    // 从内存中移除
    const idx = allBiliSongs.value.findIndex(s => s.id === bvid)
    if (idx !== -1) allBiliSongs.value.splice(idx, 1)
    // 如果删除的是当前播放的歌曲，停止并尝试切下一首
    if (currentTrack.value?.id === bvid) {
      audio.value?.pause()
      if (activeTrackList.value.length > 0) {
        loadTrack(0)
      } else {
        currentTrack.value = null
        currentTrackIndex.value = -1
      }
    }
    statusMessage.value = '歌曲已删除'
    setTimeout(() => { statusMessage.value = '' }, 2000)
  }

  // ---- 生命周期 ----

  onMounted(async () => {
    initAudio()
    try {
      proxyPort = await window.electronAPI.getProxyPort()
    } catch { /* 无网络时代理不可用 */ }
    await restoreFromDB()
  })

  onUnmounted(() => {
    clearStallTimer()
    if (audio.value) {
      audio.value.pause()
      audio.value.src = ''
      audio.value = null
    }
    blobUrls.forEach((url) => URL.revokeObjectURL(url))
  })

  return {
    // 状态
    activeTrackList,     // ★ 当前歌单的歌曲（替代原 playlist）
    biliPlaylists,       // ★ 所有 B 站歌单
    localTracks,         // ★ 本地歌曲（用于判断"本地文件"标签是否显示）
    currentPlaylistId,   // ★ 当前选中的歌单 ID
    activePlaylistName,  // ★ 当前歌单名称
    currentTrack,
    currentTrackIndex,
    isPlaying, currentTime, duration, volume, isMuted,
    isRestoring, isSyncing, statusMessage,

    // 操作
    togglePlay, play, pause, nextTrack, prevTrack,
    seek, setVolume, toggleMute, formatTime, loadTrack,
    addTracksFromPaths,
    syncBiliPlaylist,
    switchPlaylist,      // ★ 切换歌单
    removePlaylist,      // ★ 删除歌单
    removeSong,          // ★ 删除单曲
    restoreFromDB
  }
}
