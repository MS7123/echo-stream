<template>
  <div class="w-full h-screen bg-zinc-950 flex items-center justify-center">
    <!-- 播放器卡片 -->
    <div class="w-[440px] bg-white/[0.04] backdrop-blur-xl border border-white/[0.08]
                rounded-3xl px-8 py-8 shadow-2xl shadow-black/40">
      <!-- 封面 -->
      <AlbumCover :is-playing="isPlaying" :cover-url="currentTrack?.coverUrl || currentTrack?.displayCoverUrl" />

      <!-- 歌曲信息 -->
      <TrackInfo
        class="mt-4"
        :title="currentTrack?.title"
        :artist="currentTrack?.artist"
      />

      <!-- 状态消息 -->
      <div v-if="statusMessage" class="mt-2 text-center">
        <span class="text-xs text-teal-400/80">{{ statusMessage }}</span>
      </div>

      <!-- 进度条 -->
      <ProgressBar
        class="mt-3"
        :current-time="currentTime"
        :duration="duration"
        :format-time="formatTime"
        @seek="seek"
      />

      <!-- 播放控制 -->
      <PlayerControls
        class="mt-3"
        :is-playing="isPlaying"
        @prev="prevTrack"
        @next="nextTrack"
        @toggle-play="togglePlay"
      />

      <!-- 音量控制 -->
      <div class="flex justify-center mt-2">
        <VolumeControl
          :volume="volume"
          :is-muted="isMuted"
          @volume-change="setVolume"
          @toggle-mute="toggleMute"
        />
      </div>

      <!-- B 站同步面板 -->
      <div class="mt-3">
        <BiliSyncPanel :is-syncing="isSyncing" @sync="syncBiliPlaylist" />
      </div>

      <!-- 歌单选择器 -->
      <div class="mt-3 border-t border-white/[0.06] pt-3">
        <div v-if="biliPlaylists.length > 0 || localTracks.length > 0"
             class="flex items-center gap-1.5 overflow-x-auto pb-1">
          <!-- 全部 -->
          <button
            @click="switchPlaylist('__all__')"
            class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-150"
            :class="currentPlaylistId === '__all__'
              ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
              : 'bg-white/[0.04] text-zinc-400 border border-white/[0.06] hover:text-zinc-200'"
          >全部</button>

          <!-- B站歌单 -->
          <div
            v-for="pl in biliPlaylists"
            :key="pl.id"
            class="shrink-0 relative group/pl"
          >
            <button
              @click="switchPlaylist(pl.id)"
              class="px-3 py-1 rounded-full text-xs font-medium transition-all duration-150"
              :class="currentPlaylistId === pl.id
                ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
                : 'bg-white/[0.04] text-zinc-400 border border-white/[0.06] hover:text-zinc-200'"
            >{{ pl.title }}</button>
            <!-- 删除按钮：hover 时显示 -->
            <button
              @click.stop="handleDeletePlaylist(pl.id, pl.title)"
              class="absolute -top-1 -right-1 w-4 h-4 rounded-full
                     bg-red-500/80 text-white text-[10px] leading-none
                     flex items-center justify-center
                     opacity-0 group-hover/pl:opacity-100 transition-opacity
                     hover:bg-red-500"
              title="删除歌单"
            >×</button>
          </div>

          <!-- 本地 -->
          <button
            v-if="localTracks.length > 0"
            @click="switchPlaylist('__local__')"
            class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-150"
            :class="currentPlaylistId === '__local__'
              ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
              : 'bg-white/[0.04] text-zinc-400 border border-white/[0.06] hover:text-zinc-200'"
          >本地文件</button>
        </div>

        <!-- 导入本地 + 当前歌单标题 -->
        <div class="flex items-center justify-between mt-2 mb-1">
          <p class="text-xs text-zinc-500 font-medium truncate mr-2">{{ activePlaylistName }}</p>
          <button
            @click="importLocalFiles"
            class="shrink-0 text-xs text-teal-400 hover:text-teal-300 transition-colors
                   flex items-center gap-1"
          >
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
            </svg>
            本地
          </button>
        </div>

        <!-- 恢复中 -->
        <div v-if="isRestoring" class="text-center py-6 text-zinc-500 text-sm">
          <p>正在恢复播放列表...</p>
        </div>

        <!-- 空状态 -->
        <div v-else-if="activeTrackList.length === 0" class="text-center py-6 text-zinc-500 text-sm">
          <p v-if="currentPlaylistId === '__local__'">暂无本地文件</p>
          <p v-else>该歌单暂无歌曲</p>
          <p class="mt-1 text-xs text-zinc-600">同步 B 站收藏夹或导入本地音频</p>
        </div>

        <!-- 歌曲列表 -->
        <div v-else class="space-y-0.5 max-h-44 overflow-y-auto">
          <div
            v-for="(track, idx) in activeTrackList"
            :key="track.id"
            class="relative group/song"
          >
            <button
              @click="loadTrack(idx); play()"
              class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left
                     transition-all duration-150 group"
              :class="[isCurrentTrack(track)
                ? 'bg-teal-500/10 text-teal-300'
                : track.hasError
                  ? 'text-red-500/40 line-through'
                  : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200']"
            >
              <span class="text-xs w-5 tabular-nums text-zinc-500 group-hover:text-zinc-400">
                {{ idx + 1 }}
              </span>
              <div class="flex-1 min-w-0">
                <p class="text-sm truncate">{{ track.title }}</p>
                <p class="text-xs text-zinc-500 truncate">{{ track.artist }}</p>
              </div>
            </button>
            <!-- 单曲删除按钮（仅 B 站歌曲） -->
            <button
              v-if="track.streamUrl"
              @click.stop="handleDeleteSong(track.id, track.title)"
              class="absolute right-2 top-1/2 -translate-y-1/2
                     w-5 h-5 rounded-full
                     bg-red-500/70 text-white text-[10px] leading-none
                     flex items-center justify-center
                     opacity-0 group-hover/song:opacity-100 transition-opacity
                     hover:bg-red-500"
              title="删除歌曲"
            >×</button>
          </div>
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
import BiliSyncPanel from './components/BiliSyncPanel.vue'
import { usePlayer } from './composables/usePlayer'

const {
  activeTrackList, biliPlaylists, localTracks, currentPlaylistId, activePlaylistName,
  currentTrack, currentTrackIndex,
  isPlaying, currentTime, duration, volume, isMuted,
  isRestoring, isSyncing, statusMessage,
  togglePlay, play, pause, nextTrack, prevTrack,
  seek, setVolume, toggleMute, formatTime, loadTrack,
  addTracksFromPaths, syncBiliPlaylist, switchPlaylist, removePlaylist, removeSong
} = usePlayer()

// 高亮：当前播放的歌曲 ID 是否匹配
function isCurrentTrack(track) {
  return currentTrack.value?.id === track.id
}

async function handleDeletePlaylist(playlistId, title) {
  if (confirm(`确定删除收藏夹「${title}」及其所有歌曲吗？`)) {
    await removePlaylist(playlistId)
  }
}

async function handleDeleteSong(bvid, title) {
  if (confirm(`确定删除歌曲「${title}」吗？`)) {
    await removeSong(bvid)
  }
}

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
