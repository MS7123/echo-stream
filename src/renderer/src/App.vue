<template>
  <div class="w-full h-screen flex flex-col bg-zinc-950 relative overflow-hidden">
    <DynamicBackground :colors="coverColors.length ? coverColors : defaultColors" />
    <TitleBar class="relative z-20 shrink-0" />

    <div class="flex-1 flex items-stretch relative z-10 min-h-0">
      <!-- 歌词区 -->
      <div class="flex-1 flex items-center justify-center min-w-0">
        <LyricConsole
          :lyrics="currentLyrics" :current-time="currentTime"
          :offset="currentSongOffset" :lyric-source="lyricSource" :current-track-title="currentTrack?.title || ''"
          @update:offset="handleOffsetChange"
          @update:lyric-source="s => changeLyricSource(s, true)"
          @load-external-lrc="loadExternalLrc"
          @bind-netease-id="s => changeLyricSource(s, false)"
        />
      </div>

      <!-- 播放器卡片 -->
      <div class="w-[380px] shrink-0 flex items-center justify-center pr-6 min-w-0">
        <div class="w-[356px] bg-white/[0.05] backdrop-blur-xl border border-white/[0.08] rounded-3xl px-6 py-6 shadow-2xl shadow-black/40 flex flex-col min-w-0">
          <AlbumCover :is-playing="isPlaying" :cover-url="currentTrack?.coverUrl || currentTrack?.displayCoverUrl" />
          <TrackInfo class="mt-4" :title="currentTrack?.title" :artist="currentTrack?.artist" />
          <div v-if="statusMessage" class="mt-2 text-center"><span class="text-xs text-teal-400/80">{{ statusMessage }}</span></div>
          <ProgressBar class="mt-3" :current-time="currentTime" :duration="duration" :format-time="formatTime" @seek="seek" />
          <PlayerControls class="mt-3" :is-playing="isPlaying" @prev="prevTrack" @next="nextTrack" @toggle-play="togglePlay" />
          <div class="flex justify-between items-center mt-3 px-2">
            <button @click="togglePlayMode" class="text-xs font-medium transition-all duration-150 flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-white/[0.03]"
                    :class="playMode === 'random' ? 'text-purple-400 border-purple-500/30' : 'text-teal-400 border-teal-500/30'">
              <span>{{ playMode === 'random' ? '🔀 随机' : '🔁 顺序' }}</span>
            </button>
            <VolumeControl :volume="volume" :is-muted="isMuted" @volume-change="setVolume" @toggle-mute="toggleMute" />
          </div>

          <!-- 登录 + 同步 -->
          <div class="mt-3 flex items-center gap-2">
            <button v-if="!biliUser.loggedIn" @click="handleBiliLogin" :disabled="isLoggingIn"
                    class="shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-pink-500/20 text-pink-300 border border-pink-500/30
                           hover:bg-pink-500/30 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
            >{{ isLoggingIn ? '等待扫码...' : 'B站登录' }}</button>
            <span v-else class="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] bg-pink-500/10 text-pink-300/80 border border-pink-500/20">
              <svg class="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
              {{ biliUser.uname || '已登录' }}
            </span>
            <BiliSyncPanel :is-syncing="isSyncing" @sync="syncBiliPlaylist" class="flex-1" />
          </div>

          <!-- 歌单选择器 -->
          <div class="mt-3 border-t border-white/[0.06] pt-3 min-w-0 max-w-[308px]">
            <div ref="playlistScrollRef" @wheel="handlePlaylistWheel"
                 class="flex items-center gap-1.5 overflow-x-auto pb-2 w-full flex-nowrap scrollbar-none select-none">
              <button @click="switchPlaylist('__all__')" class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-150"
                      :class="currentPlaylistId === '__all__' ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30' : 'bg-white/[0.04] text-zinc-400 border border-white/[0.06] hover:text-zinc-200'">全部</button>

              <template v-for="(pl, idx) in biliPlaylists" :key="pl.id">
                <button @click="switchPlaylist(pl.id)"
                        draggable="true"
                        @dragstart="handleDragStart($event, 'bili', idx)"
                        @dragover.prevent
                        @dragenter="handleDragEnter($event)"
                        @dragleave="handleDragLeave($event)"
                        @drop="handleDrop($event, 'bili', idx)"
                        @contextmenu.prevent="showPlaylistMenu($event, pl)"
                        class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-200 cursor-grab active:cursor-grabbing border border-transparent"
                        :class="currentPlaylistId === pl.id ? 'bg-teal-500/20 text-teal-300 border-teal-500/30' : 'bg-white/[0.04] text-zinc-400 border-white/[0.06] hover:text-zinc-200'">
                  {{ pl.title }}
                </button>
              </template>

              <template v-for="(pl, idx) in customPlaylists" :key="pl.id">
                <button @click="switchPlaylist(pl.id)"
                        draggable="true"
                        @dragstart="handleDragStart($event, 'custom', idx)"
                        @dragover.prevent
                        @dragenter="handleDragEnter($event)"
                        @dragleave="handleDragLeave($event)"
                        @drop="handleDrop($event, 'custom', idx)"
                        @contextmenu.prevent="showCustomPlaylistMenu($event, pl)"
                        class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-200 cursor-grab active:cursor-grabbing border border-transparent"
                        :class="currentPlaylistId === pl.id ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' : 'bg-white/[0.04] text-zinc-400 border-white/[0.06] hover:text-zinc-200'">
                  {{ pl.name }}
                </button>
              </template>

              <button v-if="localTracks.length > 0" @click="switchPlaylist('__local__')"
                      class="shrink-0 px-3 py-1 rounded-full text-xs font-medium transition-all duration-150"
                      :class="currentPlaylistId === '__local__' ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30' : 'bg-white/[0.04] text-zinc-400 border border-white/[0.06] hover:text-zinc-200'">本地文件</button>

              <!-- 新建歌单 -->
              <button @click="showNewPlaylistInput" class="shrink-0 w-5 h-5 rounded-full border border-dashed border-zinc-600 text-zinc-500 hover:text-teal-400 hover:border-teal-500/50 flex items-center justify-center text-xs transition-all">+</button>
            </div>

            <div class="flex items-center justify-between mt-2 mb-1">
              <p class="text-xs text-zinc-500 font-medium truncate mr-2">{{ activePlaylistName }}</p>
              <button @click="importLocalFiles" class="shrink-0 text-xs text-teal-400 hover:text-teal-300 transition-colors flex items-center gap-1">
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>本地
              </button>
            </div>

            <div v-if="isRestoring" class="text-center py-4 text-zinc-500 text-sm"><p>正在恢复...</p></div>
            <div v-else-if="activeTrackList.length === 0" class="text-center py-4 text-zinc-500 text-sm">
              <p>该歌单暂无歌曲</p>
            </div>
            <div v-else class="space-y-0.5 max-h-36 overflow-y-auto">
              <div v-for="(track, idx) in activeTrackList" :key="track.id"
                   class="relative group/song"
                   @contextmenu.prevent="showSongMenu($event, track)">
                <button @click="loadTrack(idx); play()"
                        class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-all duration-150"
                        :class="[isCurrentTrack(track) ? 'bg-teal-500/10 text-teal-300'
                          : track.hasError ? 'text-red-500/40 line-through'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200']">
                  <span class="text-xs w-5 tabular-nums text-zinc-500">{{ idx + 1 }}</span>
                  <div class="flex-1 min-w-0"><p class="text-sm truncate">{{ track.title }}</p><p class="text-xs text-zinc-500 truncate">{{ track.artist }}</p></div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 右键菜单 -->
    <div v-if="contextMenu.show" class="fixed z-50 rounded-lg bg-zinc-800 border border-white/[0.08] shadow-2xl shadow-black/50 py-1 min-w-[140px] backdrop-blur-xl"
         :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }">
      <button v-for="item in contextMenu.items" :key="item.label"
              @click="item.action(); contextMenu.show = false"
              class="w-full text-left px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06] transition-colors flex items-center gap-2"
              :class="item.danger ? 'text-red-400 hover:text-red-300' : ''">{{ item.label }}</button>
    </div>

    <!-- 新建歌单弹窗 -->
    <div v-if="showNewInput" class="fixed inset-0 z-50 flex items-center justify-center bg-black/40" @click.self="showNewInput=false">
      <div class="bg-zinc-800 border border-white/[0.08] rounded-xl p-4 w-64 shadow-2xl">
        <input v-model="newPlaylistName" @keydown.enter="handleCreatePlaylist" placeholder="歌单名称" autofocus
               class="w-full bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-teal-500/50" />
        <div class="flex justify-end gap-2 mt-3">
          <button @click="showNewInput=false" class="px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200">取消</button>
          <button @click="handleCreatePlaylist" :disabled="!newPlaylistName.trim()"
                  class="px-3 py-1 text-xs bg-teal-500/20 text-teal-300 rounded-lg hover:bg-teal-500/30 disabled:opacity-40">创建</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import AlbumCover from './components/AlbumCover.vue'
