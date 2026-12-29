import { Hono } from 'hono'
import type { AppContext } from '../env.ts'
import { ApiHttpError, safeJsonParse } from '../lib/http.ts'

interface GrammarSectionRow {
  id: string
  topic: string
  title: string
  en: string
  level: string
  summary: string
  points_json: string
  examples_json: string
}

interface GrammarExampleDto {
  en: string
  zh: string
  note: string | null
}

function toGrammarDto(row: GrammarSectionRow) {
  return {
    id: row.id,
    topic: row.topic,
    title: row.title,
    en: row.en,
    level: row.level,
    summary: row.summary,
    points: safeJsonParse<string[]>(row.points_json, []),
    examples: safeJsonParse<GrammarExampleDto[]>(row.examples_json, []),
  }
}

export const grammarRoutes = new Hono<AppContext>()

/** GET /api/grammar?topic=xxx —— 不传 topic 返回全部；传了按主题过滤 */
grammarRoutes.get('/', async (c) => {
  const topic = (c.req.query('topic') ?? '').trim()
  const stmt = topic
    ? c.env.DB.prepare(
        'SELECT id, topic, title, en, level, summary, points_json, examples_json FROM grammar_sections WHERE topic = ? ORDER BY sort_order ASC',
      ).bind(topic)
    : c.env.DB.prepare(
        'SELECT id, topic, title, en, level, summary, points_json, examples_json FROM grammar_sections ORDER BY sort_order ASC',
      )

  const { results } = await stmt.all<GrammarSectionRow>()
  return c.json(results.map(toGrammarDto))
})

/** GET /api/grammar/topics —— 语法目录：大类、主题、每个主题的节数 */
grammarRoutes.get('/topics', async (c) => {
  const [catRes, topicRes, countRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      'SELECT id, title, en, description FROM grammar_categories ORDER BY sort_order ASC',
    ),
    c.env.DB.prepare(
      'SELECT id, category, title, en, card_text, lead_text FROM grammar_topics ORDER BY sort_order ASC',
    ),
    c.env.DB.prepare('SELECT topic, COUNT(*) AS cnt FROM grammar_sections GROUP BY topic'),
  ])

  const categories = (catRes.results ?? []) as Array<{
    id: string
    title: string
    en: string
    description: string | null
  }>
  const topics = (topicRes.results ?? []) as Array<{
    id: string
    category: string
    title: string
    en: string
    card_text: string | null
    lead_text: string | null
  }>
  const countRows = (countRes.results ?? []) as Array<{ topic: string; cnt: number }>

  const countMap = new Map<string, number>()
  for (const row of countRows) {
    countMap.set(row.topic, Number(row.cnt) || 0)
  }

  return c.json(
    categories.map((cat) => ({
      key: cat.id,
      title: cat.title,
      en: cat.en,
      description: cat.description,
      topics: topics
        .filter((t) => t.category === cat.id)
        .map((t) => ({
          key: t.id,
          title: t.title,
          en: t.en,
          cardText: t.card_text,
          lead: t.lead_text,
          sectionCount: countMap.get(t.id) ?? 0,
        })),
    })),
  )
})

/** GET /api/grammar/:id —— 单条语法详情 */
grammarRoutes.get('/:id', async (c) => {
  const id = c.req.param('id')
  const row = await c.env.DB.prepare(
    'SELECT id, topic, title, en, level, summary, points_json, examples_json FROM grammar_sections WHERE id = ?',
  )
    .bind(id)
    .first<GrammarSectionRow>()

  if (!row) {
    throw new ApiHttpError(404, `语法主题不存在: ${id}`)
  }
  return c.json(toGrammarDto(row))
})
