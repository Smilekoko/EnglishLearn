import { Hono } from 'hono'
import type { AppBindings, AppContext, AuthUserRow } from '../env.ts'
import { ApiHttpError, readJsonBody } from '../lib/http.ts'
import { isAdminByIdentities, isAdminUser, type UserIdentitySummary } from './auth.ts'

interface IdentityRow extends UserIdentitySummary {
  user_id: number
}

function toAdminRow(user: AuthUserRow, identities: UserIdentitySummary[], env: AppBindings) {
  const primary = identities[0]
  return {
    id: Number(user.id),
    nickname: user.nickname,
    avatar: user.avatar,
    role: isAdminByIdentities(env, identities) ? 'ADMIN' : 'USER',
    status: user.status,
    provider: primary?.provider ?? '',
    subject: primary?.subject ?? '',
    createdAt: user.created_at ?? '',
    lastLoginAt: user.last_login_at ?? '',
  }
}

export const adminRoutes = new Hono<AppContext>()

/** 保护 /api/admin/**：必须已登录且在管理员白名单中（默认含 qq179621228@gmail.com） */
adminRoutes.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS') {
    await next()
    return
  }
  const user = c.get('currentUser')
  if (!user) {
    return c.json({ message: '请先登录' }, 401)
  }
  const allowed = await isAdminUser(c.env, user.id)
  if (!allowed) {
    return c.json({ message: '需要管理员权限' }, 403)
  }
  await next()
})

/** GET /api/admin/users?q=&page=1&size=20 —— 用户列表（按昵称搜索 + 分页） */
adminRoutes.get('/users', async (c) => {
  const q = (c.req.query('q') ?? '').trim()
  const rawPage = Number.parseInt(c.req.query('page') ?? '1', 10)
  const rawSize = Number.parseInt(c.req.query('size') ?? '20', 10)
  const page = Number.isFinite(rawPage) ? Math.max(rawPage, 1) : 1
  const size = Number.isFinite(rawSize) ? Math.min(Math.max(rawSize, 1), 100) : 20
  const offset = (page - 1) * size

  let users: AuthUserRow[]
  let total = 0

  if (!q) {
    const [listRes, countRes] = await c.env.DB.batch([
      c.env.DB.prepare(
        'SELECT id, nickname, avatar, status, created_at, last_login_at FROM app_users ORDER BY id DESC LIMIT ? OFFSET ?',
      ).bind(size, offset),
      c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM app_users'),
    ])
    users = (listRes.results ?? []) as AuthUserRow[]
    total = Number((countRes.results?.[0] as { cnt?: number } | undefined)?.cnt ?? 0)
  } else {
    const escaped = q.toLowerCase().replace(/[\\%_]/g, '\\$&')
    const pattern = `%${escaped}%`
    const [listRes, countRes] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT id, nickname, avatar, status, created_at, last_login_at
         FROM app_users
         WHERE LOWER(nickname) LIKE ? ESCAPE '\\'
         ORDER BY id DESC
         LIMIT ? OFFSET ?`,
      ).bind(pattern, size, offset),
      c.env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM app_users WHERE LOWER(nickname) LIKE ? ESCAPE '\\'`,
      ).bind(pattern),
    ])
    users = (listRes.results ?? []) as AuthUserRow[]
    total = Number((countRes.results?.[0] as { cnt?: number } | undefined)?.cnt ?? 0)
  }

  const identitiesByUser = new Map<number, UserIdentitySummary[]>()
  if (users.length > 0) {
    const placeholders = users.map(() => '?').join(', ')
    const ids = users.map((u) => u.id)
    const { results } = await c.env.DB.prepare(
      `SELECT user_id, provider, subject FROM user_identities WHERE user_id IN (${placeholders}) ORDER BY id ASC`,
    )
      .bind(...ids)
      .all<IdentityRow>()

    for (const row of results) {
      const list = identitiesByUser.get(row.user_id) ?? []
      list.push({ provider: row.provider, subject: row.subject })
      identitiesByUser.set(row.user_id, list)
    }
  }

  return c.json({
    items: users.map((u) => toAdminRow(u, identitiesByUser.get(u.id) ?? [], c.env)),
    total,
    page,
    size,
  })
})

/** PATCH /api/admin/users/:id —— 封禁 / 解封 */
adminRoutes.patch('/users/:id', async (c) => {
  const id = Number.parseInt(c.req.param('id'), 10)
  if (!Number.isFinite(id)) {
    throw new ApiHttpError(400, '用户 ID 不合法')
  }

  const body = await readJsonBody<{ status?: unknown }>(c)
  const nextStatus = body.status === 'BANNED' ? 'BANNED' : 'ACTIVE'

  const existing = await c.env.DB.prepare(
    'SELECT id, nickname, avatar, status, created_at, last_login_at FROM app_users WHERE id = ?',
  )
    .bind(id)
    .first<AuthUserRow>()

  if (!existing) {
    throw new ApiHttpError(404, '用户不存在')
  }

  await c.env.DB.prepare('UPDATE app_users SET status = ? WHERE id = ?')
    .bind(nextStatus, id)
    .run()

  const { results: identities } = await c.env.DB.prepare(
    'SELECT provider, subject FROM user_identities WHERE user_id = ? ORDER BY id ASC',
  )
    .bind(id)
    .all<UserIdentitySummary>()

  return c.json(toAdminRow({ ...existing, status: nextStatus }, identities, c.env))
})
