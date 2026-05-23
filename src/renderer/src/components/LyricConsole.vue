<template>
  <div class="relative w-full h-full overflow-hidden select-none">
    <!-- 无歌词 -->
    <div v-if="!lyrics.length" class="w-full h-full flex flex-col items-center justify-center gap-4">
      <div class="flex items-end gap-1 h-12">
        <span v-for="i in 8" :key="i" class="w-1.5 rounded-full bg-teal-500/40 animate-wave"
              :style="{ height: `${15 + Math.sin(i * 0.8) * 15}%`, animationDelay: `${i * 0.12}s` }" />
      </div>
      <p class="text-xs text-zinc-500">暂无歌词</p>
    </div>

    <!-- 歌词滚动 -->
    <div v-else class="w-full h-full">
      <div ref="scrollContainer" class="w-full h-full overflow-y-auto lyric-scroll">
        <div class="h-[45vh]" />
        <p v-for="(line, idx) in lyrics" :key="idx" :ref="el => { if (el) lineEls[idx] = el }"
           class="lyric-line shrink-0 py-2 px-4 text-center transition-all duration-500 ease-out"
           :class="idx === activeIndex ? 'text-teal-400 font-bold scale-105 opacity-100' : 'text-zinc-500 scale-95 opacity-30 blur-[0.5px]'"
           :style="idx === activeIndex ? { filter: 'drop-shadow(0 0 8px rgba(45,212,191,0.5))', fontSize: '1.1rem' } : { fontSize: '0.95rem' }"
        >
          {{ line.text }}
          <!-- 纯音乐动效：活跃行下方显示跳动波形 -->
          <span v-if="idx === activeIndex && line.text.includes('纯音乐')" class="flex items-end justify-center gap-0.5 mt-3 h-6">
            <span v-for="i in 4" :key="i" class="w-1 rounded-full bg-teal-400/60 animate-instrumental-bar"
                  :style="{ animationDelay: `${i * 0.15}s` }" />
          </span>
        </p>
        <div class="h-[45vh]" />
      </div>
    </div>

    <!-- 底部控制栏 -->
    <div class="absolute bottom-3 right-3 flex items-center gap-1.5 z-10">
      <div class="flex items-center gap-0.5 px-1.5 py-1 rounded-lg bg-zinc-900/60 border border-white/[0.06] backdrop-blur">
        <button @click="adjustOffset(-500)" class="w-5 h-5 flex items-center justify-center text-[11px] text-zinc-400 hover:text-teal-300 transition-colors rounded">⏪</button>
        <span class="text-[10px] tabular-nums min-w-[40px] text-center" :class="offset !== 0 ? 'text-teal-400/80' : 'text-zinc-600'">{{ (offset / 1000).toFixed(1) }}s</span>
        <button @click="adjustOffset(500)" class="w-5 h-5 flex items-center justify-center text-[11px] text-zinc-400 hover:text-teal-300 transition-colors rounded">⏩</button>
      </div>
      <button v-if="offset !== 0" @click="resetOffset" class="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors px-1">↺</button>

      <!-- 歌词源选择 -->
      <div class="flex items-center gap-0.5 rounded-lg bg-zinc-900/60 border border-white/[0.06] backdrop-blur overflow-hidden">
        <button v-for="opt in sourceOptions" :key="opt.value" @click="handleSourceClick(opt.value)"
                class="px-1.5 py-1 text-[10px] transition-colors whitespace-nowrap"
                :class="activeSource === opt.value ? 'text-teal-400 bg-teal-500/10' : 'text-zinc-500 hover:text-zinc-300'"
                :title="opt.title">{{ opt.label }}</button>
        <!-- 关联搜索按钮 -->
        <button @click="openSearchPanel"
                class="px-1.5 py-1 text-[10px] text-zinc-500 hover:text-amber-300 transition-colors"
                title="手动搜索网易云歌词并精准绑定">🔍</button>
      </div>
    </div>

    <!-- 手动搜索弹窗 -->
    <Teleport to="body">
      <div v-if="showSearch" class="fixed inset-0 z-[100] flex items-center justify-center"
           @click.self="showSearch = false">
        <div class="absolute inset-0 bg-zinc-900/60 backdrop-blur-md" />
        <div class="relative w-[420px] max-h-[520px] bg-zinc-800/90 border border-white/[0.08] rounded-2xl shadow-2xl shadow-black/50 p-5 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <span class="text-sm font-medium text-zinc-200">网易云歌词关联</span>
            <button @click="showSearch = false" class="text-zinc-500 hover:text-zinc-300 text-lg leading-none">&times;</button>
          </div>
          <div class="flex gap-2">
            <input v-model="searchKeyword" @keydown.enter="doSearch"
                   :placeholder="searchPlaceholder"
                   class="flex-1 bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-1.5 text-sm text-zinc-200 placeholder-zinc-500 outline-none focus:border-teal-500/50" />
            <button @click="doSearch" :disabled="searching"
                    class="px-3 py-1.5 rounded-lg text-xs font-medium bg-teal-500/20 text-teal-300 border border-teal-500/30 hover:bg-teal-500/30 transition-all disabled:opacity-40">
              {{ searching ? '搜索中' : '搜索' }}
            </button>
          </div>
          <div class="flex-1 overflow-y-auto max-h-72 space-y-1 min-h-0">
            <div v-if="searchResults.length === 0 && !searching && searched" class="text-center py-8 text-zinc-500 text-xs">未找到匹配歌曲</div>
            <button v-for="song in searchResults" :key="song.id"
                    @click="bindSong(song)"
                    class="w-full text-left px-3 py-2 rounded-lg transition-all duration-150 hover:bg-white/[0.05] group">
              <p class="text-sm text-zinc-200 truncate">{{ song.name }}</p>
              <p class="text-xs text-zinc-500 truncate">{{ song.artist }} {{ song.album ? '· ' + song.album : '' }}</p>
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue'

