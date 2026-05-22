<template>
  <div class="relative w-56 h-56 mx-auto rounded-2xl overflow-hidden shadow-2xl"
       :class="{ 'animate-spin-slow': isPlaying }"
       style="animation-duration: 20s;">
    <div class="w-full h-full rounded-2xl bg-gradient-to-br from-teal-600 via-purple-600 to-pink-500
                flex items-center justify-center">
      <svg class="w-16 h-16 text-white/60" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
      </svg>
    </div>
  </div>
</template>

<script setup>
defineProps({
  isPlaying: { type: Boolean, default: false }
})
</script>

<style scoped>
@keyframes spin-slow {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.animate-spin-slow {
  animation: spin-slow linear infinite;
}
</style>
