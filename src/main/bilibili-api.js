import { createHash } from 'crypto'
import { session } from 'electron'

const MIXIN_KEY_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 52
]

let cachedKeys = null

async function fetchWbiKeys() {
  if (cachedKeys) return cachedKeys
  const resp = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    headers: { 'User-Agent': 'EchoStream/1.0' }
  })
  const json = await resp.json()
  const { img_key, sub_key } = json.data.wbi_img
  const imgKey = (img_key || '').split('/').pop().replace('.png', '')
  const subKey = (sub_key || '').split('/').pop().replace('.png', '')
  cachedKeys = { imgKey, subKey }
  return cachedKeys
}

function getMixinKey(rawKey) {
  let result = ''
  for (const i of MIXIN_KEY_TABLE) {
    if (i < rawKey.length) result += rawKey[i]
  }
  return result.slice(0, 32)
}

function md5(str) {
  return createHash('md5').update(str).digest('hex')
}

async function signParams(params) {
  const keys = await fetchWbiKeys()
  const mixinKey = getMixinKey(keys.imgKey + keys.subKey)
  // wts 必须先注入 params 参与排序，B站校验签名时同步验证 wts
  const fullParams = { ...params, wts: Math.floor(Date.now() / 1000) }
  const sorted = Object.keys(fullParams).sort().map(k => `${k}=${encodeURIComponent(fullParams[k].toString())}`).join('&')
  const w_rid = md5(sorted + mixinKey)
  return `${sorted}&w_rid=${w_rid}`
}

// ---- 动态 Cookie ----

async function getRuntimeBiliCookie() {
  try {
    const cookies = await session.defaultSession.cookies.get({ url: 'https://www.bilibili.com' })
    return cookies.map(c => `${c.name}=${c.value}`).join('; ')
  } catch {
    return ''
  }
}

// ---- 收藏夹 API ----

export async function fetchFavPlaylist(mediaId, page = 1) {
  const url = `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${mediaId}&pn=${page}&ps=40&platform=web`
  const cookie = await getRuntimeBiliCookie()
  const resp = await fetch(url, {
    headers: {
      'Referer': 'https://www.bilibili.com',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Cookie': cookie
    }
  })
  const json = await resp.json()
  if (json.code !== 0) {
    throw new Error(`B站 API error: code=${json.code}`)
  }
  return json.data
}

// ---- 音频流 URL ----

export async function getAudioUrls(bvid, cid) {
  const params = { bvid, cid, fnval: '16', fnver: '0', fourk: '1' }
  const signed = await signParams(params)
  const url = `https://api.bilibili.com/x/player/wbi/playurl?${signed}`
  const cookie = await getRuntimeBiliCookie()
  const resp = await fetch(url, {
    headers: {
      'Referer': 'https://www.bilibili.com',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      'Cookie': cookie
    }
  })
  const json = await resp.json()
  if (json.code !== 0) throw new Error(`playurl failed: code=${json.code}`)
  const dash = json.data?.dash
  if (!dash?.audio?.length) throw new Error('no dash audio')
  const sorted = [...dash.audio].sort((a, b) => b.bandwidth - a.bandwidth)
  return {
    audioUrl: sorted[0].base_url || sorted[0].baseUrl,
    backupUrls: sorted.slice(1).map(a => a.base_url || a.baseUrl)
  }
}

// ---- 标题清洗（去除噪声词，提取纯歌名） ----

