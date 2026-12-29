import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { AppContext } from '../env.ts'

/** 业务层主动抛出的 HTTP 异常，统一由入口 onError 返回可读中文提示。 */
export class ApiHttpError extends Error {
  readonly status: ContentfulStatusCode

  constructor(status: ContentfulStatusCode, message: string) {
    super(message)
    this.name = 'ApiHttpError'
    this.status = status
  }
}

export async function readJsonBody<T>(c: Context<AppContext>): Promise<T> {
  let raw: unknown
  try {
    raw = await c.req.json()
  } catch {
    throw new ApiHttpError(400, '请求体不能为空或格式错误')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiHttpError(400, '请求体不能为空')
  }
  return raw as T
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}
