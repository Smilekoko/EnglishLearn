import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import {
  cookieSameSite,
  isCookieSecure,
  parseAdminMids,
  sessionDays,
  type AppBindings,
  type AppContext,
  type AuthUserRow,
} from '../env.ts'
import { pollBiliQr, startBiliQr, type BiliProfile } from '../lib/bili.ts'
import { generateSessionToken, sha256Hex } from '../lib/crypto.ts'
import { ApiHttpError, readJsonBody } from '../lib/http.ts'

export const SESSION_COOKIE_NAME = 'EL_SESSION'
export const PROVIDER_BILI = 'bilibili'

export async function findBiliSubject(db: D1Database, userId: number): Promise<string> {
  const row = await db
    .prepare('SELECT subject FROM user_identities WHERE user_id = ? AND provider = ? LIMIT 1')
    .bind(userId, PROVIDER_BILI)
    .first<{ subject: string }>()
  return row?.subject ?? ''
}

export async function isAdminUser(env: AppBindings, userId: number): Promise<boolean> {
  const mids = parseAdminMids(env)
  if (mids.size === 0) return false
  const subject = await findBiliSubject(env.DB, userId)
  return subject !== '' && mids.has(subject)
}

export function roleForSubject(env: AppBindings, subject: string): 'ADMIN' | 'USER' {
  return subject !== '' && parseAdminMids(env).has(subject) ? 'ADMIN' : 'USER'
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

function toUserView(user: AuthUserRow, env: AppBindings, mid: string) {
  return {
    id: Number(user.id),
    nickname: user.nickname,
    avatar: user.avatar,
    role: roleForSubject(env, mid),
    status: user.status,
    mid,
  }
}

async function upsertBiliUser(db: D1Database, profile: BiliProfile): Promise<AuthUserRow> {
  const mid = profile.mid.trim()
  if (!mid) {
    throw new ApiHttpError(502, '没有拿到 B 站账号信息')
  }
  const nickname = profile.name.trim() || `B站用户${mid}`
  const avatar = profile.avatar || ''
  const nowIso = new Date().toISOString()

  const identity = await db
    .prepare('SELECT id, user_id FROM user_identities WHERE provider = ? AND subject = ? LIMIT 1')
    .bind(PROVIDER_BILI, mid)
    .first<{ id: number; user_id: number }>()

  let user: AuthUserRow | null = null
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
      .bind(inserted.id, PROVIDER_BILI, mid, nickname, avatar)
      .run()
    user = inserted
  } else {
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

    // 昵称允许用户在站内修改，登录时不覆盖；头像跟随 B 站刷新
    await db.batch([
      db
        .prepare('UPDATE user_identities SET nickname = ?, avatar = ? WHERE id = ?')
        .bind(nickname, avatar, identity.id),
      db
        .prepare('UPDATE app_users SET avatar = ?, last_login_at = ? WHERE id = ?')
        .bind(avatar, nowIso, existing.id),
    ])

    user = { ...existing, avatar, last_login_at: nowIso }
  }

  return user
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

/** POST /api/auth/bili/qr —— 生成 B 站扫码登录二维码 SVG */
authRoutes.post('/bili/qr', async (c) => {
  const qr = await startBiliQr(c.env.DB)
  return c.json(qr)
})

/** GET /api/auth/bili/qr/:key —— 轮询扫码状态；成功时下发会话 Cookie */
authRoutes.get('/bili/qr/:key', async (c) => {
  const key = c.req.param('key')
  const outcome = await pollBiliQr(c.env.DB, key)

  if (outcome.status === 'ok' && outcome.profile) {
    const user = await upsertBiliUser(c.env.DB, outcome.profile)
    const token = await createSession(c.env, user.id)
    const mid = outcome.profile.mid.trim()

    setCookie(c, SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isCookieSecure(c.env),
      path: '/',
      sameSite: cookieSameSite(c.env),
      maxAge: sessionDays(c.env) * 86_400,
    })

    return c.json({
      status: 'ok',
      user: toUserView(user, c.env, mid),
      message: '',
    })
  }

  return c.json({
    status: outcome.status,
    user: null,
    message: outcome.message,
  })
})

/** GET /api/auth/me —— 读取当前登录用户 */
authRoutes.get('/me', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '未登录')
  }
  const mid = await findBiliSubject(c.env.DB, user.id)
  return c.json(toUserView(user, c.env, mid))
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

  const mid = await findBiliSubject(c.env.DB, user.id)
  return c.json(toUserView({ ...user, nickname: next }, c.env, mid))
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