function cleanTitle(title) {
  if (!title) return ''
  let clean = title
    .replace(/[《》【】「」『』"']/g, ' ')
    .replace(/[｜|]/g, ' ')
    .replace(/\bdj\b|\bDJ\b/gi, ' ')
    .replace(/\d+\.?\d*x/g, ' ')
    .replace(/降调|升调|加速|减速/gi, ' ')
    .replace(/原唱|翻唱|cover|remix|混音/gi, ' ')
    .replace(/\s+/g, ' ').trim()

  const words = clean.split(' ').filter(w => w.length > 0)
  if (words.length === 0) return ''
  // 取前 6 词而非 4 词，防止歌名被前缀噪声词挤出截断窗口
  return words.slice(0, 6).join(' ')
}

// ---- 网易云手动搜索（前端面板触发） ----

export async function searchNeteaseSongsManual(keyword) {
  try {
    if (!keyword?.trim()) return []
    const UA_MOBILE = 'NeteaseMusic/8.9.10 (Linux; U; Android 12; zh_CN)'
    const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(keyword.trim())}&type=1&limit=10`
    const resp = await fetch(url, {
      headers: { 'Accept': '*/*', 'Referer': 'https://music.163.com', 'User-Agent': UA_MOBILE }
    })
    const json = await resp.json()
    const songs = json.result?.songs || []
    return songs.map(s => ({
      id: s.id,
      name: s.name,
      artist: s.artists?.map(a => a.name).join('/') || '未知歌手',
      album: s.album?.name || ''
    }))
  } catch { return [] }
}

// ---- 网易云搜索兜底 ----

async function searchNeteaseLyrics(songTitle) {
  try {
    const clean = cleanTitle(songTitle)
    if (!clean) return null
    console.log(`[EchoStream] Netease semantic search: "${clean}"`)

    const UA_MOBILE = 'NeteaseMusic/8.9.10 (Linux; U; Android 12; zh_CN)'
    const searchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(clean)}&type=1&limit=5`

    const sResp = await fetch(searchUrl, {
      headers: {
        'Accept': '*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Referer': 'https://music.163.com',
        'User-Agent': UA_MOBILE
      }
    })
    const sJson = await sResp.json()
    const rawSongs = sJson.result?.songs || []
    if (rawSongs.length === 0) {
      console.log(`[EchoStream] Netease no match for "${clean}"`)
      return null
    }

    // 语义重排：过滤无歌词的纯音乐/演奏/翻弹版
    const noiseBlacklist = /演奏|原琴|钢琴|吉他|纯音乐|伴奏|Instrumental|铃声|剪辑|vlog/i
    let targetSong = rawSongs.find(song => !noiseBlacklist.test(song.name))
    if (!targetSong) {
      targetSong = rawSongs[0]
      console.log(`[EchoStream] Netease: all results noisy, fallback to #1`)
    }

    const songId = targetSong.id
    console.log(`[EchoStream] Netease pick: ${songId} "${targetSong.name}"`)

    // 获取歌词
    const lyricUrl = `https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`
    const lResp = await fetch(lyricUrl, {
      headers: { 'Referer': 'https://music.163.com', 'User-Agent': UA_MOBILE }
    })
    const lJson = await lResp.json()
    const lrcText = lJson.lrc?.lyric || ''
    if (!lrcText) {
      console.log(`[EchoStream] Netease: song ${songId} has no lyric text`)
      return null
    }

    return parseNeteaseLrc(lrcText)
  } catch (err) {
    console.error(`[EchoStream] Netease re-rank error:`, err.message)
    return null
  }
}

/**
 * 解析歌词文本（LRC 或 B站 JSON） → [{ startTime, endTime, text }]
 */
function parseNeteaseLrc(lrcText) {
  const lines = lrcText.split(/\r?\n/)
  const raw = []
  // 全局匹配：支持 [mm:ss.xx] 和 [mm:ss:xx] 和 [mm:ss]
  const timeRe = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g

  for (const line of lines) {
    const matches = [...line.matchAll(timeRe)]
    if (matches.length === 0) continue
    // 去掉所有时间标记，取纯文本
    const text = line.replace(timeRe, '').trim()
    if (!text) continue

    for (const m of matches) {
      const min = parseInt(m[1], 10)
      const sec = parseInt(m[2], 10)
      const msStr = (m[3] || '0')
      // normalize: 如果是 2 位 = 百分秒, 3 位 = 毫秒
      const ms = parseInt(msStr.length === 2 ? msStr + '0' : msStr.padEnd(3, '0'), 10)
      raw.push({ time: min * 60000 + sec * 1000 + Math.min(ms, 999), text })
    }
  }

  raw.sort((a, b) => a.time - b.time)
  if (raw.length === 0) return null

  console.log(`[EchoStream] LRC parsed: ${raw.length} lines, range ${raw[0].time}ms - ${raw[raw.length-1].time}ms, first: "${raw[0].text}"`)

  const result = []
  for (let i = 0; i < raw.length; i++) {
    const nextTime = i < raw.length - 1 ? raw[i + 1].time : raw[i].time + 5000
    result.push({ startTime: raw[i].time, endTime: nextTime, text: raw[i].text })
  }
  return result
}

// ---- 字幕获取：全自动级联 ----

export async function getBiliSubtitle(bvid, cid, videoTitle = '', source = 'auto') {
  try {
    // 最高优先级：纯音乐模式，直接返回占位标识，零网络请求
    if (source === 'instrumental') {
      console.log(`[EchoStream] ${bvid} instrumental mode — skip all APIs`)
      return [{ startTime: 0, endTime: 99999999, text: '🎵 纯音乐，请欣赏 🎵' }]
    }

    // 优先拦截：网易云精准绑定模式
    if (source && source.startsWith('netease_id:')) {
      const songId = source.split(':')[1]
      console.log(`[EchoStream] ${bvid} 精准绑定 netease id: ${songId}`)
      const result = await getLyricsByNeteaseId(songId)
      if (result) return result
      // 绑定 ID 失效时退回自动级联
      source = 'auto'
    }

    const cookie = await getRuntimeBiliCookie()

    const browserHeaders = {
      'Authority': 'api.bilibili.com',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'Origin': 'https://www.bilibili.com',
      'Referer': `https://www.bilibili.com/video/${bvid}/`,
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'same-site',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Cookie': cookie
    }

    // —— source='bilibili' 或 'auto' → B站路径 ——
    if (source === 'auto' || source === 'bilibili') {
      let subtitleUrl = null
      const v2Url = `https://api.bilibili.com/x/player/v2?bvid=${bvid}&cid=${cid}`
      const v2Resp = await fetch(v2Url, { headers: browserHeaders })
      const v2Json = await v2Resp.json()

      if (v2Json.code === 0) {
        const subs = v2Json.data?.subtitle?.subtitles || v2Json.data?.subtitle?.list || []
        console.log(`[EchoStream] ${bvid} B站字幕:`, subs.length)
        if (subs.length > 0) {
          const isChinese = (s) => {
            const lang = s.lan || s.lang || ''
            return lang.includes('zh') || lang.includes('ai-zh') || (s.lan_doc || '').includes('中文')
          }
          const target = subs.find(s => isChinese(s)) || subs[0]
          if (target?.subtitle_url) subtitleUrl = target.subtitle_url
        }
      }

      if (subtitleUrl) {
        if (subtitleUrl.startsWith('//')) subtitleUrl = `https:${subtitleUrl}`
        console.log(`[EchoStream] ${bvid} B站字幕 URL 命中`)
        const subResp = await fetch(subtitleUrl)
        const subJson = await subResp.json()
        const body = subJson.body || []
        if (body.length > 0) {
          return mergeAndFinalize(body)
        }
      }
      console.log(`[EchoStream] ${bvid} B站无字幕`)
    }

    // —— source='netease' 或 'auto' → 网易云路径 ——
    if (source === 'auto' || source === 'netease') {
      console.log(`[EchoStream] ${bvid} 尝试网易云 (source=${source})...`)
      const neteaseResult = await searchNeteaseLyrics(videoTitle)
      if (neteaseResult) {
        console.log(`[EchoStream] ${bvid} 网易云歌词命中: ${neteaseResult.length} 行`)
        return neteaseResult
      }
    }

    if (source !== 'auto') {
      console.log(`[EchoStream] ${bvid} 指定源 '${source}' 无歌词`)
    } else {
      console.log(`[EchoStream] ${bvid} 所有途径无歌词`)
    }
    return null
  } catch (err) {
    console.error(`[EchoStream] getBiliSubtitle error:`, err.message)
    return null
  }
}

// ---- 精准 ID 获取歌词 ----

async function getLyricsByNeteaseId(songId) {
  try {
    if (!songId) return null
    const UA_MOBILE = 'NeteaseMusic/8.9.10 (Linux; U; Android 12; zh_CN)'
    const url = `https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`
    const resp = await fetch(url, {
      headers: { 'Referer': 'https://music.163.com', 'User-Agent': UA_MOBILE }
    })
    const json = await resp.json()
    const lrcText = json.lrc?.lyric || json.tlyric?.lyric || ''
    if (!lrcText || lrcText.includes('纯音乐')) {
      console.log(`[EchoStream] netease id ${songId}: no lyric / instrumental`)
      return null
    }
    return parseNeteaseLrc(lrcText)
  } catch { return null }
}

/**
 * B站字幕 JSON body → 清洗 → 区间合并 → 最终数组
 */
function mergeAndFinalize(body) {
  const raw = body.map(item => ({
    startTime: Math.round(item.from * 1000),
    endTime: Math.round(item.to * 1000),
    text: (item.content || '').replace(/♪\s*/g, '').trim()
  })).filter(item => item.text.length > 0)

  if (raw.length === 0) return null

  const merged = []
  let current = null
  for (const item of raw) {
    if (!current) { current = { ...item }; continue }
    const gap = item.startTime - current.endTime
    if (gap < 1500 && item.text.length < 8) {
      current.endTime = item.endTime
      current.text += ` ${item.text}`
    } else {
      merged.push(current)
      current = { ...item }
    }
  }
  if (current) merged.push(current)

  // 间奏占位
  const finalized = []
  for (let i = 0; i < merged.length; i++) {
    finalized.push(merged[i])
    const next = merged[i + 1]
    if (next && (next.startTime - merged[i].endTime > 2500)) {
      finalized.push({
        startTime: merged[i].endTime + 1,
        endTime: next.startTime - 1,
        text: '♬ 间奏 ♬'
      })
    }
  }
  return finalized
}

export function clearWbiCache() {
  cachedKeys = null
}
