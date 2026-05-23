<template>
  <div class="w-full h-9 flex items-center justify-between px-4 select-none"
       style="-webkit-app-region: drag"
       @dblclick="handleToggleMaximize">
    <!-- Logo -->
    <div class="flex items-center gap-2">
      <svg class="w-4 h-4 text-teal-400" fill="currentColor" viewBox="0 0 24 24">
        <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55C7.79 13 6 14.79 6 17s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
      </svg>
      <span class="text-xs font-medium text-zinc-300 tracking-wide">EchoStream</span>
    </div>

    <!-- 窗口控制按钮 -->
    <div class="flex items-center -mr-2" style="-webkit-app-region: no-drag">
      <button
        @click="minimize"
        class="w-9 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.06] rounded transition-colors"
        title="最小化"
      >
        <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-width="2" d="M5 12h14"/>
        </svg>
      </button>
      <button
        @click="maximize"
        class="w-9 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.06] rounded transition-colors"
        title="最大化"
      >
        <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-width="2" d="M4 4h16v16H4z"/>
        </svg>
      </button>
      <button
        @click="close"
        class="w-9 h-8 flex items-center justify-center text-zinc-500 hover:text-white hover:bg-red-500/80 rounded transition-colors"
        title="关闭"
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-width="2" d="M6 6l12 12M18 6L6 18"/>
        </svg>
      </button>
    </div>
  </div>
</template>

<script setup>
function minimize() { window.electronAPI.minimizeWindow() }
function maximize() { window.electronAPI.maximizeWindow() }
function close() { window.electronAPI.closeWindow() }
// 双击标题栏切换最大化
function handleToggleMaximize() { window.electronAPI.maximizeWindow() }
</script>
