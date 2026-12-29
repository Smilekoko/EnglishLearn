import { apiGet, apiPatch, apiPost } from './client.ts'

const API_BASE = import.meta.env.VITE_API_BASE ?? ''

export type OAuthProvider = 'google' | 'bilibili'

export interface AuthProviders {
  google: boolean
  bilibili: boolean
}

export interface AuthUser {
  id: number
  nickname: string
  avatar: string
  /** ADMIN / USER */
  role: string
  status: string
  /** google / bilibili */
  provider: string
  /** Google 邮箱 */
  email: string
  /** B 站标识（openid / mid） */
  mid: string
}

/** 查询后端当前已启用的 OAuth 登录方式 */
export function fetchAuthProviders(signal?: AbortSignal): Promise<AuthProviders> {
  return apiGet<AuthProviders>('/api/auth/providers', signal)
}

/** 构造 OAuth 2.0 授权跳转地址 */
export function buildOAuthStartUrl(
  provider: OAuthProvider,
  options: { returnTo: string; loginPath?: string },
): string {
  const params = new URLSearchParams({
    returnTo: options.returnTo,
    loginPath: options.loginPath ?? '/#/login',
  })
  return `${API_BASE}/api/auth/oauth/${provider}/start?${params.toString()}`
}

export function fetchMe(signal?: AbortSignal): Promise<AuthUser> {
  return apiGet<AuthUser>('/api/auth/me', signal)
}

export function logout(): Promise<void> {
  return apiPost<void>('/api/auth/logout')
}

export function renameMe(nickname: string): Promise<AuthUser> {
  return apiPatch<AuthUser>('/api/auth/me', { nickname })
}