import TrackInfo from './components/TrackInfo.vue'
import ProgressBar from './components/ProgressBar.vue'
import PlayerControls from './components/PlayerControls.vue'
import VolumeControl from './components/VolumeControl.vue'
import BiliSyncPanel from './components/BiliSyncPanel.vue'
import LyricConsole from './components/LyricConsole.vue'
import DynamicBackground from './components/DynamicBackground.vue'
import TitleBar from './components/TitleBar.vue'
import { usePlayer } from './composables/usePlayer'

const biliUser = ref({ loggedIn: false, uid: '', uname: '' })
const isLoggingIn = ref(false)

onMounted(async () => {
  const status = await window.electronAPI?.checkBiliLogin()
  if (status) biliUser.value = status
})

async function handleBiliLogin() {
  isLoggingIn.value = true
  const result = await window.electronAPI.biliLogin()
  if (result.success) biliUser.value = { loggedIn: true, uid: result.uid, uname: result.uname || '' }
  isLoggingIn.value = false
}

const {
  activeTrackList, biliPlaylists, localTracks, currentPlaylistId, activePlaylistName,
  currentTrack, currentTrackIndex,
  isPlaying, currentTime, duration, volume, isMuted,
  isRestoring, isSyncing, statusMessage,
  currentLyrics, currentSongOffset, coverColors,
  togglePlay, play, pause, nextTrack, prevTrack,
  seek, setVolume, toggleMute, formatTime, loadTrack,
  addTracksFromPaths, syncBiliPlaylist, switchPlaylist, removePlaylist, removeSong,
  loadExternalLrc, saveOffset, changeLyricSource, lyricSource,
  customPlaylists, createCustomPlaylist, deleteCustomPlaylistById, addToCustomPlaylist,
  playMode, togglePlayMode, updatePlaylistsOrder
} = usePlayer()

