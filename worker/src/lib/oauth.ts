import type { AppBindings } from '../env.ts'
import { generateSessionToken } from './crypto.ts'
import { ApiHttpError, safeJsonParse } from './http.ts'

export type OAuthProvider = 'google' | 'bilibili'

export interface OAuthProfile {
  provider: OAuthProvider
  /** 写入 user_identities.subject：Google 用小写已验证邮箱（否则 sub），B 站用 openid */
  subject: string
  /** 仅 Google 且邮箱已验证时有值 */
  email: string
  nickname: string
  avatar: string
}

export interface OAuthStateRecord {
  state: string
  provider: string
  return_to: string
  login_path: string
  expires_at: string
}

const STATE_TTL_MS = 10 * 60 * 1000
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo'

const BILI_AUTH_URL = 'https://account.bilibili.com/pc/account-pc/auth/oauth'
const BILI_TOKEN_URL = 'https://api.bilibili.com/x/account-oauth2/v1/token'
const BILI_USERINFO_URL = 'https://member.bilibili.com/arcopen/fn/user/account/info'

export function parseProvider(raw: string): OAuthProvider | null {
  if (raw === 'google' || raw === 'bilibili') return raw
  return null
}

/** 仅允许站内相对路径，防止开放重定向 */
export function sanitizeLocalPath(raw: string | undefined, fallback: string): string {
  const value = (raw ?? '').trim()
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.length > 512) {
    return fallback
  }
  return value
}

/** 给目标路径追加查询参数（兼容 HashRouter 路径如 /#/login 或 /admin/#/login） */
export function appendQueryParam(path: string, key: string, value: string): string {
  const sep = path.includes('?') ? '&' : '?'
  return `${path}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`
}

export function resolveRedirectBase(env: AppBindings, requestUrl: string): string {
  const configured = (env.OAUTH_REDIRECT_BASE ?? '').trim().replace(/\/$/, '')
  if (configured) return configured
  return new URL(requestUrl).origin
}

