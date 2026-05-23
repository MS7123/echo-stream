<template>
  <div class="relative w-40 h-40 mx-auto rounded-full overflow-hidden shadow-2xl"
       :class="{ 'animate-spin-slow': isPlaying }"
       style="animation-duration: 20s;">
    <!-- 真实封面图 -->
    <img
      v-if="coverUrl && !coverError"
      :src="coverUrl"
      referrerpolicy="no-referrer"
      class="w-full h-full object-cover"
      @error="onCoverError"
    />
    <!-- 占位渐变 -->
    <div v-if="!coverUrl || coverError" class="w-full h-full rounded-full bg-gradient-to-br from-teal-600 via-purple-600 to-pink-500
                flex items-center justify-center">
      <svg class="w-12 h-12 text-white/60" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
      </svg>
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  isPlaying: { type: Boolean, default: false },
  coverUrl: { type: String, default: '' }
})

const coverError = ref(false)

watch(() => props.coverUrl, () => {
  coverError.value = false
})

function onCoverError() {
  coverError.value = true
}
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