const defaultColors = ['#2dd4bf', '#a855f7', '#ec4899']
function isCurrentTrack(t) { return currentTrack.value?.id === t.id }
function handleOffsetChange(v) { saveOffset(currentTrack.value?.id, v) }

// 右键菜单
const contextMenu = ref({ show: false, x: 0, y: 0, items: [] })

function showPlaylistMenu(e, pl) {
  contextMenu.value = { show: true, x: e.clientX, y: e.clientY, items: [
    { label: '删除歌单', action: () => { if (confirm(`确定删除「${pl.title}」吗？`)) removePlaylist(pl.id) }, danger: true }
  ]}
}

function showCustomPlaylistMenu(e, pl) {
  contextMenu.value = { show: true, x: e.clientX, y: e.clientY, items: [
    { label: '删除歌单', action: () => { if (confirm(`确定删除「${pl.name}」吗？`)) deleteCustomPlaylistById(pl.id) }, danger: true }
  ]}
}

function showSongMenu(e, track) {
  const items = []
  if (track.streamUrl) {
    items.push({ label: '删除歌曲', action: () => { if (confirm(`确定删除「${track.title}」吗？`)) removeSong(track.id) }, danger: true })
  }
  // 添加到自定义歌单
  if (track.cid) {
    for (const pl of customPlaylists.value) {
      items.push({ label: `添加到「${pl.name}」`, action: () => addToCustomPlaylist(pl.id, track) })
    }
  }
  if (items.length === 0) return
  contextMenu.value = { show: true, x: e.clientX, y: e.clientY, items }
}

// 点击空白关闭菜单
window.addEventListener('click', () => { contextMenu.value.show = false })

// 新建歌单
const showNewInput = ref(false)
const newPlaylistName = ref('')
function showNewPlaylistInput() { showNewInput.value = true; newPlaylistName.value = '' }
async function handleCreatePlaylist() {
  if (!newPlaylistName.value.trim()) return
  await createCustomPlaylist(newPlaylistName.value.trim())
  showNewInput.value = false
}

async function importLocalFiles() {
  if (!window.electronAPI?.openAudioFiles) return alert('仅 Electron 桌面端可用')
  const paths = await window.electronAPI.openAudioFiles()
  if (paths.length > 0) addTracksFromPaths(paths)
}

// 拖拽 + 横向滚轮
const playlistScrollRef = ref(null)
const dragData = ref({ type: null, index: -1 })

function handlePlaylistWheel(e) {
  if (playlistScrollRef.value) {
    e.preventDefault()
    playlistScrollRef.value.scrollLeft += e.deltaY * 0.8
  }
}

function handleDragStart(e, type, index) {
  dragData.value = { type, index }
  e.dataTransfer.effectAllowed = 'move'
  e.currentTarget.style.opacity = '0.3'
}

function handleDragEnter(e) {
  const btn = e.currentTarget
  if (btn) btn.classList.add('scale-105', '!border-teal-400', 'text-teal-300')
}

function handleDragLeave(e) {
  const btn = e.currentTarget
  if (btn) btn.classList.remove('scale-105', '!border-teal-400', 'text-teal-300')
}

function handleDrop(e, type, targetIndex) {
  e.currentTarget.style.opacity = '1'
  e.currentTarget.classList.remove('scale-105', 'text-teal-300')
  if (dragData.value.type === type && dragData.value.index !== -1 && dragData.value.index !== targetIndex) {
    updatePlaylistsOrder(type, dragData.value.index, targetIndex)
  }
  dragData.value = { type: null, index: -1 }
}
</script>