const props = defineProps({
  lyrics: { type: Array, default: () => [] },
  currentTime: { type: Number, default: 0 },
  offset: { type: Number, default: 0 },
  lyricSource: { type: String, default: 'auto' },
  currentTrackTitle: { type: String, default: '' }
})

const emit = defineEmits(['loadExternalLrc', 'update:offset', 'update:lyricSource', 'bindNeteaseId'])

const sourceOptions = [
  { value: 'auto', label: '自动', title: 'B站优先 → 网易云兜底' },
  { value: 'bilibili', label: 'B站', title: '仅B站字幕' },
  { value: 'netease', label: '网易', title: '仅网易云歌词' },
  { value: 'instrumental', label: '纯音乐', title: '封杀字幕，优雅间奏占位' },
  { value: 'local', label: '本地', title: '导入本地 LRC 文件' }
]

const scrollContainer = ref(null)
const lineEls = ref({})
const activeSource = computed(() => props.lyricSource)

const activeIndex = computed(() => {
  if (!props.lyrics.length) return -1
  const t = (props.currentTime * 1000) + props.offset
  for (let i = 0; i < props.lyrics.length; i++) {
    if (t >= props.lyrics[i].startTime && t <= props.lyrics[i].endTime) return i
  }
  for (let i = 0; i < props.lyrics.length; i++) {
    if (t < props.lyrics[i].startTime) return i
  }
  return -1
})

watch(activeIndex, (newIdx) => {
  if (newIdx < 0) return
  nextTick(() => {
    const el = lineEls.value[newIdx]
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
})

function handleSourceClick(value) {
  if (value === 'local') { emit('loadExternalLrc') }
  else { emit('update:lyricSource', value) }
}

function adjustOffset(delta) { emit('update:offset', props.offset + delta) }
function resetOffset() { emit('update:offset', 0) }

// ---- 手动搜索弹窗 ----
const showSearch = ref(false)
const searchKeyword = ref('')
const searchResults = ref([])
const searching = ref(false)
const searched = ref(false)
const searchPlaceholder = computed(() => props.currentTrackTitle ? `搜索: ${props.currentTrackTitle.slice(0, 20)}...` : '输入歌名搜索')

function openSearchPanel() {
  searchKeyword.value = props.currentTrackTitle || ''
  searchResults.value = []
  searched.value = false
  showSearch.value = true
}

async function doSearch() {
  if (!searchKeyword.value.trim()) return
  searching.value = true
  searchResults.value = await window.electronAPI.neteaseSearchManual(searchKeyword.value.trim())
  searched.value = true
  searching.value = false
}

function bindSong(song) {
  emit('bindNeteaseId', `netease_id:${song.id}`)
  showSearch.value = false
}
</script>

<style scoped>
.lyric-scroll { scroll-behavior: smooth; -ms-overflow-style: none; scrollbar-width: none; }
.lyric-scroll::-webkit-scrollbar { display: none; }
@keyframes wave { 0%, 100% { transform: scaleY(0.5); opacity: 0.4; } 50% { transform: scaleY(1.8); opacity: 1; } }
.animate-wave { animation: wave 0.9s ease-in-out infinite; }
@keyframes instrumentalBar { 0%, 100% { height: 4px; opacity: 0.3; } 50% { height: 18px; opacity: 1; } }
.animate-instrumental-bar { animation: instrumentalBar 1.2s ease-in-out infinite; }
.lyric-line { line-height: 1.6; max-width: 90%; word-break: keep-all; white-space: pre-line; }
</style>
