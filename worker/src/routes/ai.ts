import { Hono } from 'hono'
import type { AppContext } from '../env.ts'
import { deepSeekChat } from '../lib/deepseek.ts'
import { ApiHttpError, readJsonBody, safeJsonParse } from '../lib/http.ts'
import { loadUserAiCredential } from './settings.ts'

const MAX_GENERATE_COUNT = 5

const SYSTEM_PROMPT = `你是一位英语语法老师，为中文母语的英语学习者编写例句。
只输出 JSON 对象，格式为：
{"examples":[{"en":"英文句子","zh":"中文翻译","note":"用一句中文说明这句如何体现所讲的语法点"}]}
要求：
1. 英文句子地道自然，长度 8~20 个单词，难度与学习者水平匹配。
2. 中文翻译准确，不要直译腔。
3. note 具体指出句子里的结构（例如「that 引导的定语从句修饰 the book」），不要空泛。
4. 例句之间人称、时态、语境要有变化，不要与已给出的例句重复。
5. 不要输出 JSON 以外的任何内容。`

interface GrammarSectionRow {
  id: string
  title: string
  en: string
  summary: string
  points_json: string
  examples_json: string
}

interface GeneratedExample {
  en: string
  zh: string
  note: string
}

interface UserExampleRow {
  id: number
  section_id: string
  en: string
  zh: string
  note: string
  created_at: string
}

function clip(value: unknown, max: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

function buildPrompt(section: GrammarSectionRow, wanted: number): string {
  const lines: string[] = []
  const titleLine =
    section.en && section.en.trim()
      ? `语法点：${section.title}（${section.en}）`
      : `语法点：${section.title}`
  lines.push(titleLine)

  if (section.summary && section.summary.trim()) {
    lines.push(`讲解：${section.summary}`)
  }

  const points = safeJsonParse<string[]>(section.points_json, [])
  if (points.length > 0) {
    lines.push('规则要点：')
    for (const point of points.slice(0, 6)) {
      lines.push(`- ${point}`)
    }
  }

  const examples = safeJsonParse<Array<{ en?: string }>>(section.examples_json, [])
  if (examples.length > 0) {
    lines.push('已有例句（不要重复）：')
    for (const ex of examples.slice(0, 4)) {
      if (ex.en) lines.push(`- ${ex.en}`)
    }
  }

  lines.push('', `请再写 ${wanted} 个全新的例句，按约定的 JSON 格式输出。`)
  return lines.join('\n')
}

function parseGeneratedExamples(content: string, wanted: number): GeneratedExample[] {
  let root: unknown
  try {
    root = JSON.parse(content)
  } catch {
    throw new ApiHttpError(502, 'AI 返回的内容无法解析，请重试')
  }

  const arr = Array.isArray(root)
    ? root
    : root && typeof root === 'object' && Array.isArray((root as { examples?: unknown }).examples)
      ? (root as { examples: unknown[] }).examples
      : null

  if (!arr) {
    throw new ApiHttpError(502, 'AI 返回的格式不对，请重试')
  }

  const seen = new Set<string>()
  const result: GeneratedExample[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const en = clip(record.en, 300)
    const zh = clip(record.zh, 300)
    const note = clip(record.note, 300)
    if (!en || !zh || seen.has(en)) continue
    seen.add(en)
    result.push({ en, zh, note })
    if (result.length >= wanted) break
  }

  if (result.length === 0) {
    throw new ApiHttpError(502, 'AI 没有生成有效例句，请重试')
  }
  return result
}

function toUserExampleView(row: UserExampleRow) {
  return {
    id: Number(row.id),
    sectionId: row.section_id,
    en: row.en,
    zh: row.zh,
    note: row.note,
    createdAt: row.created_at,
  }
}

export const aiRoutes = new Hono<AppContext>()

/** POST /api/ai/examples —— 调用用户自己的 DeepSeek Key 生成语法例句 */
aiRoutes.post('/examples', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const body = await readJsonBody<{ sectionId?: unknown; count?: unknown }>(c)
  const sectionId = typeof body.sectionId === 'string' ? body.sectionId.trim() : ''
  if (!sectionId) {
    throw new ApiHttpError(400, '缺少语法条目 id')
  }

  const { apiKey, baseUrl } = await loadUserAiCredential(c.env, user.id)

  const section = await c.env.DB.prepare(
    'SELECT id, title, en, summary, points_json, examples_json FROM grammar_sections WHERE id = ?',
  )
    .bind(sectionId)
    .first<GrammarSectionRow>()

  if (!section) {
    throw new ApiHttpError(404, '语法条目不存在')
  }

  const rawCount = typeof body.count === 'number' ? Math.trunc(body.count) : 3
  const wanted = Math.min(Math.max(rawCount, 1), MAX_GENERATE_COUNT)

  const content = await deepSeekChat({
    apiKey,
    baseUrl,
    systemPrompt: SYSTEM_PROMPT,
    userPrompt: buildPrompt(section, wanted),
    maxTokens: 1200,
  })

  return c.json({ examples: parseGeneratedExamples(content, wanted) })
})

