import http from 'http'
import { URL } from 'url'
import { getAudioUrls } from './bilibili-api.js'

let server = null

export function startProxyServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer(async (req, res) => {
      const parsed = new URL(req.url, `http://${req.headers.host}`)

      // 音频流代理
      if (parsed.pathname === '/stream') {
        await handleStream(req, res, parsed)
      }
      // 封面图代理（备用方案 B）
      else if (parsed.pathname === '/cover') {
        await handleCover(req, res, parsed)
      }
      // 健康检查
      else if (parsed.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        res.end('ok')
      }
      else {
        res.writeHead(404)
        res.end()
      }
    })

    // 监听 localhost 随机端口
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port
      console.log(`[EchoStream] HTTP 代理已启动: http://127.0.0.1:${port}`)
      resolve(port)
    })

    server.on('error', reject)
  })
}

/**
 * 音频流代理：获取 B 站音频真实 URL，流式中转
 */
async function handleStream(req, res, parsed) {
  const bvid = parsed.searchParams.get('bvid')
  const cid = parsed.searchParams.get('cid')

  if (!bvid || !cid) {
    res.writeHead(400)
    res.end('missing bvid or cid')
    return
  }

  try {
    // 1. 获取 B 站音频流 URL
    const { audioUrl, backupUrls } = await getAudioUrls(bvid, cid)

    // 2. 尝试主 URL，失败则用备份 URL
    let upstreamRes = null
    const allUrls = [audioUrl, ...backupUrls]

    for (const url of allUrls) {
      try {
        upstreamRes = await fetch(url, {
          headers: {
            'Referer': 'https://www.bilibili.com',
            'User-Agent': 'EchoStream/1.0',
            'Range': req.headers['range'] || ''
          }
        })
        if (upstreamRes.ok || upstreamRes.status === 206) break
        upstreamRes = null
      } catch {
        continue
      }
    }

    if (!upstreamRes || !upstreamRes.body) {
      res.writeHead(502)
      res.end('all audio urls failed')
      return
    }

    // 3. 透传响应头
    const headers = {
      'Content-Type': upstreamRes.headers.get('content-type') || 'audio/mp4',
      'Accept-Ranges': 'bytes'
    }
    if (upstreamRes.headers.has('content-length')) {
      headers['Content-Length'] = upstreamRes.headers.get('content-length')
    }
    if (upstreamRes.headers.has('content-range')) {
      headers['Content-Range'] = upstreamRes.headers.get('content-range')
    }
    res.writeHead(upstreamRes.status === 206 ? 206 : 200, headers)

    // 4. 流式管道传输
    const reader = upstreamRes.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        res.write(value)
      }
    } catch (streamErr) {
      console.error('[EchoStream] 流传输中断:', streamErr.message)
    } finally {
      reader.releaseLock()
      res.end()
    }
  } catch (err) {
    console.error('[EchoStream] 流代理失败:', err.message)
    if (!res.headersSent) {
      res.writeHead(502)
      res.end('proxy error')
    }
  }
}

/**
 * 封面图代理：为 B 站防盗链图片带 Referer
 */
async function handleCover(req, res, parsed) {
  const url = parsed.searchParams.get('url')
  if (!url) {
    res.writeHead(400)
    res.end('missing url')
    return
  }

  try {
    const imgResp = await fetch(url, {
      headers: { 'Referer': 'https://www.bilibili.com', 'User-Agent': 'EchoStream/1.0' }
    })
    if (!imgResp.ok || !imgResp.body) {
      res.writeHead(502)
      res.end('image fetch failed')
      return
    }

    res.writeHead(200, {
      'Content-Type': imgResp.headers.get('content-type') || 'image/jpeg',
      'Cache-Control': 'public, max-age=86400'
    })

    const reader = imgResp.body.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        res.write(value)
      }
    } finally {
      reader.releaseLock()
      res.end()
    }
  } catch (err) {
    console.error('[EchoStream] 封面代理失败:', err.message)
    if (!res.headersSent) {
      res.writeHead(502)
      res.end('proxy error')
    }
  }
}

export function getProxyPort() {
  return server?.address()?.port || null
}

export function stopProxyServer() {
  if (server) {
    server.close()
    server = null
  }
}
