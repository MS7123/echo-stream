# EchoStream 阶段一开发日志

**日期**：2026-05-20  
**目标**：搭建 Electron 桌面应用骨架，实现完整播放控制功能  
**开发方式**：AI Vibecoding（Claude Code 辅助），人工决策与验证

---

## 一、技术栈选型

| 层级 | 技术 | 版本 | 选型理由 |
|---|---|---|---|
| 桌面框架 | Electron | 34.5.0 | 全 JS 生态，比 Tauri/Rust 学习成本低，适合本科生 |
| 构建工具 | electron-vite | 3.0.3 | 开箱即用集成 Electron 主进程/预加载/渲染进程三端构建 |
| 前端框架 | Vue 3 Composition API | 3.5.13 | 中文文档完善，Composition API 逻辑复用清晰 |
| CSS 框架 | Tailwind CSS | 4.1.12 | 原子化 CSS，与 AI 协作生成 UI 效率极高 |
| 状态管理 | Vue Composables | — | 阶段一状态简单，暂不引入 Pinia，用 `usePlayer()` 集中管理 |
| 本地持久化 | localStorage | — | 简单可靠，存储歌单文件路径数组 |

## 二、项目架构

```
echo-stream/
├── electron.vite.config.mjs     # 三端构建配置
├── package.json
├── src/
│   ├── main/index.js            # Electron 主进程：窗口管理 + IPC + 文件I/O
│   ├── preload/index.js         # 安全隔离桥：暴露有限 API 给渲染进程
│   └── renderer/
│       ├── index.html
│       └── src/
│           ├── main.js          # Vue 入口
│           ├── App.vue          # 根组件：布局 + 数据流分发
│           ├── style.css        # Tailwind 指令 + 自定义 range 样式
│           ├── components/
│           │   ├── AlbumCover.vue       # 封面（渐变色占位 + 旋转动画）
│           │   ├── TrackInfo.vue        # 歌名 + 歌手
│           │   ├── PlayerControls.vue   # 播控按钮组
│           │   ├── ProgressBar.vue      # 进度条（拖动不 seek，松手跳转）
│           │   └── VolumeControl.vue    # 音量滑块 + 静音切换
│           └── composables/
│               └── usePlayer.js  # 播放器核心：Audio 生命周期 + 状态管理
```

### 数据流设计

```
usePlayer()  ─── 持有全部响应式状态 ───┐
  playlist[]                           │
  currentTrack                         │ props 向下分发
  isPlaying, currentTime, duration     │
  volume, isMuted                      │
                                       ▼
  ┌────── App.vue ──────────────────────────┐
  │  ┌─ AlbumCover    ← isPlaying          │
  │  ├─ TrackInfo     ← title, artist      │
  │  ├─ ProgressBar   ← currentTime, duration ── @seek ──┐
  │  ├─ PlayerControls← isPlaying ── @prev/@next/@toggle  │
  │  └─ VolumeControl ← volume, isMuted ── @volumeChange  │
  └───────────────────────────────────────────────────────┘
                                     emit 向上通知 usePlayer
```

- **单一数据源**：所有播放状态集中在 `usePlayer` composable
- **单向数据流**：状态通过 props 向下，操作通过 emit 向上
- **组件无状态**：五个子组件均为纯展示组件，不持有业务状态

## 三、完成功能清单

### 3.1 基础播放控制
- 播放 / 暂停按钮，图标自动切换（▶ ↔ ⏸）
- 上一曲 / 下一曲按钮，支持循环
- 播放结束自动切换到下一曲

### 3.2 进度条
- 自定义 range input 样式（青蓝色滑块 + 发光阴影）
- 实时显示当前时间 / 总时长（`分:秒` 格式）
- **拖动时音乐正常播放，松手时才跳转到目标位置**

### 3.3 音量控制
- 0~100% 音量滑块
- 静音 / 取消静音切换
- 四阶音量图标自动变化（🔇 / 🔉 / 🔊 / 🔈）

### 3.4 本地音频导入
- 点击按钮触发系统文件对话框
- 支持 `mp3 / flac / wav / ogg / m4a / aac / wma / ape / wv`
- 多选批量导入
- 文件名自动提取为歌曲标题

### 3.5 播放列表
- 列表展示所有曲目（序号 + 标题 + 歌手）
- 当前播放曲目高亮（青蓝色）
- 点击任意曲目切换播放
- 空列表状态提示

### 3.6 播放列表持久化
- 关闭应用后重启，自动恢复上次导入的播放列表
- 通过 localStorage 存储文件路径，重启时重新读取文件

### 3.7 视觉设计
- 深色模式（bg-zinc-950）+ 半透明毛玻璃卡片
- 播放时封面 20 秒一圈旋转动画
- 按钮 hover 缩放 + 发光效果
- 青蓝色（teal-400）作为主强调色

