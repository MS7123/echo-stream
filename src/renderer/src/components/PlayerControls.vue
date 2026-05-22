<template>
  <div class="flex items-center justify-center gap-6">
    <!-- 上一曲 -->
    <button
      @click="$emit('prev')"
      class="w-10 h-10 flex items-center justify-center rounded-full
             text-zinc-300 hover:text-white hover:bg-white/10
             transition-all duration-200 hover:scale-105 active:scale-95"
      title="上一曲"
    >
      <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/>
      </svg>
    </button>

    <!-- 播放/暂停 -->
    <button
      @click="$emit('togglePlay')"
      class="w-14 h-14 flex items-center justify-center rounded-full
             bg-teal-500 hover:bg-teal-400 text-zinc-900
             shadow-lg shadow-teal-500/25
             transition-all duration-200 hover:scale-110 active:scale-95"
      title="播放 / 暂停"
    >
      <!-- 暂停图标 -->
      <svg v-if="isPlaying" class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
        <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>
      </svg>
      <!-- 播放图标 -->
      <svg v-else class="w-6 h-6 ml-0.5" fill="currentColor" viewBox="0 0 24 24">
        <path d="M8 5v14l11-7z"/>
      </svg>
    </button>

    <!-- 下一曲 -->
    <button
      @click="$emit('next')"
      class="w-10 h-10 flex items-center justify-center rounded-full
             text-zinc-300 hover:text-white hover:bg-white/10
             transition-all duration-200 hover:scale-105 active:scale-95"
      title="下一曲"
    >
      <svg class="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
        <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/>
      </svg>
    </button>
  </div>
</template>

<script setup>
defineProps({
  isPlaying: { type: Boolean, default: false }
})

defineEmits(['prev', 'next', 'togglePlay'])
</script>
