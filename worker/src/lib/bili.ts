import { renderSVG } from 'uqr'
import { ApiHttpError, safeJsonParse } from './http.ts'

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const QR_START_URL = 'https://passport.bilibili.com/x/passport-login/web/qrcode/generate'
const QR_POLL_URL = 'https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key='
const NAV_URL = 'https://api.bilibili.com/x/web-interface/nav'

/** 二维码 180 秒过期，D1 临时会话多保留到 5 分钟后再清理 */
const QR_TTL_MS = 5 * 60 * 1000

type CookieJar = Record<string, string>

export interface BiliQrStart {
  key: string
  svg: string
  expiresIn: number
}

export interface BiliProfile {
  mid: string
  name: string
  avatar: string
}

export interface BiliPollOutcome {
  status: 'pending' | 'scanned' | 'ok' | 'expired' | 'failed'
  profile: BiliProfile | null
  message: string
}

function biliHeaders(cookies: CookieJar): Headers {
  const headers = new Headers({
    'User-Agent': USER_AGENT,
    Referer: 'https://www.bilibili.com/',
    Origin: 'https://www.bilibili.com',
    Accept: 'application/json, text/plain, */*',
  })
  const pairs = Object.entries(cookies).map(([k, v]) => `${k}=${v}`)
  if (pairs.length > 0) {
    headers.set('Cookie', pairs.join('; '))
  }
  return headers
}

function collectSetCookies(response: Response, jar: CookieJar): void {
  const headersWithGetSetCookie = response.headers as Headers & {
    getSetCookie?: () => string[]
  }
  const rawList = headersWithGetSetCookie.getSetCookie
    ? headersWithGetSetCookie.getSetCookie()
    : response.headers.get('set-cookie')
      ? [response.headers.get('set-cookie')!]
      : []

  for (const header of rawList) {
    const firstPart = header.split(';', 1)[0]?.trim()
    if (!firstPart) continue
    const eqIndex = firstPart.indexOf('=')
    if (eqIndex <= 0) continue
    const name = firstPart.slice(0, eqIndex).trim()
    const value = firstPart.slice(eqIndex + 1).trim()
    if (name) {
      jar[name] = value
    }
  }
}

async function fetchJsonWithCookies(
  url: string,
  jar: CookieJar,
): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: biliHeaders(jar),
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    })
  } catch {
    throw new ApiHttpError(502, '访问 B 站接口失败')
  }
  collectSetCookies(response, jar)
  const text = await response.text()
  return safeJsonParse<Record<string, unknown>>(text, {})
}

/** 手动跟随 crossDomain 重定向，逐跳收集 B 站写入的 SESSDATA / DedeUserID Cookie */
async function followCrossDomain(startUrl: string, jar: CookieJar): Promise<void> {
  if (!startUrl || (!startUrl.startsWith('http://') && !startUrl.startsWith('https://'))) {
    return
  }

  let currentUrl = startUrl
  for (let hop = 0; hop < 5; hop++) {
    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        headers: biliHeaders(jar),
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      })
      collectSetCookies(response, jar)
      // 消耗响应体，避免 Workers 报连接未释放
      await response.arrayBuffer().catch(() => undefined)

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        if (!location) break
        const resolved = new URL(location, currentUrl).toString()
        if (!resolved.startsWith('http://') && !resolved.startsWith('https://')) break
        currentUrl = resolved
        continue
      }
      break
    } catch (err) {
      console.error(
        JSON.stringify({
          message: 'bili crossDomain follow failed',
          error: err instanceof Error ? err.message : String(err),
        }),
      )
      break
    }
  }
}

async function fetchNavProfile(jar: CookieJar): Promise<BiliProfile | null> {
  const node = await fetchJsonWithCookies(NAV_URL, jar)
  const code = typeof node.code === 'number' ? node.code : -1
  const data = (node.data && typeof node.data === 'object' ? node.data : {}) as Record<
    string,
    unknown
  >
  if (code !== 0 || data.isLogin !== true) {
    return null
  }
  const mid = data.mid === undefined || data.mid === null ? '' : String(data.mid)
  const name = typeof data.uname === 'string' ? data.uname : ''
  const avatar = typeof data.face === 'string' ? data.face : ''
  return { mid, name, avatar }
}

