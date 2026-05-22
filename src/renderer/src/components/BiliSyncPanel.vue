<template>
  <div class="flex items-center gap-2">
    <input
      v-model="mediaId"
      type="text"
      placeholder="收藏夹 ID 或完整链接"
      :disabled="isSyncing"
      class="flex-1 bg-white/[0.06] border border-white/[0.08] rounded-lg px-3 py-1.5
             text-sm text-zinc-200 placeholder-zinc-500
             outline-none focus:border-teal-500/50 transition-colors
             disabled:opacity-50"
      @keydown.enter="handleSync"
    />
    <button
      @click="handleSync"
      :disabled="isSyncing || !mediaId.trim()"
      class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium
             bg-teal-500/20 text-teal-300 border border-teal-500/30
             hover:bg-teal-500/30 hover:border-teal-500/50
             transition-all duration-200
             disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <span v-if="isSyncing" class="flex items-center gap-1">
        <svg class="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
        同步中
      </span>
      <span v-else>同步</span>
    </button>
  </div>
</template>

<script setup>
import { ref } from 'vue'

const props = defineProps({
  isSyncing: { type: Boolean, default: false }
})

const emit = defineEmits(['sync'])

const mediaId = ref('')

/**
 * 从各种 B 站收藏夹链接格式中提取 media_id
 * 支持格式：
 *   - 直接 ID: 3933759730
 *   - API 参数: media_id=3933759730 / media_id:3933759730
 *   - 空间收藏: space.bilibili.com/xxx/favlist?fid=3933759730
 *   - 列表详情: bilibili.com/medialist/detail/ml3933759730
 *   - 列表播放: bilibili.com/medialist/play/ml3933759730
 *   - 短链参数: b23.tv/xxx?fid=3933759730
 */
function extractMediaId(input) {
  // 纯数字
  if (/^\d+$/.test(input)) return input
  // API 参数 media_id=xxx 或 media_id:xxx
  let m = input.match(/media_id[=:](\d+)/)
  if (m) return m[1]
  // fid=xxx 参数（空间收藏夹、短链）
  m = input.match(/[?&]fid=(\d+)/)
  if (m) return m[1]
  // /ml 或 /detail/ml 路径中的数字
  m = input.match(/\/ml(\d+)/)
  if (m) return m[1]
  // /favlist 后任意位置的数字串
  m = input.match(/favlist[^=]*\D(\d{7,})/)
  if (m) return m[1]
  // 最后兜底：匹配路径中 7 位以上纯数字段
  m = input.match(/(\d{7,})/)
  if (m) return m[1]
  return input
}

function handleSync() {
  const val = mediaId.value.trim()
  if (!val) return
  emit('sync', extractMediaId(val))
}
</script>
