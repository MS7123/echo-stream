import { createHash } from 'crypto'

const MIXIN_KEY_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 52
]

let cachedKeys = null

/**
 * 从 B 站 nav 接口获取最新的 img_key 和 sub_key
 */
async function fetchWbiKeys() {
  if (cachedKeys) return cachedKeys
  const resp = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    headers: { 'User-Agent': 'EchoStream/1.0' }
  })
  const json = await resp.json()
  const { img_key, sub_key } = json.data.wbi_img
  // B 站返回的 key URL 格式：https://i0.hdslb.com/bfs/wbi/xxx.png，取路径中文件名部分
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

/**
 * 为请求参数附加 wbi 签名
 */
async function signParams(params) {
  const keys = await fetchWbiKeys()
  const mixinKey = getMixinKey(keys.imgKey + keys.subKey)
  const sorted = Object.keys(params).sort().map(k => `${k}=${encodeURIComponent(params[k])}`).join('&')
  const wts = Math.floor(Date.now() / 1000)
  const w_rid = md5(sorted + mixinKey)
  return `${sorted}&wts=${wts}&w_rid=${w_rid}`
}

// ---- 收藏夹 API ----

/**
 * 解析收藏夹，返回 { info, medias }
 */
export async function fetchFavPlaylist(mediaId, page = 1) {
  const url = `https://api.bilibili.com/x/v3/fav/resource/list?media_id=${mediaId}&pn=${page}&ps=40&platform=web`
  const resp = await fetch(url, {
    headers: { 'Referer': 'https://www.bilibili.com', 'User-Agent': 'EchoStream/1.0' }
  })
  const json = await resp.json()
  if (json.code !== 0) {
    throw new Error(`B站 API 返回错误: code=${json.code} message=${json.message}`)
  }
  return json.data
}

// ---- 音频流 URL ----

/**
 * 根据 bvid + cid 获取 Dash 音频流 URL
 * 返回 { audioUrl, backupUrls[] }
 */
export async function getAudioUrls(bvid, cid) {
  const params = { bvid, cid, fnval: '16', fnver: '0', fourk: '1' }
  const signed = await signParams(params)
  const url = `https://api.bilibili.com/x/player/wbi/playurl?${signed}`

  const resp = await fetch(url, {
    headers: { 'Referer': 'https://www.bilibili.com', 'User-Agent': 'EchoStream/1.0' }
  })
  const json = await resp.json()
  if (json.code !== 0) {
    throw new Error(`播放地址获取失败: code=${json.code}`)
  }

  const dash = json.data?.dash
  if (!dash || !dash.audio || dash.audio.length === 0) {
    throw new Error('未找到 Dash 音频流')
  }

  // 选最高音质
  const sorted = [...dash.audio].sort((a, b) => b.bandwidth - a.bandwidth)
  return {
    audioUrl: sorted[0].base_url || sorted[0].baseUrl,
    backupUrls: sorted.slice(1).map(a => a.base_url || a.baseUrl)
  }
}

/**
 * 清除缓存的 wbi key（网络异常时调用，下次重新获取）
 */
export function clearWbiCache() {
  cachedKeys = null
}
