# EchoStream 阶段二开发日志

**日期**：2026-05-22  
**目标**：B 站收藏夹同步、纯线上播放代理、SQLite 元数据持久化  
**起点**：阶段一 Electron + Vue 3 本地播控骨架（已闭环）

---

## 一、设计红线

| 红线 | 要求 | 实现方式 |
|---|---|---|
| 红线 1 | 纯线上播放，不下载音频到本地 | 主进程 HTTP 代理 + `stream.pipe` 流式中转 |
| 红线 2 | localStorage → SQLite，只存元数据 | better-sqlite3 落盘，播放时动态生成代理 URL |
| 红线 3 | 网络异常自动兜底 | Audio error/stalled 监听 + 重试 + hasError 标记自动跳过 |

## 二、新增技术栈

| 项 | 选型 | 说明 |
|---|---|---|
| 数据库 | **better-sqlite3** 12.10 | 原生 C 实现，主进程直写磁盘 `userData/echostream.db` |
| 原生编译 | **@electron/rebuild** | 针对 Electron 34 的 Node.js 版本重新编译 better-sqlite3 |
| HTTP 代理 | Node.js 内置 `http` 模块 | 零额外依赖 |
| B 站签名 | 自实现 **wbi 签名算法** | mixin key table + MD5 + nav 接口获取 img_key/sub_key |
| HTTP 请求 | Node.js 内置 `fetch` (v18+) | 支持 ReadableStream 管道传输 |

## 三、新增文件结构

```
echo-stream/src/main/
├── database.js          # ★ SQLite 层：建表 + 歌单/歌曲 CRUD
├── bilibili-api.js      # ★ B 站 API：wbi 签名 + 收藏夹解析 + 音频 URL
├── proxy-server.js      # ★ HTTP 代理：/stream 音频流 + /cover 封面图(备用)
└── index.js             # ★ 重构：DB→代理→窗口 启动链 + IPC 注册

echo-stream/src/renderer/src/
├── composables/usePlayer.js     # ★ 重构：SQLite 持久化 + 动态代理 URL + 歌单分组 + 网络兜底
└── components/BiliSyncPanel.vue  # ★ 新增：同步面板（链接解析 + 同步按钮）
```

## 四、核心架构

### 4.1 本地 HTTP 代理（proxy-server.js）

```
渲染进程 Audio 元素
  ↓ src="http://127.0.0.1:{port}/stream?bvid=BVxxx&cid=123"
主进程 HTTP 代理
  ↓ 1. 解析 bvid, cid
  ↓ 2. 调用 bilibili-api.getAudioUrls() 获取 Dash 音频流 URL
  ↓ 3. fetch(B站音频URL, { Referer: "https://www.bilibili.com" })
  ↓ 4. upstreamRes.body.getReader() → 循环 res.write(chunk)
渲染进程 ← 音频流实时传输（支持 Range 进度条拖动）
```

- 监听 `127.0.0.1` 随机端口，端口号通过 IPC `proxy:getPort` 传给渲染进程
- 备用 `/cover?url=...` 路由：封面图防盗链兜底
- 备用 `/health` 路由：健康检查

### 4.2 SQLite 数据库（database.js）

数据库文件：`%APPDATA%/EchoStream/echostream.db`

```sql
CREATE TABLE playlists (
  id         TEXT PRIMARY KEY,   -- B站 media_id
  title      TEXT NOT NULL,
  cover_url  TEXT,
  media_count INTEGER DEFAULT 0
);

CREATE TABLE songs (
  id          TEXT PRIMARY KEY,  -- B站 bvid
  playlist_id TEXT NOT NULL,
  title       TEXT NOT NULL,
  artist      TEXT,              -- UP主名称
  cover_url   TEXT,
  duration    INTEGER DEFAULT 0,
  cid         INTEGER NOT NULL,  -- first_cid，获取音频流必需
  FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
);
```

