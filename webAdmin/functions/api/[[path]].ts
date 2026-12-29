/**
 * Cloudflare Pages Function（管理端）：把同源的 /api/* 请求转发给后端 Cloudflare Worker。
 *
 * 在 Cloudflare Pages 控制台（Settings -> Functions / Variables）二选一配置：
 * 1. Service Binding（推荐）：变量名填 `API`，绑定到你的后端 Worker
 * 2. 环境变量（备选）：`API_ORIGIN` 填后端 Worker 完整地址（如 https://xxx.workers.dev）
 */

interface FetcherBinding {
  fetch(request: Request): Promise<Response>
}

interface PagesEnv {
  API?: FetcherBinding
  API_ORIGIN?: string
}

interface PagesFunctionContext {
  request: Request
  env: PagesEnv
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const { request, env } = context

  if (env.API) {
    return env.API.fetch(request)
  }

  const origin = (env.API_ORIGIN ?? '').trim().replace(/\/$/, '')
  if (!origin) {
    return new Response(
      'Pages 尚未绑定后端服务：请在 Cloudflare Pages 设置中配置 Service Binding（名称 API）或环境变量 API_ORIGIN',
      {
        status: 502,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      },
    )
  }

  const incomingUrl = new URL(request.url)
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, `${origin}/`)

  const headers = new Headers(request.headers)
  headers.delete('host')

  const upstreamInit: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    upstreamInit.body = request.body
  }

  return fetch(targetUrl.toString(), upstreamInit)
}
