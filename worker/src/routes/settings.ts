import { Hono } from 'hono'
import type { AppBindings, AppContext } from '../env.ts'
import { decryptApiKey, encryptApiKey } from '../lib/crypto.ts'
import { ApiHttpError, readJsonBody } from '../lib/http.ts'

export const PROVIDER_DEEPSEEK = 'deepseek'

interface CredentialRow {
  provider: string
  encrypted_key: string
  key_hint: string
  base_url: string | null
  created_at: string
  updated_at: string
}

function toView(row: CredentialRow | null) {
  if (!row) {
    return {
      provider: PROVIDER_DEEPSEEK,
      configured: false,
      keyHint: '',
      baseUrl: null,
      updatedAt: null,
    }
  }
  return {
    provider: row.provider,
    configured: true,
    keyHint: row.key_hint ?? '',
    baseUrl: row.base_url ?? null,
    updatedAt: row.updated_at ?? row.created_at ?? null,
  }
}

function normalizeKey(apiKey: unknown): string {
  const value = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!value) {
    throw new ApiHttpError(400, '请填写 API Key')
  }
  if (value.length < 8 || value.length > 256) {
    throw new ApiHttpError(400, 'API Key 长度不合法')
  }
  if (/\s/.test(value)) {
    throw new ApiHttpError(400, 'API Key 里不能有空格或换行')
  }
  return value
}

function normalizeBaseUrl(baseUrl: unknown): string | null {
  const value = typeof baseUrl === 'string' ? baseUrl.trim() : ''
  if (!value) return null
  if (!value.startsWith('https://') && !value.startsWith('http://')) {
    throw new ApiHttpError(400, '接口地址必须以 http(s):// 开头')
  }
  if (value.length > 255) {
    throw new ApiHttpError(400, '接口地址过长')
  }
  return value
}

/** 仅供 AI 模块内部解密读取，不通过任何接口直接回传明文 Key */
export async function loadUserAiCredential(
  env: AppBindings,
  userId: number,
): Promise<{ apiKey: string; baseUrl: string | null }> {
  const row = await env.DB.prepare(
    'SELECT encrypted_key, base_url FROM user_ai_credentials WHERE user_id = ? AND provider = ? LIMIT 1',
  )
    .bind(userId, PROVIDER_DEEPSEEK)
    .first<{ encrypted_key: string; base_url: string | null }>()

  if (!row) {
    throw new ApiHttpError(400, '还没有配置 DeepSeek API Key，请先到设置页填写')
  }

  const apiKey = await decryptApiKey(row.encrypted_key, env.AI_SECRET_KEY)
  return {
    apiKey,
    baseUrl: row.base_url && row.base_url.trim() ? row.base_url.trim() : null,
  }
}

export const settingsRoutes = new Hono<AppContext>()

/** GET /api/settings/ai —— 读取当前用户 AI 凭据摘要（不含明文 Key） */
settingsRoutes.get('/ai', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }
  const row = await c.env.DB.prepare(
    'SELECT provider, encrypted_key, key_hint, base_url, created_at, updated_at FROM user_ai_credentials WHERE user_id = ? AND provider = ? LIMIT 1',
  )
    .bind(user.id, PROVIDER_DEEPSEEK)
    .first<CredentialRow>()

  return c.json(toView(row))
})

/** PUT /api/settings/ai —— 加密保存用户 DeepSeek API Key 与可选自定义地址 */
settingsRoutes.put('/ai', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const body = await readJsonBody<{ apiKey?: unknown; baseUrl?: unknown }>(c)
  const key = normalizeKey(body.apiKey)
  const hint = key.length >= 4 ? `…${key.slice(-4)}` : ''
  const baseUrl = normalizeBaseUrl(body.baseUrl)
  const encrypted = await encryptApiKey(key, c.env.AI_SECRET_KEY)
  const nowIso = new Date().toISOString()

  await c.env.DB.prepare(
    `INSERT INTO user_ai_credentials (user_id, provider, encrypted_key, key_hint, base_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, provider) DO UPDATE SET
       encrypted_key = excluded.encrypted_key,
       key_hint = excluded.key_hint,
       base_url = excluded.base_url,
       updated_at = excluded.updated_at`,
  )
    .bind(user.id, PROVIDER_DEEPSEEK, encrypted, hint, baseUrl, nowIso, nowIso)
    .run()

  return c.json({
    provider: PROVIDER_DEEPSEEK,
    configured: true,
    keyHint: hint,
    baseUrl,
    updatedAt: nowIso,
  })
})

/** DELETE /api/settings/ai —— 删除已保存的 API Key */
settingsRoutes.delete('/ai', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  await c.env.DB.prepare(
    'DELETE FROM user_ai_credentials WHERE user_id = ? AND provider = ?',
  )
    .bind(user.id, PROVIDER_DEEPSEEK)
    .run()

  return c.body(null, 204)
})
