<template>
  <div class="text-center">
    <h2 class="text-lg font-semibold text-white truncate px-4" :title="title">
      {{ title || '未选择歌曲' }}
    </h2>
    <p class="text-sm text-zinc-400 mt-1 truncate px-4" :title="artist">
      {{ artist || '未知歌手' }}
    </p>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, default: '' },
  artist: { type: String, default: '' }
})
</script>
