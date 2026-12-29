import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import {
  cookieSameSite,
  isBiliOAuthConfigured,
  isCookieSecure,
  isGoogleOAuthConfigured,
  parseAdminEmails,
  parseAdminMids,
  sessionDays,
  type AppBindings,
  type AppContext,
  type AuthUserRow,
} from '../env.ts'
import { generateSessionToken, sha256Hex } from '../lib/crypto.ts'
import { ApiHttpError, readJsonBody } from '../lib/http.ts'
import {
  appendQueryParam,
  buildAuthorizeUrl,
  consumeOAuthState,
  createOAuthState,
  exchangeCodeForProfile,
  parseProvider,
  sanitizeLocalPath,
  type OAuthProfile,
} from '../lib/oauth.ts'

export const SESSION_COOKIE_NAME = 'EL_SESSION'
const OAUTH_STATE_COOKIE_NAME = 'EL_OAUTH_STATE'

export const PROVIDER_GOOGLE = 'google'
export const PROVIDER_BILI = 'bilibili'

export interface UserIdentitySummary {
  provider: string
  subject: string
}

export async function listUserIdentities(
  db: D1Database,
  userId: number,
): Promise<UserIdentitySummary[]> {
  const { results } = await db
    .prepare('SELECT provider, subject FROM user_identities WHERE user_id = ? ORDER BY id ASC')
    .bind(userId)
    .all<UserIdentitySummary>()
  return results
}

export function isAdminByIdentities(
  env: AppBindings,
  identities: UserIdentitySummary[],
): boolean {
  const emails = parseAdminEmails(env)
  const mids = parseAdminMids(env)
  for (const identity of identities) {
    if (identity.provider === PROVIDER_GOOGLE && emails.has(identity.subject.trim().toLowerCase())) {
      return true
    }
    if (identity.provider === PROVIDER_BILI && mids.has(identity.subject.trim())) {
      return true
    }
  }
  return false
}

export async function isAdminUser(env: AppBindings, userId: number): Promise<boolean> {
  const identities = await listUserIdentities(env.DB, userId)
  return isAdminByIdentities(env, identities)
}

export async function loadUserFromSessionCookie(
  db: D1Database,
  token: string | undefined,
): Promise<AuthUserRow | null> {
  if (!token || !token.trim()) return null
  const tokenHash = await sha256Hex(token)
  const nowIso = new Date().toISOString()

  const user = await db
    .prepare(
      `SELECT u.id, u.nickname, u.avatar, u.status, u.created_at, u.last_login_at
       FROM auth_sessions s
       INNER JOIN app_users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?
       LIMIT 1`,
    )
    .bind(tokenHash, nowIso)
    .first<AuthUserRow>()

  if (!user || user.status === 'BANNED') {
    return null
  }
  return user
}

function toUserView(user: AuthUserRow, env: AppBindings, identities: UserIdentitySummary[]) {
  const google = identities.find((item) => item.provider === PROVIDER_GOOGLE)
  const bili = identities.find((item) => item.provider === PROVIDER_BILI)
  const primary = google ?? bili ?? identities[0]
  return {
    id: Number(user.id),
    nickname: user.nickname,
    avatar: user.avatar,
    role: isAdminByIdentities(env, identities) ? 'ADMIN' : 'USER',
    status: user.status,
    provider: primary?.provider ?? '',
    email: google?.subject ?? '',
    mid: bili?.subject ?? '',
  }
}