操作函数：`initDatabase`、`upsertPlaylist`、`importSongs`、`getAllPlaylists`、`getSongsByPlaylist`、`getAllSongs`、`deletePlaylist`、`deleteSong`

### 4.3 B 站 API（bilibili-api.js）

**wbi 签名流程**：
1. `GET /x/web-interface/nav` → 提取 `img_key`、`sub_key`
2. 拼接后按 mixin key table（64 位）取 32 字符子串 → `mixin_key`
3. `w_rid = md5(sorted_params + mixin_key)`，`wts = 当前时间戳`
4. 附加到 `/x/player/wbi/playurl` 请求

**收藏夹解析**（`fetchFavPlaylist`）：
- `GET /x/v3/fav/resource/list?media_id={id}&pn=1&ps=40`
- 过滤 `attr=1`（已失效视频）

**音频 URL 获取**（`getAudioUrls`）：
- 调用 wbi 签名后的 playurl 接口
- 从 `dash.audio[]` 选最高码率，返回 `audioUrl` + `backupUrls[]`

### 4.4 渲染进程数据架构（usePlayer.js）

```
biliPlaylists     = [{ id, title, cover_url, ... }]       ← 所有 B 站收藏夹
allBiliSongs      = [{ id, playlistId, title, cid, ... }] ← 所有 B 站歌曲
localTracks       = [{ id, title, audioUrl, ... }]        ← 本地文件

currentPlaylistId = '__all__' | '__local__' | 'media_id'
  ├── '__all__'   → activeTrackList = [...allBiliSongs, ...localTracks]
  ├── '__local__' → activeTrackList = localTracks
  └── media_id    → activeTrackList = allBiliSongs.filter(s => s.playlistId === id)
```

**播放流程**：
1. 用户点击播放 → `loadTrack(index)`
2. 从 `activeTrackList` 取歌曲 → 检查 `streamUrl` 或 `audioUrl`
3. B 站歌曲：`streamUrl = http://127.0.0.1:{port}/stream?bvid=...&cid=...`（动态构造，不持久化）
4. Audio 元素加载 → 代理服务器实时解析 → 流式返回

### 4.5 网络异常兜底状态机

```
Audio error → 错误码判断:
  ├── MEDIA_ERR_NETWORK (2)    → 重试 1 次（2s 后 reload + play）
  ├── MEDIA_ERR_DECODE (3)     → skipAndNext()
  └── MEDIA_ERR_SRC_NOT_SUPPORTED (4) → skipAndNext()

Audio stalled → 缓冲停滞 → 10s 超时 → skipAndNext()

skipAndNext():
  → 标记当前歌曲 hasError = true
  → nextTrack() 自动跳过 hasError=true 的歌曲
  → 全部出错 → 停止播放 + 提示用户
```

## 五、开发过程中遇到的问题与修复

### 问题 1：方案评审隐患——sql.js 内存数据库

**隐患**：初始方案选型 sql.js（WASM 全内存），重启后数据丢失。

**修复**：改用 better-sqlite3（原生 C 实现），直接落盘到 `userData/echostream.db`，`npm install better-sqlite3` + `npx @electron/rebuild` 原生编译。

### 问题 2：方案评审隐患——B 站封面图防盗链

**隐患**：AlbumCover 直连 hdslb.com CDN → 403 Forbidden。

**修复**：
- 方案 A（已生效）：`<img referrerpolicy="no-referrer">`——CDN 无 Referer 时放行
- 方案 B（备用）：HTTP 代理 `/cover?url=...` 路由携带 Referer 转发

### 问题 3：收藏夹完整链接解析失败

**现象**：输入 `space.bilibili.com/xxx/favlist?fid=3933759730` 或 `bilibili.com/medialist/detail/ml3933759730` 无法解析。

**原因**：原正则只匹配 `media_id=(\d+)` 和纯数字，不覆盖 `fid=` 参数和 `/ml` 路径格式。

