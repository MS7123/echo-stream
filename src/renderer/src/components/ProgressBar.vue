<template>
  <div class="flex items-center gap-2 w-full">
    <span class="text-xs text-zinc-400 w-10 text-right tabular-nums">{{ formatTime(displayTime) }}</span>
    <div class="relative flex-1 h-6 flex items-center cursor-pointer"
         @mousedown="onDragStart"
         @mouseup="onDragEnd"
         @touchstart.prevent="onDragStart"
         @touchend="onDragEnd">
      <div class="absolute inset-x-0 h-1 rounded-full bg-white/15 overflow-hidden">
        <div class="h-full rounded-full bg-teal-400 transition-[width] duration-150 ease-linear"
             :style="{ width: displayPercent + '%' }"></div>
      </div>
      <input
        type="range"
        min="0"
        :max="duration || 0"
        :value="displayTime"
        step="0.1"
        class="absolute inset-0 w-full opacity-0 cursor-pointer"
        @input="onInput"
        @change="onChange"
      />
    </div>
    <span class="text-xs text-zinc-400 w-10 tabular-nums">{{ formatTime(duration) }}</span>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

const props = defineProps({
  currentTime: { type: Number, default: 0 },
  duration: { type: Number, default: 0 },
  formatTime: { type: Function, required: true }
})

const emit = defineEmits(['seek'])

const isDragging = ref(false)
const dragTime = ref(0)

const displayTime = computed(() => {
  return isDragging.value ? dragTime.value : props.currentTime
})

const displayPercent = computed(() => {
  if (!props.duration) return 0
  return (displayTime.value / props.duration) * 100
})

function onDragStart() {
  isDragging.value = true
}

function onInput(e) {
  dragTime.value = parseFloat(e.target.value)
}

function onChange(e) {
  isDragging.value = false
  emit('seek', parseFloat(e.target.value))
}

function onDragEnd() {
  // touchend 不直接拿到最终值，由 change 事件处理
}
</script>