async function upsertOAuthUser(db: D1Database, profile: OAuthProfile): Promise<AuthUserRow> {
  const subject = profile.subject.trim()
  if (!subject) {
    throw new ApiHttpError(502, '没有拿到第三方账号标识')
  }
  const nickname = profile.nickname.trim().slice(0, 64) || '用户'
  const avatar = profile.avatar.trim()
  const nowIso = new Date().toISOString()

  const identity = await db
    .prepare('SELECT id, user_id FROM user_identities WHERE provider = ? AND subject = ? LIMIT 1')
    .bind(profile.provider, subject)
    .first<{ id: number; user_id: number }>()

  if (!identity) {
    const inserted = await db
      .prepare(
        `INSERT INTO app_users (nickname, avatar, status, created_at, last_login_at)
         VALUES (?, ?, 'ACTIVE', ?, ?)
         RETURNING id, nickname, avatar, status, created_at, last_login_at`,
      )
      .bind(nickname, avatar, nowIso, nowIso)
      .first<AuthUserRow>()

    if (!inserted) {
      throw new ApiHttpError(500, '创建用户失败')
    }
    await db
      .prepare(
        `INSERT INTO user_identities (user_id, provider, subject, nickname, avatar)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(inserted.id, profile.provider, subject, nickname, avatar)
      .run()
    return inserted
  }

  const existing = await db
    .prepare(
      'SELECT id, nickname, avatar, status, created_at, last_login_at FROM app_users WHERE id = ?',
    )
    .bind(identity.user_id)
    .first<AuthUserRow>()

  if (!existing) {
    throw new ApiHttpError(500, '关联用户记录不存在')
  }
  if (existing.status === 'BANNED') {
    throw new ApiHttpError(403, '账号已被封禁')
  }

  const nextAvatar = avatar || existing.avatar
  // 站内昵称保留用户自定义值，头像跟随第三方刷新
  await db.batch([
    db
      .prepare('UPDATE user_identities SET nickname = ?, avatar = ? WHERE id = ?')
      .bind(nickname, nextAvatar, identity.id),
    db
      .prepare('UPDATE app_users SET avatar = ?, last_login_at = ? WHERE id = ?')
      .bind(nextAvatar, nowIso, existing.id),
  ])

  return { ...existing, avatar: nextAvatar, last_login_at: nowIso }
}

async function createSession(env: AppBindings, userId: number): Promise<string> {
  const token = generateSessionToken()
  const tokenHash = await sha256Hex(token)
  const now = Date.now()
  const expiresIso = new Date(now + sessionDays(env) * 86_400_000).toISOString()
  const nowIso = new Date(now).toISOString()

  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    ).bind(tokenHash, userId, expiresIso),
    env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at < ?').bind(nowIso),
  ])

  return token
}

export const authRoutes = new Hono<AppContext>()

/** GET /api/auth/providers —— 返回服务端已启用的 OAuth 登录方式 */
authRoutes.get('/providers', (c) => {
  return c.json({
    google: isGoogleOAuthConfigured(c.env),
    bilibili: isBiliOAuthConfigured(c.env),
  })
})

/** GET /api/auth/oauth/:provider/start —— 跳转至 Google 或 B 站 OAuth 授权页 */
authRoutes.get('/oauth/:provider/start', async (c) => {
  const provider = parseProvider(c.req.param('provider'))
  const loginPath = sanitizeLocalPath(c.req.query('loginPath'), '/#/login')
  const returnTo = sanitizeLocalPath(c.req.query('returnTo'), '/#/')

  if (!provider) {
    return c.redirect(appendQueryParam(loginPath, 'authError', '不支持的登录方式'), 302)
  }

  try {
    const state = await createOAuthState(c.env.DB, provider, returnTo, loginPath)
    const authorizeUrl = buildAuthorizeUrl(provider, c.env, c.req.url, state)

    setCookie(c, OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      secure: isCookieSecure(c.env),
      path: '/api/auth',
      sameSite: 'Lax',
      maxAge: 600,
    })

    return c.redirect(authorizeUrl, 302)
  } catch (err) {
    const message = err instanceof Error ? err.message : '发起授权登录失败'
    return c.redirect(appendQueryParam(loginPath, 'authError', message), 302)
  }
})

/** GET /api/auth/oauth/:provider/callback —— 处理 OAuth 回调并写入会话 Cookie */
authRoutes.get('/oauth/:provider/callback', async (c) => {
  const provider = parseProvider(c.req.param('provider'))
  const fallbackLogin = '/#/login'

  const stateCookie = getCookie(c, OAUTH_STATE_COOKIE_NAME)
  setCookie(c, OAUTH_STATE_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isCookieSecure(c.env),
    path: '/api/auth',
    sameSite: 'Lax',
    maxAge: 0,
  })

  if (!provider) {
    return c.redirect(appendQueryParam(fallbackLogin, 'authError', '不支持的登录方式'), 302)
  }

  const state = (c.req.query('state') ?? '').trim()
  const stateRecord = state ? await consumeOAuthState(c.env.DB, state, provider) : null
  const loginPath = stateRecord?.login_path || fallbackLogin
  const returnTo = stateRecord?.return_to || '/#/'

  const oauthError = (c.req.query('error') ?? '').trim()
  if (oauthError) {
    const desc =
      oauthError === 'access_denied'
        ? '已取消授权登录'
        : (c.req.query('error_description') ?? '').trim() || `授权失败：${oauthError}`
    return c.redirect(appendQueryParam(loginPath, 'authError', desc), 302)
  }

  if (!stateRecord || !stateCookie || stateCookie !== state) {
    return c.redirect(
      appendQueryParam(loginPath, 'authError', '授权状态已失效或校验失败，请重新点击登录'),
      302,
    )
  }

  const code = (c.req.query('code') ?? '').trim()
  if (!code) {
    return c.redirect(appendQueryParam(loginPath, 'authError', '缺少授权码，请重新登录'), 302)
  }

  try {
    const profile = await exchangeCodeForProfile(provider, c.env, c.req.url, code)
    const user = await upsertOAuthUser(c.env.DB, profile)
    const token = await createSession(c.env, user.id)

    setCookie(c, SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isCookieSecure(c.env),
      path: '/',
      sameSite: cookieSameSite(c.env),
      maxAge: sessionDays(c.env) * 86_400,
    })

    return c.redirect(returnTo, 302)
  } catch (err) {
    const message = err instanceof Error ? err.message : '授权登录失败，请重试'
    return c.redirect(appendQueryParam(loginPath, 'authError', message), 302)
  }
})

/** GET /api/auth/me —— 读取当前登录用户 */
authRoutes.get('/me', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '未登录')
  }
  const identities = await listUserIdentities(c.env.DB, user.id)
  return c.json(toUserView(user, c.env, identities))
})

/** PATCH /api/auth/me —— 修改当前用户站内昵称 */
authRoutes.patch('/me', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '未登录')
  }

  const body = await readJsonBody<{ nickname?: unknown }>(c)
  const next = typeof body.nickname === 'string' ? body.nickname.trim() : ''
  if (!next) {
    throw new ApiHttpError(400, '昵称不能为空')
  }
  if (next.length > 20) {
    throw new ApiHttpError(400, '昵称最多 20 个字')
  }

  await c.env.DB.prepare('UPDATE app_users SET nickname = ? WHERE id = ?')
    .bind(next, user.id)
    .run()

  const identities = await listUserIdentities(c.env.DB, user.id)
  return c.json(toUserView({ ...user, nickname: next }, c.env, identities))
})

/** POST /api/auth/logout —— 注销当前会话并清理 Cookie */
authRoutes.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME)
  if (token && token.trim()) {
    const tokenHash = await sha256Hex(token)
    await c.env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(tokenHash).run()
  }

  setCookie(c, SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: isCookieSecure(c.env),
    path: '/',
    sameSite: cookieSameSite(c.env),
    maxAge: 0,
  })

  return c.body(null, 204)
})
