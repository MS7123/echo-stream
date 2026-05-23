<template>
  <div class="absolute inset-0 overflow-hidden -z-10">
    <!-- 液态 Blob 粒子 -->
    <div
      v-for="(color, i) in colors"
      :key="i"
      class="blob-particle"
      :style="{
        background: `radial-gradient(circle at 40% 40%, ${color}33, ${color}11)`,
        animationDelay: `${i * 8}s`
      }"
    />
    <!-- 毛玻璃暗化层 -->
    <div class="absolute inset-0 bg-zinc-950/60 backdrop-blur-[80px] saturate-[180%]" />
  </div>
</template>

<script setup>
defineProps({
  colors: { type: Array, default: () => ['#2dd4bf', '#a855f7', '#ec4899'] }
})
</script>

<style scoped>
.blob-particle {
  position: absolute;
  width: 500px;
  height: 500px;
  border-radius: 50%;
  filter: blur(40px);
  animation: blob-float 25s linear infinite;
}

.blob-particle:nth-child(1) { top: -15%; left: -10%; animation-name: blob-a; }
.blob-particle:nth-child(2) { bottom: -20%; right: -5%; animation-name: blob-b; }
.blob-particle:nth-child(3) { top: 40%; left: 50%; animation-name: blob-c; }

@keyframes blob-a {
  0%   { transform: translate(0, 0) rotate(0deg) scale(1); opacity: 0.7; }
  25%  { transform: translate(120px, 80px) rotate(90deg) scale(1.15); opacity: 0.5; }
  50%  { transform: translate(60px, 160px) rotate(180deg) scale(0.95); opacity: 0.8; }
  75%  { transform: translate(-40px, 60px) rotate(270deg) scale(1.1); opacity: 0.6; }
  100% { transform: translate(0, 0) rotate(360deg) scale(1); opacity: 0.7; }
}

@keyframes blob-b {
  0%   { transform: translate(0, 0) rotate(0deg) scale(1.1); opacity: 0.6; }
  25%  { transform: translate(-100px, -60px) rotate(-90deg) scale(0.9); opacity: 0.8; }
  50%  { transform: translate(-160px, -20px) rotate(-180deg) scale(1.2); opacity: 0.5; }
  75%  { transform: translate(-40px, -100px) rotate(-270deg) scale(0.95); opacity: 0.7; }
  100% { transform: translate(0, 0) rotate(-360deg) scale(1.1); opacity: 0.6; }
}

@keyframes blob-c {
  0%   { transform: translate(0, 0) rotate(0deg) scale(1); opacity: 0.7; }
  25%  { transform: translate(-80px, -40px) rotate(90deg) scale(1.1); opacity: 0.5; }
  50%  { transform: translate(-20px, -120px) rotate(180deg) scale(0.85); opacity: 0.8; }
  75%  { transform: translate(60px, -20px) rotate(270deg) scale(1.15); opacity: 0.6; }
  100% { transform: translate(0, 0) rotate(360deg) scale(1); opacity: 0.7; }
}
</style>
