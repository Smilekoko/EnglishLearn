import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { allowedOrigins, type AppContext } from './env.ts'
import { ApiHttpError } from './lib/http.ts'
import { adminRoutes } from './routes/admin.ts'
import { aiRoutes, userExampleRoutes, userPhoneticWordRoutes } from './routes/ai.ts'
import {
  authRoutes,
  loadUserFromSessionCookie,
  SESSION_COOKIE_NAME,
} from './routes/auth.ts'
import { grammarRoutes } from './routes/grammar.ts'
import { consonantRoutes, vowelRoutes } from './routes/phonetics.ts'
import { settingsRoutes } from './routes/settings.ts'
import { vocabularyRoutes } from './routes/vocabulary.ts'

const app = new Hono<AppContext>()

/**
 * 精确白名单 CORS（仅当前端跨源直连 Worker 时生效；
 * 通过 Pages Functions 同源转发或同域部署时浏览器不会发跨域预检）。
 */
app.use('/api/*', async (c, next) => {
  const origin = c.req.header('Origin')
  const allowSet = allowedOrigins(c.env)
  const originAllowed = Boolean(origin && allowSet.has(origin.replace(/\/$/, '')))

  if (originAllowed && origin) {
    c.header('Access-Control-Allow-Origin', origin)
    c.header('Access-Control-Allow-Credentials', 'true')
    c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    c.header('Access-Control-Allow-Headers', 'Content-Type, Accept')
    c.header('Access-Control-Max-Age', '3600')
    c.header('Vary', 'Origin')
  }

  if (c.req.method === 'OPTIONS') {
    return c.body(null, 204)
  }

  await next()
})

/** 读取 EL_SESSION Cookie 并把当前用户挂到上下文，不拦截公开接口 */
app.use('/api/*', async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE_NAME)
  const user = await loadUserFromSessionCookie(c.env.DB, token)
  c.set('currentUser', user)
  await next()
})

app.get('/api/health', (c) => {
  return c.json({ status: 'ok', service: 'englishlearn-worker' })
})

app.route('/api/grammar', grammarRoutes)
app.route('/api/vowels', vowelRoutes)
app.route('/api/consonants', consonantRoutes)
app.route('/api/vocabulary', vocabularyRoutes)
app.route('/api/auth', authRoutes)
app.route('/api/admin', adminRoutes)
app.route('/api/settings', settingsRoutes)
app.route('/api/ai', aiRoutes)
app.route('/api/examples', userExampleRoutes)
app.route('/api/phonetic-words', userPhoneticWordRoutes)

app.notFound((c) => {
  return c.text('接口不存在', 404)
})

app.onError((err, c) => {
  if (err instanceof ApiHttpError) {
    return c.text(err.message, err.status)
  }
  console.error(
    JSON.stringify({
      message: 'unhandled worker error',
      method: c.req.method,
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    }),
  )
  return c.text('服务器内部错误，请稍后重试', 500)
})

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>
