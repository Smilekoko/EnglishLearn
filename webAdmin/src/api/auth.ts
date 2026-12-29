import { apiGet, apiPost } from './client.ts'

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

export function fetchAuthProviders(signal?: AbortSignal): Promise<AuthProviders> {
  return apiGet<AuthProviders>('/api/auth/providers', signal)
}

export function buildOAuthStartUrl(
  provider: OAuthProvider,
  options: { returnTo: string; loginPath: string },
): string {
  const params = new URLSearchParams({
    returnTo: options.returnTo,
    loginPath: options.loginPath,
  })
  return `${API_BASE}/api/auth/oauth/${provider}/start?${params.toString()}`
}

export function fetchMe(signal?: AbortSignal): Promise<AuthUser> {
  return apiGet<AuthUser>('/api/auth/me', signal)
}

export function logout(): Promise<void> {
  return apiPost<void>('/api/auth/logout')
}