## 四、遇到的问题与解决方案

### 问题 1：自定义 `media://` 协议无法播放音频

**现象**：导入本地音乐后，点击播放按钮图标切换为暂停状态，但无声音，进度条不动。

**原因**：最初尝试注册 `media://` 自定义协议来访问本地文件，但：
1. 未调用 `protocol.registerSchemesAsPrivileged()` 声明协议特权
2. Windows 文件路径中的驱动器字母（`C:`）在 URL 中与 hostname 解析冲突
3. Chromium 的 `<audio>` 元素需要 HTTP Range 请求支持（`206 Partial Content`），自定义协议需手动实现

**解决**：放弃自定义协议方案，改用 **IPC + Blob URL** 方案：
- 主进程用 `fs.readFile()` 读取音频文件
- 通过 IPC 返回 ArrayBuffer 到渲染进程
- 渲染进程用 `new Blob() + URL.createObjectURL()` 生成 `blob:` URL
- `blob:` URL 是 Chromium 原生支持的，天然支持 Range 请求，无需额外权限

```
主进程 fs.readFile() → ArrayBuffer → IPC → Blob → blob:xxx URL → Audio 元素
```

### 问题 2：拖动进度条时音频反复跳转产生噪音

**现象**：拖动进度条滑块时，音频跟随每个中间位置反复跳跃，发出刺耳的"滋滋"声。

**原因**：`<input type="range">` 的 `@input` 事件在拖动过程中以高频触发，每个值都调用了 `audio.currentTime = x`，导致音频解码器不断重新定位。

**解决**：将 seek 从 `@input` 移到 `@change`（松手时触发）：
- `@input`：仅更新本地 `dragTime` 变量，视觉上跟随但不改变播放位置
- `@change`（松手）：emit seek，执行 `audio.currentTime = x`
- 拖动期间音乐正常播放不受影响

### 问题 3：每次重启都需要重新导入音乐

**现象**：关闭应用重新打开后，播放列表为空，需要再次手动导入。

**原因**：Blob URL 是会话级别的（由 `URL.createObjectURL` 创建），页面刷新或应用重启后即失效。

**解决**：在 `track` 对象中保留 `filePath` 字段，导入时将路径数组存入 `localStorage`。启动时自动执行 `restorePlaylist()`：
1. 从 localStorage 读取路径列表
2. 通过 IPC 逐个重新读取文件
3. 重新创建 Blob URL
4. 恢复播放列表
5. 若 localStorage 数据损坏则自动清除，不影响正常使用

## 五、未在阶段一实现的内容（按计划）

| 功能 | 计划阶段 |
|---|---|
| B 站收藏夹解析与音源代理 | 阶段二 |
| 歌词解析与滚动动效（LRC Engine） | 阶段三 |
| 毛玻璃动态背景（Glassmorphism 动态取色） | 阶段三 |
| AI 音乐风格智能分类 | 阶段五（首选 LLM 文本方案） |
| 黄金高潮点打点与高能橱窗 | 阶段四 |
| SQLite 数据库（歌曲元数据 + 高潮标记） | 阶段二 |
| 自定义窗口标题栏 | 阶段三 |

## 六、关键代码片段

### IPC 架构（音频文件读取）

```js
// main/index.js — 主进程读取文件
ipcMain.handle('fs:readAudioFile', async (_event, filePath) => {
  const buffer = await readFile(filePath)
  return buffer.buffer.slice(...)
})

// preload/index.js — 安全暴露 API
contextBridge.exposeInMainWorld('electronAPI', {
  openAudioFiles: () => ipcRenderer.invoke('dialog:openAudioFiles'),
  readAudioFile: (path) => ipcRenderer.invoke('fs:readAudioFile', path)
})
```

### 进度条松手 seek

```vue
<!-- ProgressBar.vue -->
<input type="range" :value="displayTime"
       @input="onInput"    <!-- 仅更新视觉 -->
       @change="onChange"  <!-- 松手时才 seek -->
/>
```

```js
const displayTime = computed(() =>
  isDragging.value ? dragTime.value : props.currentTime  // 拖动时用本地值
)
```

### 播放列表持久化

```js
// usePlayer.js
const STORAGE_KEY = 'echostream_playlist_paths'

// 保存：每次导入后存入 localStorage
function persistPaths() {
  const paths = playlist.value.filter(t => t.filePath).map(t => t.filePath)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(paths))
}

// 恢复：onMounted 时自动执行
async function restorePlaylist() {
  const paths = JSON.parse(localStorage.getItem(STORAGE_KEY))
  await addTracksFromPaths(paths, false) // saveToStorage=false 避免循环
}
```

---

**下一阶段**：B 站收藏夹解析与音源获取（yt-dlp 备用方案），SQLite 数据库建表。
