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

const MAX_PHONETIC_WORD_COUNT = 10

const PHONETIC_WORD_SYSTEM_PROMPT = `你是一位英语语音老师，为中文母语的英语学习者推荐包含目标英式（RP/DJ）音标的高频例词。
只输出 JSON 对象，格式为：
{"words":[{"word":"apple","ipa":"/ˈæpl/","zh":"苹果","note":"字母 a 发 /æ/"}]}
要求：
1. 每个单词必须真实、常用，且英式发音中确实包含目标音标。
2. ipa 使用标准 DJ/英式国际音标并带斜杠 /.../。
3. zh 给出简明准确的中文释义。
4. note 用简短中文点出是哪个字母或字母组合发这个音（例如「字母 ea 发 /iː/」「词首 th 发 /θ/」）。
5. 不要与已有例词重复，词性和日常场景尽量多样。
6. 不要输出 JSON 以外的任何内容。`

interface PhoneticMetaRow {
  symbol: string
  label: string
  word: string
  tip: string | null
  examples_json: string
}

interface GeneratedPhoneticWord {
  word: string
  ipa: string
  zh: string
  note: string
}

interface UserPhoneticWordRow {
  id: number
  phonetic_type: string
  slug: string
  word: string
  ipa: string
  zh: string
  note: string
  created_at: string
}

function normalizePhoneticType(value: unknown): 'vowel' | 'consonant' {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (clean !== 'vowel' && clean !== 'consonant') {
    throw new ApiHttpError(400, '音标类型必须是 vowel 或 consonant')
  }
  return clean
}

function buildPhoneticWordPrompt(
  kindLabel: string,
  row: PhoneticMetaRow,
  existingWords: string[],
  wanted: number,
): string {
  const lines = [`目标音标：/${row.symbol}/（${kindLabel} · ${row.label}）`]
  if (row.tip && row.tip.trim()) {
    lines.push(`发音要点：${row.tip}`)
  }
  if (existingWords.length > 0) {
    lines.push(`已有例词（不要重复）：${existingWords.join('、')}`)
  }
  lines.push('', `请再推荐 ${wanted} 个包含 /${row.symbol}/ 的高频英语单词，按约定的 JSON 格式输出。`)
  return lines.join('\n')
}

function parseGeneratedPhoneticWords(
  content: string,
  wanted: number,
  existingWords: string[],
): GeneratedPhoneticWord[] {
  let root: unknown
  try {
    root = JSON.parse(content)
  } catch {
    throw new ApiHttpError(502, 'AI 返回的内容无法解析，请重试')
  }

  const arr = Array.isArray(root)
    ? root
    : root && typeof root === 'object' && Array.isArray((root as { words?: unknown }).words)
      ? (root as { words: unknown[] }).words
      : null

  if (!arr) {
    throw new ApiHttpError(502, 'AI 返回的格式不对，请重试')
  }

  const seen = new Set(existingWords.map((w) => w.trim().toLowerCase()).filter(Boolean))
  const result: GeneratedPhoneticWord[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const word = clip(record.word, 64)
    const ipa = clip(record.ipa, 64)
    const zh = clip(record.zh, 120)
    const note = clip(record.note, 200)
    const key = word.toLowerCase()
    if (!word || !ipa || !zh || seen.has(key)) continue
    seen.add(key)
    result.push({ word, ipa, zh, note })
    if (result.length >= wanted) break
  }

  if (result.length === 0) {
    throw new ApiHttpError(502, 'AI 没有生成有效单词，请重试')
  }
  return result
}

function toUserPhoneticWordView(row: UserPhoneticWordRow) {
  return {
    id: Number(row.id),
    type: row.phonetic_type,
    slug: row.slug,
    word: row.word,
    ipa: row.ipa,
    zh: row.zh,
    note: row.note,
    createdAt: row.created_at,
  }
}

/** POST /api/ai/phonetic-words —— 调用用户自己的 DeepSeek Key 为音标推荐新单词 */
aiRoutes.post('/phonetic-words', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const body = await readJsonBody<{ type?: unknown; slug?: unknown; count?: unknown }>(c)
  const type = normalizePhoneticType(body.type)
  const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
  if (!slug) {
    throw new ApiHttpError(400, '缺少音标标识')
  }

  const { apiKey, baseUrl } = await loadUserAiCredential(c.env, user.id)

  const table = type === 'vowel' ? 'vowels' : 'consonants'
  const kindLabel = type === 'vowel' ? '元音' : '辅音'
  const row = await c.env.DB.prepare(
    `SELECT symbol, label, word, tip, examples_json FROM ${table} WHERE slug = ? LIMIT 1`,
  )
    .bind(slug)
    .first<PhoneticMetaRow>()

  if (!row) {
    throw new ApiHttpError(404, type === 'vowel' ? '元音不存在' : '辅音不存在')
  }

  const examples = safeJsonParse<Array<{ word?: string }>>(row.examples_json, [])
  const existingWords = [
    row.word,
    ...examples.map((ex) => (typeof ex.word === 'string' ? ex.word : '')).filter(Boolean),
  ]

  const rawCount = typeof body.count === 'number' ? Math.trunc(body.count) : 5
  const wanted = Math.min(Math.max(rawCount, 1), MAX_PHONETIC_WORD_COUNT)

  const content = await deepSeekChat({
    apiKey,
    baseUrl,
    systemPrompt: PHONETIC_WORD_SYSTEM_PROMPT,
    userPrompt: buildPhoneticWordPrompt(kindLabel, row, existingWords, wanted),
    maxTokens: 1200,
  })

  return c.json({ words: parseGeneratedPhoneticWords(content, wanted, existingWords) })
})

