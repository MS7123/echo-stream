import { ref, onMounted, onUnmounted } from 'vue'

const STORAGE_KEY = 'echostream_playlist_paths'

function getMimeType(filePath) {
  const ext = filePath.split('.').pop()?.toLowerCase()
  const map = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    wma: 'audio/x-ms-wma',
    ape: 'audio/ape',
    wv: 'audio/wavpack'
  }
  return map[ext] || 'audio/mpeg'
}

export function usePlayer() {
  const audio = ref(null)
  const playlist = ref([])
  const currentTrackIndex = ref(0)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(0.7)
  const isMuted = ref(false)
  const lastVolume = ref(0.7)
  const currentTrack = ref(null)
  const isRestoring = ref(false)
  const blobUrls = []

  function initAudio() {
    if (audio.value) return
    audio.value = new Audio()
    audio.value.volume = volume.value
    audio.value.addEventListener('loadedmetadata', () => {
      duration.value = audio.value.duration
    })
    audio.value.addEventListener('timeupdate', () => {
      // 拖动进度条时不更新 currentTime，避免进度条跳动
      currentTime.value = audio.value.currentTime
    })
    audio.value.addEventListener('ended', () => {
      nextTrack()
    })
    audio.value.addEventListener('play', () => {
      isPlaying.value = true
    })
    audio.value.addEventListener('pause', () => {
      isPlaying.value = false
    })
    audio.value.addEventListener('error', (e) => {
      console.error('音频加载失败:', e.target.error?.message)
      isPlaying.value = false
    })
  }

  function loadTrack(index) {
    if (!audio.value) initAudio()
    if (index < 0 || index >= playlist.value.length) return
    currentTrackIndex.value = index
    currentTrack.value = playlist.value[index]
    currentTime.value = 0
    duration.value = 0

    if (currentTrack.value.audioUrl) {
      audio.value.src = currentTrack.value.audioUrl
      audio.value.load()
    }
  }

  function togglePlay() {
    if (!audio.value || !currentTrack.value) return
    if (!audio.value.src && currentTrack.value.audioUrl) {
      audio.value.src = currentTrack.value.audioUrl
      audio.value.load()
    }
    if (isPlaying.value) {
      audio.value.pause()
    } else {
      audio.value.play().catch((err) => {
        console.error('播放失败:', err)
      })
    }
  }

  function play() {
    if (!audio.value || !currentTrack.value) return
    if (currentTrack.value.audioUrl && !audio.value.src) {
      audio.value.src = currentTrack.value.audioUrl
      audio.value.load()
    }
    audio.value.play().catch((err) => {
      console.error('播放失败:', err)
    })
  }

  function pause() {
    if (audio.value) audio.value.pause()
  }

  function nextTrack() {
    if (playlist.value.length === 0) return
    const next = (currentTrackIndex.value + 1) % playlist.value.length
    loadTrack(next)
    if (audio.value?.src) {
      setTimeout(() => play(), 150)
    }
  }

  function prevTrack() {
    if (playlist.value.length === 0) return
    const prev = (currentTrackIndex.value - 1 + playlist.value.length) % playlist.value.length
    loadTrack(prev)
    if (audio.value?.src) {
      setTimeout(() => play(), 150)
    }
  }

  function seek(time) {
    if (audio.value) {
      audio.value.currentTime = time
    }
  }

  function setVolume(vol) {
    volume.value = vol
    if (audio.value) {
      audio.value.volume = vol
    }
    if (vol > 0) {
      isMuted.value = false
    }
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

  /**
   * 通过 IPC 读取本地音频文件并加入播放列表，同时持久化路径到 localStorage
   */
  async function addTracksFromPaths(filePaths, saveToStorage = true) {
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
        audioUrl,
        filePath
      }
    })

    playlist.value = [...playlist.value, ...newTracks]

    if (saveToStorage) {
      persistPaths()
    }

    if (!currentTrack.value) {
      loadTrack(0)
    }
  }

  /** 将所有曲目文件路径存入 localStorage */
  function persistPaths() {
    const paths = playlist.value
      .filter((t) => t.filePath)
      .map((t) => t.filePath)
    if (paths.length > 0) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(paths))
    }
  }

  /** 启动时从 localStorage 恢复播放列表 */
  async function restorePlaylist() {
    isRestoring.value = true
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const paths = JSON.parse(raw)
      if (paths.length === 0) return
      await addTracksFromPaths(paths, false)
    } catch {
      // 数据损坏，清除
      localStorage.removeItem(STORAGE_KEY)
    } finally {
      isRestoring.value = false
    }
  }

  onMounted(() => {
    initAudio()
    restorePlaylist()
  })

  onUnmounted(() => {
    if (audio.value) {
      audio.value.pause()
      audio.value.src = ''
      audio.value = null
    }
    blobUrls.forEach((url) => URL.revokeObjectURL(url))
  })

  return {
    playlist,
    currentTrack,
    currentTrackIndex,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMuted,
    isRestoring,
    togglePlay,
    play,
    pause,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    toggleMute,
    formatTime,
    loadTrack,
    addTracksFromPaths
  }
}