export async function createOAuthState(
  db: D1Database,
  provider: OAuthProvider,
  returnTo: string,
  loginPath: string,
): Promise<string> {
  const state = generateSessionToken()
  const nowIso = new Date().toISOString()
  const expiresIso = new Date(Date.now() + STATE_TTL_MS).toISOString()

  await db.batch([
    db
      .prepare(
        `INSERT INTO oauth_states (state, provider, return_to, login_path, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(state, provider, returnTo, loginPath, expiresIso),
    db.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(nowIso),
  ])

  return state
}

export async function consumeOAuthState(
  db: D1Database,
  state: string,
  provider: OAuthProvider,
): Promise<OAuthStateRecord | null> {
  const row = await db
    .prepare(
      'SELECT state, provider, return_to, login_path, expires_at FROM oauth_states WHERE state = ?',
    )
    .bind(state)
    .first<OAuthStateRecord>()

  await db.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run()

  if (!row) return null
  if (row.provider !== provider) return null
  if (row.expires_at < new Date().toISOString()) return null
  return row
}

export function buildAuthorizeUrl(
  provider: OAuthProvider,
  env: AppBindings,
  requestUrl: string,
  state: string,
): string {
  const base = resolveRedirectBase(env, requestUrl)
  const callbackUrl = `${base}/api/auth/oauth/${provider}/callback`

  if (provider === 'google') {
    const clientId = (env.GOOGLE_CLIENT_ID ?? '').trim()
    if (!clientId || !(env.GOOGLE_CLIENT_SECRET ?? '').trim()) {
      throw new ApiHttpError(503, '服务端尚未配置 Google OAuth（GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET）')
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    })
    return `${GOOGLE_AUTH_URL}?${params.toString()}`
  }

  const biliClientId = (env.BILI_CLIENT_ID ?? '').trim()
  if (!biliClientId || !(env.BILI_CLIENT_SECRET ?? '').trim()) {
    throw new ApiHttpError(503, '服务端尚未配置 B 站开放平台 OAuth（BILI_CLIENT_ID / BILI_CLIENT_SECRET）')
  }
  const params = new URLSearchParams({
    client_id: biliClientId,
    gourl: callbackUrl,
    state,
  })
  return `${BILI_AUTH_URL}?${params.toString()}`
}

export async function exchangeCodeForProfile(
  provider: OAuthProvider,
  env: AppBindings,
  requestUrl: string,
  code: string,
): Promise<OAuthProfile> {
  if (provider === 'google') {
    return exchangeGoogleCode(env, requestUrl, code)
  }
  return exchangeBiliCode(env, code)
}

async function exchangeGoogleCode(
  env: AppBindings,
  requestUrl: string,
  code: string,
): Promise<OAuthProfile> {
  const clientId = (env.GOOGLE_CLIENT_ID ?? '').trim()
  const clientSecret = (env.GOOGLE_CLIENT_SECRET ?? '').trim()
  if (!clientId || !clientSecret) {
    throw new ApiHttpError(503, '服务端尚未配置 Google OAuth')
  }

  const base = resolveRedirectBase(env, requestUrl)
  const redirectUri = `${base}/api/auth/oauth/google/callback`

  let tokenResp: Response
  try {
    tokenResp = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new ApiHttpError(502, '连接 Google 授权服务失败，请重试')
  }

  const tokenText = await tokenResp.text()
  const tokenJson = safeJsonParse<{ access_token?: string; error_description?: string }>(
    tokenText,
    {},
  )
  if (!tokenResp.ok || !tokenJson.access_token) {
    throw new ApiHttpError(
      502,
      tokenJson.error_description || 'Google 授权码换取令牌失败，请重新登录',
    )
  }

  let infoResp: Response
  try {
    infoResp = await fetch(GOOGLE_USERINFO_URL, {
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new ApiHttpError(502, '获取 Google 用户信息失败，请重试')
  }

  const infoText = await infoResp.text()
  const info = safeJsonParse<{
    sub?: string
    email?: string
    email_verified?: boolean
    name?: string
    picture?: string
  }>(infoText, {})

  if (!infoResp.ok || (!info.email && !info.sub)) {
    throw new ApiHttpError(502, '无法读取 Google 账号信息，请重试')
  }

  const verifiedEmail =
    info.email && info.email_verified !== false ? info.email.trim().toLowerCase() : ''
  const subject = verifiedEmail || (info.sub ?? '').trim()
  const nickname =
    (info.name ?? '').trim() || (verifiedEmail ? verifiedEmail.split('@')[0] : 'Google 用户')
  const avatar = (info.picture ?? '').trim()

  return {
    provider: 'google',
    subject,
    email: verifiedEmail,
    nickname,
    avatar,
  }
}

async function exchangeBiliCode(env: AppBindings, code: string): Promise<OAuthProfile> {
  const clientId = (env.BILI_CLIENT_ID ?? '').trim()
  const clientSecret = (env.BILI_CLIENT_SECRET ?? '').trim()
  if (!clientId || !clientSecret) {
    throw new ApiHttpError(503, '服务端尚未配置 B 站开放平台 OAuth')
  }

  let tokenResp: Response
  try {
    tokenResp = await fetch(BILI_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new ApiHttpError(502, '连接 B 站授权服务失败，请重试')
  }

  const tokenText = await tokenResp.text()
  const tokenJson = safeJsonParse<{
    code?: number
    message?: string
    data?: { access_token?: string; open_id?: string; openid?: string }
  }>(tokenText, {})

  const accessToken = tokenJson.data?.access_token ?? ''
  if (!tokenResp.ok || tokenJson.code !== 0 || !accessToken) {
    throw new ApiHttpError(502, tokenJson.message || 'B 站授权码换取令牌失败，请重试')
  }

  let openid = (tokenJson.data?.open_id ?? tokenJson.data?.openid ?? '').trim()
  let nickname = ''
  let avatar = ''

  try {
    const infoUrl = `${BILI_USERINFO_URL}?${new URLSearchParams({
      client_id: clientId,
      access_token: accessToken,
    }).toString()}`
    const infoResp = await fetch(infoUrl, {
      headers: {
        'Access-Token': accessToken,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    })
    const infoJson = safeJsonParse<{
      code?: number
      data?: { openid?: string; open_id?: string; name?: string; face?: string }
    }>(await infoResp.text(), {})

    if (infoResp.ok && infoJson.code === 0 && infoJson.data) {
      openid = (infoJson.data.openid ?? infoJson.data.open_id ?? openid).trim()
      nickname = (infoJson.data.name ?? '').trim()
      avatar = (infoJson.data.face ?? '').trim()
    }
  } catch {
    // 若用户信息接口受限于开放平台权限但已拿到 openid，则降级使用默认昵称
  }

  if (!openid) {
    throw new ApiHttpError(502, '未获取到 B 站开放平台用户标识（openid）')
  }

  return {
    provider: 'bilibili',
    subject: openid,
    email: '',
    nickname: nickname || `B站用户_${openid.slice(0, 8)}`,
    avatar,
  }
}