export const userExampleRoutes = new Hono<AppContext>()

/** GET /api/examples?sectionId=xxx —— 查询当前用户在某语法条下保存的例句 */
userExampleRoutes.get('/', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const sectionId = (c.req.query('sectionId') ?? '').trim()
  if (!sectionId) {
    throw new ApiHttpError(400, '缺少语法条目 id')
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, section_id, en, zh, note, created_at
     FROM user_examples
     WHERE user_id = ? AND section_id = ?
     ORDER BY created_at ASC`,
  )
    .bind(user.id, sectionId)
    .all<UserExampleRow>()

  return c.json(results.map(toUserExampleView))
})

/** POST /api/examples —— 保存一条 AI 例句到「我的例句」 */
userExampleRoutes.post('/', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const body = await readJsonBody<{
    sectionId?: unknown
    en?: unknown
    zh?: unknown
    note?: unknown
  }>(c)

  const sectionId = typeof body.sectionId === 'string' ? body.sectionId.trim() : ''
  if (!sectionId) {
    throw new ApiHttpError(400, '缺少语法条目 id')
  }
  const en = typeof body.en === 'string' ? body.en.trim() : ''
  if (!en) {
    throw new ApiHttpError(400, '英文例句不能为空')
  }
  const zh = typeof body.zh === 'string' ? body.zh.trim() : ''
  if (!zh) {
    throw new ApiHttpError(400, '中文翻译不能为空')
  }
  const note = typeof body.note === 'string' ? body.note.trim() : ''

  if (en.length > 300 || zh.length > 300 || note.length > 300) {
    throw new ApiHttpError(400, '例句太长了（每项最多 300 字）')
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM user_examples WHERE user_id = ? AND section_id = ? AND en = ? LIMIT 1',
  )
    .bind(user.id, sectionId, en)
    .first<{ id: number }>()

  if (existing) {
    throw new ApiHttpError(409, '这句已经保存过了')
  }

  const nowIso = new Date().toISOString()
  const saved = await c.env.DB.prepare(
    `INSERT INTO user_examples (user_id, section_id, en, zh, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     RETURNING id, section_id, en, zh, note, created_at`,
  )
    .bind(user.id, sectionId, en, zh, note, nowIso)
    .first<UserExampleRow>()

  if (!saved) {
    throw new ApiHttpError(500, '保存例句失败')
  }

  return c.json(toUserExampleView(saved))
})

/** DELETE /api/examples/:id —— 删除本人保存的例句 */
userExampleRoutes.delete('/:id', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const id = Number.parseInt(c.req.param('id'), 10)
  if (!Number.isFinite(id)) {
    throw new ApiHttpError(400, '例句 ID 不合法')
  }

  const result = await c.env.DB.prepare(
    'DELETE FROM user_examples WHERE id = ? AND user_id = ?',
  )
    .bind(id, user.id)
    .run()

  if (!result.meta.changes) {
    throw new ApiHttpError(404, '例句不存在')
  }

  return c.body(null, 204)
})
