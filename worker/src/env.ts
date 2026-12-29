/**
 * Worker 运行时类型与环境变量读取辅助。
 *
 * `Env` 接口由 `wrangler types` 根据 wrangler.jsonc 自动生成（worker-configuration.d.ts），
 * 这里只补充通过 Cloudflare Secrets / 控制台变量注入的可选配置。
 */
export const DEFAULT_ADMIN_EMAIL = 'qq179621228@gmail.com'

export type AppBindings = Env & {
  /** 管理员 Google 邮箱白名单（逗号分隔）；默认始终包含 qq179621228@gmail.com */
  ADMIN_EMAILS?: string
  /** 管理员 B 站标识白名单（逗号分隔，兼容旧配置与 B 站 OAuth openid） */
  ADMIN_MIDS?: string
  /** 加密用户 DeepSeek API Key 的主密钥（在 Cloudflare Secrets 中配置） */
  AI_SECRET_KEY?: string
  /** Google OAuth 2.0 凭据（在 Cloudflare Secrets 中配置） */
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** B 站开放平台 OAuth 2.0 凭据（可选，在 Cloudflare Secrets 中配置） */
  BILI_CLIENT_ID?: string
  BILI_CLIENT_SECRET?: string
  /** 可选：显式指定 OAuth 回调根域名（如 https://example.com），默认取当前请求 origin */
  OAUTH_REDIRECT_BASE?: string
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

export function parseAdminEmails(env: AppBindings): Set<string> {
  const result = new Set<string>([DEFAULT_ADMIN_EMAIL])
  const raw = env.ADMIN_EMAILS ?? ''
  for (const item of raw.split(',')) {
    const cleaned = item.trim().toLowerCase()
    if (cleaned) result.add(cleaned)
  }
  return result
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

export function isGoogleOAuthConfigured(env: AppBindings): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim())
}

export function isBiliOAuthConfigured(env: AppBindings): boolean {
  return Boolean(env.BILI_CLIENT_ID?.trim() && env.BILI_CLIENT_SECRET?.trim())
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