function renderQrSvg(url: string): string {
  const raw = renderSVG(url, {
    ecc: 'L',
    border: 2,
    whiteColor: '#ffffff',
    blackColor: '#000000',
  })
  return raw.replace(
    '<svg ',
    '<svg shape-rendering="crispEdges" role="img" aria-label="登录二维码" ',
  )
}

/** 申请 B 站二维码并把初始 Cookie 写入 D1，确保跨 Worker 实例轮询一致 */
export async function startBiliQr(db: D1Database): Promise<BiliQrStart> {
  const jar: CookieJar = {}
  const node = await fetchJsonWithCookies(QR_START_URL, jar)
  const code = typeof node.code === 'number' ? node.code : -1
  if (code !== 0) {
    const msg = typeof node.message === 'string' ? node.message : '未知错误'
    throw new ApiHttpError(502, `B 站二维码生成失败：${msg}`)
  }

  const data = (node.data && typeof node.data === 'object' ? node.data : {}) as Record<
    string,
    unknown
  >
  const key = typeof data.qrcode_key === 'string' ? data.qrcode_key : ''
  const url = typeof data.url === 'string' ? data.url : ''
  if (!key || !url) {
    throw new ApiHttpError(502, 'B 站二维码返回数据不完整')
  }

  const nowIso = new Date().toISOString()
  const expiresIso = new Date(Date.now() + QR_TTL_MS).toISOString()

  await db.batch([
    db
      .prepare(
        'INSERT OR REPLACE INTO bili_qr_sessions (qr_key, cookies_json, expires_at) VALUES (?, ?, ?)',
      )
      .bind(key, JSON.stringify(jar), expiresIso),
    db.prepare('DELETE FROM bili_qr_sessions WHERE expires_at < ?').bind(nowIso),
  ])

  return {
    key,
    svg: renderQrSvg(url),
    expiresIn: 180,
  }
}

/** 轮询扫码状态；成功后自动跟进 crossDomain 并调用 nav 取回用户信息 */
export async function pollBiliQr(db: D1Database, key: string): Promise<BiliPollOutcome> {
  const row = await db
    .prepare('SELECT cookies_json, expires_at FROM bili_qr_sessions WHERE qr_key = ?')
    .bind(key)
    .first<{ cookies_json: string; expires_at: string }>()

  if (!row || row.expires_at < new Date().toISOString()) {
    await db.prepare('DELETE FROM bili_qr_sessions WHERE qr_key = ?').bind(key).run()
    return { status: 'expired', profile: null, message: '二维码已过期，请刷新' }
  }

  const jar = safeJsonParse<CookieJar>(row.cookies_json, {})
  const node = await fetchJsonWithCookies(`${QR_POLL_URL}${encodeURIComponent(key)}`, jar)

  const topCode = typeof node.code === 'number' ? node.code : -1
  if (topCode !== 0) {
    const msg = typeof node.message === 'string' && node.message ? node.message : '轮询失败'
    await db.prepare('DELETE FROM bili_qr_sessions WHERE qr_key = ?').bind(key).run()
    return { status: 'expired', profile: null, message: msg }
  }

  const data = (node.data && typeof node.data === 'object' ? node.data : {}) as Record<
    string,
    unknown
  >
  const stateCode = typeof data.code === 'number' ? data.code : -1
  const stateMsg = typeof data.message === 'string' ? data.message : ''

  if (stateCode === 86101) {
    return { status: 'pending', profile: null, message: '' }
  }
  if (stateCode === 86090) {
    return { status: 'scanned', profile: null, message: '' }
  }

  // 终态：无论成功或过期，都清理临时会话
  await db.prepare('DELETE FROM bili_qr_sessions WHERE qr_key = ?').bind(key).run()

  if (stateCode !== 0) {
    return {
      status: 'expired',
      profile: null,
      message: stateMsg.trim() || '二维码已过期，请刷新',
    }
  }

  const followUrl = typeof data.url === 'string' ? data.url : ''
  await followCrossDomain(followUrl, jar)

  let profile = await fetchNavProfile(jar)
  if (!profile) {
    // Cookie 写入可能慢一拍，稍等 300ms 再读一次
    await new Promise((resolve) => setTimeout(resolve, 300))
    profile = await fetchNavProfile(jar)
  }

  if (!profile) {
    return {
      status: 'failed',
      profile: null,
      message: '扫码成功但获取账号信息失败，请刷新二维码重试',
    }
  }

  return { status: 'ok', profile, message: '' }
}
