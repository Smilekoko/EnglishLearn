/**
 * Cloudflare Pages Function：把同源的 /api/* 请求转发给后端 Cloudflare Worker。
 *
 * 这样做的好处：浏览器看到的接口与前端完全同源，HttpOnly 会话 Cookie 走 SameSite=Lax
 * 即可正常工作，不需要处理跨站 Cookie 拦截或配置 CORS，前端也无需设置 VITE_API_BASE。
 *
 * 在 Cloudflare Pages 控制台（Settings -> Functions / Variables）二选一配置：
 * 1. Service Binding（推荐，零额外网络跳数）：变量名填 `API`，绑定到你的后端 Worker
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

  // 方式 1（推荐）：通过 Service Binding 直接调用后端 Worker
  if (env.API) {
    return env.API.fetch(request)
  }

  // 方式 2（备选）：通过环境变量 API_ORIGIN 反向代理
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
