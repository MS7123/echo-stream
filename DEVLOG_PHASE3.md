# EchoStream 阶段三开发日志

**日期**：2026-05-22 ~ 2026-05-23
**版本**：v2（2026-05-23 增补）
**目标**：歌词解析、极致视觉动效、五源歌词系统、播放模式、歌单拖拽
**起点**：阶段二 B站在线流播放 + SQLite 持久化（已闭环）

---

## 一、新增功能总览

| 模块 | 功能 |
|---|---|
| 歌词系统 | 五歌词源全自动级联（自动/B站/网易云/纯音乐/本地）+ 手动精准绑定搜索 + 时间偏移调节 |
| 视觉动效 | 全屏毛玻璃动态粒子背景 + 歌词居中滚动 focus 动效 + 无边框标题栏 |
| 封面处理 | Canvas 主色提取 + HSL 亮度降低 30% + 防盗链 Base64 代理 |
| B站登录 | Electron Session 扫码登录 + Cookie 共享 + 登录态持久 |
| 自定义歌单 | 用户自建歌单 + 右键添加歌曲 + 紫色标签栏 |

---

## 二、新增文件

| 文件 | 职责 |
|---|---|
| `src/renderer/src/components/LyricConsole.vue` | 歌词面板：区间匹配 + scrollIntoView 居中 + 焦点动效 + 波形占位 + 偏移调节 + 源选择 + 精准搜索弹窗 |
| `src/renderer/src/components/DynamicBackground.vue` | 毛玻璃粒子背景：3 Blob 粒子 + 80px 模糊 + HSL 亮度降低 30% |
| `src/renderer/src/components/TitleBar.vue` | 无边框标题栏：drag 拖拽 + 双击最大化 + 三色控制按钮 |

---

## 三、架构变更

### 3.1 主进程（`src/main/`）

**bilibili-api.js** — 核心级联大闸：
- `getBiliSubtitle(bvid, cid, videoTitle, source)` — 五源级联：`instrumental` 最高优先级短路 → `netease_id:xxx` 精准绑定 → B站字幕 → 网易云语义搜索
- `searchNeteaseSongsManual(keyword)` — 手动搜索返回歌曲列表（供前端 🔍 面板）
- `getLyricsByNeteaseId(songId)` — 精准 ID 拉取歌词
- `cleanTitle()` — 标题清洗（6 词保留 + 噪声符号过滤）
- `searchNeteaseLyrics()` — 手机 App UA 端点 + 语义重排（`noiseBlacklist` 过滤演奏/伴奏/纯音乐）

**main/index.js**：
- `frame: false` 无边框窗口
- B站登录 IPC（扫码 + Cookie 轮询检测 + 登出）
- 网易云手动搜索 IPC
- 窗口控制 IPC

**database.js**：
- 新增 `custom_playlists` + `custom_playlist_songs` 表（`ON DELETE CASCADE`）

### 3.2 渲染进程状态层（`usePlayer.js`）

- LRU 歌词缓存（上限 100）
- 歌级源偏好 `songSourceMap` + 全局默认 `globalLyricSource`，`Object.fromEntries` 序列化
- 三级优先级：内存缓存 → 跨启动本地 LRC → 线上级联
- 时间偏移：`currentSongOffset` 毫秒级 + 每首歌独立记忆 + localStorage 持久化
- 封面颜色：Canvas 采样 → HSL 降亮 30%
- 网络兜底：Audio error/stalled → 重试 → `hasError` 自动跳过

---

## 四、遇到的问题与修复

| # | 问题 | 根因 | 修复 |
|---|---|---|---|
| 1 | B站字幕 `subtitles: []` 永远为空 | 音乐类视频无 AI 语音字幕 | 增网易云歌词搜索兜底 |
| 2 | 网易云昨天能用今天全灭 | 老 GET 接口被风控拦截 | 换手机 App 端点 + `NeteaseMusic` UA |
| 3 | `cleanTitle().slice(0,4)` 导致 0 匹配 | 前缀噪声词挤占前 4 个词的窗口 | 扩到 6 词 + `noiseBlacklist` 语义重排 |
| 4 | 重启后 `songSourceMap` 丢失 | `new Map(JSON.parse(obj))` 不接受纯对象 | 改为 `new Map(Object.entries(obj))` |
| 5 | 重启后本地 LRC 显示但按钮高亮错误 | 漏设 `lyricSource.value = 'local'` | 在 `loadLyrics` 恢复 LRC 后强制同步 UI |
| 6 | 手动精准绑定对"已有歌词"的歌无效 | `lyricsCache.delete()` 删了但 `currentLyrics.value` 残留 | 强制 `currentLyrics.value = []` + 清除冲突 LRC |
| 7 | 歌词源全局/单曲混淆 | `setLyricSource` 同时改全局和单曲 | 拆为 `changeLyricSource(source, isGlobalSetting)` |
| 8 | 纯黑窗口 | `JSON.parse` 损坏数据抛异常导致 Vue 挂载失败 | 所有 `localStorage` 加 `try-catch` + `main.js` 错误捕获 |
| 9 | 网易云搜索结果被纯音乐/演奏版占据 | 搜索结果第一位是翻弹/伴奏 | `noiseBlacklist` 第二遍筛选 + `limit=5` 留重排空间 |
| 10 | 双语歌词挤一行 | 合并分隔符用空格 | 改为 `\n` + CSS `white-space: pre-line` |
| 11 | `unescape` 弃用警告 | Chrome 已移除该全局函数 | 换 `decodeURIComponent` |

