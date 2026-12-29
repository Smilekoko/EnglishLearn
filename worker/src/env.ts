/**
 * Worker 运行时类型与环境变量读取辅助。
 *
 * `Env` 接口由 `wrangler types` 根据 wrangler.jsonc 自动生成（worker-configuration.d.ts），
 * 这里只补充通过 Cloudflare Secrets 注入、不在 wrangler.jsonc 里明文声明的可选变量。
 */
export type AppBindings = Env & {
  /** 管理员 B 站 mid 白名单，逗号分隔（在 Cloudflare Secrets 中配置） */
  ADMIN_MIDS?: string
  /** 加密用户 DeepSeek API Key 的主密钥（在 Cloudflare Secrets 中配置） */
  AI_SECRET_KEY?: string
}

export interface AuthUserRow {
  id: number
  nickname: string
  avatar: string
  status: string
  created_at: string
  last_login_at: string
}

export interface AppVariables {
  currentUser: AuthUserRow | null
}

export type AppContext = {
  Bindings: AppBindings
  Variables: AppVariables
}

export function parseAdminMids(env: AppBindings): Set<string> {
  const raw = env.ADMIN_MIDS ?? ''
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  )
}

export function sessionDays(env: AppBindings): number {
  const parsed = Number.parseInt(env.AUTH_SESSION_DAYS ?? '30', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30
}

export function isCookieSecure(env: AppBindings): boolean {
  return (env.AUTH_COOKIE_SECURE ?? 'true').toLowerCase() !== 'false'
}

export function cookieSameSite(env: AppBindings): 'Lax' | 'None' | 'Strict' {
  const raw = (env.AUTH_COOKIE_SAMESITE ?? 'Lax').trim().toLowerCase()
  if (raw === 'none') return 'None'
  if (raw === 'strict') return 'Strict'
  return 'Lax'
}

export function allowedOrigins(env: AppBindings): Set<string> {
  const raw = env.ALLOWED_ORIGINS ?? ''
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim().replace(/\/$/, ''))
      .filter((item) => item.length > 0),
  )
}
