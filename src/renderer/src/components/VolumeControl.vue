<template>
  <div class="flex items-center gap-2">
    <!-- 音量图标 -->
    <button
      @click="$emit('toggleMute')"
      class="w-8 h-8 flex items-center justify-center rounded-full
             text-zinc-400 hover:text-white hover:bg-white/10
             transition-all duration-200"
      title="静音 / 取消静音"
    >
      <!-- 静音 -->
      <svg v-if="isMuted || volume === 0" class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
        <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/>
      </svg>
      <!-- 低音量 -->
      <svg v-else-if="volume < 0.3" class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
        <path d="M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>
      </svg>
      <!-- 中音量 -->
      <svg v-else-if="volume < 0.7" class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
        <path d="M18.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 9v6h4l5 5V4L9 9H5z"/>
      </svg>
      <!-- 高音量 -->
      <svg v-else class="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
        <path d="M3 9v6h4l5 5V4L9 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/>
      </svg>
    </button>

    <!-- 音量滑块 -->
    <div class="relative w-24 h-6 flex items-center">
      <div class="absolute inset-x-0 h-0.5 rounded-full bg-white/15 overflow-hidden">
        <div class="h-full rounded-full bg-teal-400" :style="{ width: displayVolume + '%' }"></div>
      </div>
      <input
        type="range"
        min="0"
        max="1"
        :value="isMuted ? 0 : volume"
        step="0.01"
        class="volume-slider absolute inset-0 w-full opacity-0 cursor-pointer"
        @input="$emit('volumeChange', parseFloat($event.target.value))"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  volume: { type: Number, default: 0.7 },
  isMuted: { type: Boolean, default: false }
})

defineEmits(['volumeChange', 'toggleMute'])

const displayVolume = computed(() => {
  if (props.isMuted) return 0
  return props.volume * 100
})
</script>
