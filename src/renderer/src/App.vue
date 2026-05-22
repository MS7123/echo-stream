<template>
  <div class="w-full h-screen bg-zinc-950 flex items-center justify-center">
    <!-- 播放器卡片 -->
    <div class="w-[420px] bg-white/[0.04] backdrop-blur-xl border border-white/[0.08]
                rounded-3xl px-8 py-10 shadow-2xl shadow-black/40">
      <!-- 封面 -->
      <AlbumCover :is-playing="isPlaying" />

      <!-- 歌曲信息 -->
      <TrackInfo
        class="mt-6"
        :title="currentTrack?.title"
        :artist="currentTrack?.artist"
      />

      <!-- 进度条 -->
      <ProgressBar
        class="mt-5"
        :current-time="currentTime"
        :duration="duration"
        :format-time="formatTime"
        @seek="seek"
      />

      <!-- 播放控制 -->
      <PlayerControls
        class="mt-5"
        :is-playing="isPlaying"
        @prev="prevTrack"
        @next="nextTrack"
        @toggle-play="togglePlay"
      />

      <!-- 音量控制 -->
      <div class="flex justify-center mt-4">
        <VolumeControl
          :volume="volume"
          :is-muted="isMuted"
          @volume-change="setVolume"
          @toggle-mute="toggleMute"
        />
      </div>

      <!-- 歌单 -->
      <div class="mt-6 border-t border-white/[0.06] pt-4">
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs text-zinc-500 font-medium">播放列表</p>
          <button
            @click="importLocalFiles"
            class="text-xs text-teal-400 hover:text-teal-300 transition-colors
                   flex items-center gap-1"
          >
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M12 4v16m8-8H4" />
            </svg>
            导入本地音乐
          </button>
        </div>

        <!-- 恢复中 -->
        <div v-if="isRestoring"
             class="text-center py-8 text-zinc-500 text-sm">
          <p>正在恢复播放列表...</p>
        </div>

        <!-- 空状态 -->
        <div v-else-if="playlist.length === 0"
             class="text-center py-8 text-zinc-500 text-sm">
          <p>播放列表为空</p>
          <p class="mt-1 text-xs text-zinc-600">点击上方按钮导入本地音频文件</p>
        </div>

        <!-- 歌单列表 -->
        <div v-else class="space-y-0.5 max-h-36 overflow-y-auto">
          <button
            v-for="(track, idx) in playlist"
            :key="track.id"
            @click="loadTrack(idx); play()"
            class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left
                   transition-all duration-150 group"
            :class="idx === currentTrackIndex
              ? 'bg-teal-500/10 text-teal-300'
              : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'"
          >
            <span class="text-xs w-5 tabular-nums text-zinc-500 group-hover:text-zinc-400">
              {{ idx + 1 }}
            </span>
            <div class="flex-1 min-w-0">
              <p class="text-sm truncate">{{ track.title }}</p>
              <p class="text-xs text-zinc-500 truncate">{{ track.artist }}</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import AlbumCover from './components/AlbumCover.vue'
import TrackInfo from './components/TrackInfo.vue'
import ProgressBar from './components/ProgressBar.vue'
import PlayerControls from './components/PlayerControls.vue'
import VolumeControl from './components/VolumeControl.vue'
import { usePlayer } from './composables/usePlayer'

const {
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
} = usePlayer()

async function importLocalFiles() {
  if (!window.electronAPI?.openAudioFiles) {
    alert('本地文件导入仅在 Electron 桌面端可用')
    return
  }
  const filePaths = await window.electronAPI.openAudioFiles()
  if (filePaths.length > 0) {
    addTracksFromPaths(filePaths)
  }
}
</script>