**修复**：`BiliSyncPanel.vue` 中 `extractMediaId()` 扩展为多模式匹配：
- 纯数字
- `media_id=xxx` / `media_id:xxx`（API 参数）
- `?fid=xxx` / `&fid=xxx`（空间收藏夹、短链）
- `/mlXXXXXXX`（medialist 路径）
- 7 位以上纯数字段（兜底）

### 问题 4：删除歌单外键约束报错

**现象**：点击删除歌单 → `SQLITE_CONSTRAINT_FOREIGNKEY`。

**原因**：旧数据库表由 `CREATE TABLE IF NOT EXISTS` 创建，没有 `ON DELETE CASCADE`。`deletePlaylist` 直接从 playlists 表删除，songs 表的外键约束阻止。

**修复**：
- `deletePlaylist` 改为事务操作：先 `DELETE FROM songs WHERE playlist_id=?`，再 `DELETE FROM playlists WHERE id=?`
- 无论旧表/新表都安全

### 问题 5：歌单扁平化展示

**现象**：多个收藏夹的歌曲全部混在一起，无分类。

**修复**：重构 usePlayer 数据架构为三层模型（biliPlaylists → allBiliSongs → activeTrackList），App.vue 新增歌单标签栏（水平滚动胶囊按钮），支持按收藏夹过滤歌曲并独立循环播放。

## 六、IPC 通道总览

| 通道 | 功能 |
|---|---|
| `dialog:openAudioFiles` | 系统文件对话框（阶段一保留） |
| `fs:readAudioFile` | 读取音频文件到 ArrayBuffer（阶段一保留） |
| `bilibili:syncPlaylist` | 传入 media_id，抓取并写入 DB |
| `db:getPlaylists` | 读取所有歌单 |
| `db:getSongs` | 读取歌曲（可选 playlistId 过滤） |
| `db:deletePlaylist` | 删除歌单（级联删除歌曲） |
| `db:deleteSong` | 删除单首歌曲 |
| `proxy:getPort` | 获取 HTTP 代理端口号 |

## 七、最终项目结构

```
echo-stream/src/
├── main/
│   ├── index.js              # 主进程入口：DB→代理→IPC→窗口
│   ├── database.js           # better-sqlite3 数据库层
│   ├── bilibili-api.js       # B 站 API + wbi 签名
│   └── proxy-server.js       # HTTP 代理（音频流 + 封面图备用）
├── preload/
│   └── index.js              # contextBridge 暴露 10 个 IPC API
└── renderer/src/
    ├── main.js               # Vue 挂载入口
    ├── App.vue               # 根组件（歌单标签栏 + 播放器卡片）
    ├── style.css             # Tailwind + 自定义样式
    ├── composables/
    │   └── usePlayer.js      # 播放器核心（状态管理 + 数据库恢复 + 网络兜底）
    └── components/
        ├── AlbumCover.vue        # 封面（真实图 + 占位渐变 + 防盗链处理）
        ├── TrackInfo.vue         # 歌名 + 歌手
        ├── ProgressBar.vue       # 进度条（松手 seek）
        ├── PlayerControls.vue    # 播控按钮
        ├── VolumeControl.vue     # 音量 + 静音
        └── BiliSyncPanel.vue     # B 站收藏夹同步面板
```

## 八、已实现功能清单

- B 站收藏夹同步（输入 media_id 或完整链接）
- 本地 HTTP 代理流式播放（不下载音频文件）
- SQLite 元数据持久化（歌单 + 歌曲，重启自动恢复）
- 歌单按收藏夹分组展示（标签栏切换）
- 歌单/单曲删除（带确认弹窗）
- wbi 签名鉴权（实时获取最新音频流 URL）
- 封面图显示（referrerpolicy 防盗链 + 代理兜底）
- 网络异常兜底（重试 + 自动跳过 + hasError 标记）
- 本地文件导入功能保留（阶段一兼容）
- 已失效视频自动过滤（attr=1）

---

**下一阶段**：歌词滚动动效 + 毛玻璃动态背景（阶段三）