export const userPhoneticWordRoutes = new Hono<AppContext>()

/** GET /api/phonetic-words?type=vowel&slug=ih —— 查询当前用户在某音标下保存的单词 */
userPhoneticWordRoutes.get('/', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const type = normalizePhoneticType(c.req.query('type'))
  const slug = (c.req.query('slug') ?? '').trim()
  if (!slug) {
    throw new ApiHttpError(400, '缺少音标标识')
  }

  const { results } = await c.env.DB.prepare(
    `SELECT id, phonetic_type, slug, word, ipa, zh, note, created_at
     FROM user_phonetic_words
     WHERE user_id = ? AND phonetic_type = ? AND slug = ?
     ORDER BY created_at ASC`,
  )
    .bind(user.id, type, slug)
    .all<UserPhoneticWordRow>()

  return c.json(results.map(toUserPhoneticWordView))
})

/** POST /api/phonetic-words —— 保存一个 AI 音标单词到个人词本 */
userPhoneticWordRoutes.post('/', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const body = await readJsonBody<{
    type?: unknown
    slug?: unknown
    word?: unknown
    ipa?: unknown
    zh?: unknown
    note?: unknown
  }>(c)

  const type = normalizePhoneticType(body.type)
  const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
  if (!slug) {
    throw new ApiHttpError(400, '缺少音标标识')
  }
  const word = typeof body.word === 'string' ? body.word.trim() : ''
  if (!word) {
    throw new ApiHttpError(400, '单词不能为空')
  }
  const ipa = typeof body.ipa === 'string' ? body.ipa.trim() : ''
  if (!ipa) {
    throw new ApiHttpError(400, '音标不能为空')
  }
  const zh = typeof body.zh === 'string' ? body.zh.trim() : ''
  if (!zh) {
    throw new ApiHttpError(400, '中文释义不能为空')
  }
  const note = typeof body.note === 'string' ? body.note.trim() : ''

  if (word.length > 64 || ipa.length > 64) {
    throw new ApiHttpError(400, '单词或音标太长了（最多 64 字）')
  }
  if (zh.length > 120) {
    throw new ApiHttpError(400, '中文释义太长了（最多 120 字）')
  }
  if (note.length > 200) {
    throw new ApiHttpError(400, '发音提示太长了（最多 200 字）')
  }

  const existing = await c.env.DB.prepare(
    `SELECT id FROM user_phonetic_words
     WHERE user_id = ? AND phonetic_type = ? AND slug = ? AND word = ? COLLATE NOCASE
     LIMIT 1`,
  )
    .bind(user.id, type, slug, word)
    .first<{ id: number }>()

  if (existing) {
    throw new ApiHttpError(409, '这个单词已经保存过了')
  }

  const nowIso = new Date().toISOString()
  const saved = await c.env.DB.prepare(
    `INSERT INTO user_phonetic_words (user_id, phonetic_type, slug, word, ipa, zh, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id, phonetic_type, slug, word, ipa, zh, note, created_at`,
  )
    .bind(user.id, type, slug, word, ipa, zh, note, nowIso)
    .first<UserPhoneticWordRow>()

  if (!saved) {
    throw new ApiHttpError(500, '保存单词失败')
  }

  return c.json(toUserPhoneticWordView(saved))
})

/** DELETE /api/phonetic-words/:id —— 删除本人保存的音标单词 */
userPhoneticWordRoutes.delete('/:id', async (c) => {
  const user = c.get('currentUser')
  if (!user) {
    throw new ApiHttpError(401, '请先登录')
  }

  const id = Number.parseInt(c.req.param('id'), 10)
  if (!Number.isFinite(id)) {
    throw new ApiHttpError(400, '单词 ID 不合法')
  }

  const result = await c.env.DB.prepare(
    'DELETE FROM user_phonetic_words WHERE id = ? AND user_id = ?',
  )
    .bind(id, user.id)
    .run()

  if (!result.meta.changes) {
    throw new ApiHttpError(404, '单词不存在')
  }

  return c.body(null, 204)
})