---

## 五、IPC 通道总览（19 个）

| 通道 | 功能 |
|---|---|
| `dialog:openAudioFiles` / `fs:readAudioFile` | 本地音频导入 |
| `lrc:readFile` | 外挂 LRC 选择 |
| `bilibili:syncPlaylist` | 收藏夹同步 |
| `bilibili:getSubtitle` | 五源字幕获取 |
| `netease:searchManual` | 网易云手动搜索 |
| `bilibili:checkLogin` / `bilibili:login` / `bilibili:logout` | B站扫码登录 |
| `cover:toBase64` | 封面转 Base64 |
| `db:getPlaylists` / `db:getSongs` / `db:deletePlaylist` / `db:deleteSong` | 收藏夹 CRUD |
| `custom:createPlaylist` / `custom:getPlaylists` / `custom:deletePlaylist` / `custom:addSong` / `custom:removeSong` / `custom:getSongs` | 自定义歌单 |
| `proxy:getPort` | HTTP 代理端口 |
| `window:minimize` / `window:maximize` / `window:close` | 窗口控制 |

---

## 六、最终项目结构

```
echo-stream/src/
├── main/
│   ├── index.js              # 主进程：DB→代理→IPC→窗口
│   ├── database.js           # better-sqlite3（含自定义歌单表）
│   ├── bilibili-api.js       # B站 API + wbi + 五源字幕 + 网易云
│   └── proxy-server.js       # HTTP 代理（音频流 + 封面图备用）
├── preload/
│   └── index.js              # contextBridge 19 个 IPC
└── renderer/src/
    ├── main.js               # Vue 挂载（含 app.config.errorHandler）
    ├── App.vue               # 根组件：全屏布局 + 右键菜单 + 登录 + 歌单
    ├── style.css             # Tailwind + 自定义样式
    ├── composables/
    │   └── usePlayer.js      # 播控 + 歌词五源 + LRU + 偏移 + 封面取色 + 网络兜底
    └── components/
        ├── AlbumCover.vue        # 圆形旋转封面
        ├── TrackInfo.vue         # 歌名歌手
        ├── ProgressBar.vue       # 进度条（松手 seek）
        ├── PlayerControls.vue    # 播控按钮
        ├── VolumeControl.vue     # 音量静音
        ├── BiliSyncPanel.vue     # B站同步面板
        ├── LyricConsole.vue      # 歌词面板（全功能）
        ├── DynamicBackground.vue # 毛玻璃粒子背景
        └── TitleBar.vue          # 无边框标题栏
```

---

## 七、v2 增补功能（2026-05-23）

| 功能 | 说明 |
|---|---|
| 播放模式切换 | `🔁 顺序` / `🔀 随机` 按钮，随机模式下 `nextTrack()` 在当前歌单内抛掷随机数（排除当前索引），持久化到 localStorage |
| 歌单拖拽重排 | 原生 HTML5 `draggable` 实现 B站/自定义歌单标签拖动交换位置，`updatePlaylistsOrder()` 保序写入 localStorage |
| 鼠标滚轮横向滑动 | `@wheel` 事件拦截 `deltaY` → `.scrollLeft` 横向偏移 |
| 收藏夹全量翻页同步 | `while(hasMore)` 循环逐页抓取直到 `has_more=false`，容灾中断保留已抓数据 |
| 歌曲顺序保序 | `ORDER BY rowid DESC` + 写入前 `allSongs.reverse()` → 最新收藏置顶 |
| 音量跨启动持久化 | 初始化从 `localStorage` 读取 + `play` 事件二次锁定 + `setVolume` 立即写入 |
| 快捷启动脚本 | `启动EchoStream.bat` 一键双击启动 |

### v2 新增修复的 Bug

| # | 问题 | 根因 | 修复 |
|---|---|---|---|
| 12 | 音量冷启动重置 | `play` 事件触发时 Chromium 内核重置底层音量通道为 1.0 | `play` 监听器内二次锁定 `audio.value.volume` |
| 13 | 歌单栏无法横向滑动 | 父级 div 缺少宽度硬边界，Flex 判定"空间足够"不产生滚动 | 加 `max-w-[308px]` + 卡片 `w-[356px]` + 三层 `min-w-0` |
| 14 | 收藏夹 144 首变 37 首 | 只调 `fetchFavPlaylist(mediaId)` 第一页，无翻页循环 | `while(hasMore)` 分页循环 |
| 15 | 歌曲顺序乱序 | SQLite 按 BVID 哈希返回，主键无序 | `ORDER BY rowid DESC` + `reverse()` |
| 16 | 无法点击切换歌单 | `<button>` 上 `pointer-events-none` 免疫点击 | 扁平化 DOM，拖动/点击/右键统一在 `<button>` 上 |
| 17 | 音频播放 -404 | WBI 签名的 `wts` 在 MD5 之外暴力拼接，校验失败 | `wts` 注入 `params` 参与 `sort()` 后再签名 |

### v2 快捷键

```
双击 启动EchoStream.bat → 一键编译启动
```
