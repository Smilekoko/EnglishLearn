import { Hono } from 'hono'
import type { AppContext } from '../env.ts'
import { ApiHttpError } from '../lib/http.ts'

interface VocabSeriesRow {
  id: string
  title: string
  en: string
  summary: string
  word_count: number
}

interface VocabWordRow {
  category: string
  en: string
  zh: string
  note: string
}

interface VocabRelatedRow {
  topic: string
  category: string
  title: string
  reason: string | null
}

function toSummary(row: VocabSeriesRow) {
  return {
    id: row.id,
    title: row.title,
    en: row.en,
    summary: row.summary,
    wordCount: Number(row.word_count) || 0,
  }
}

export const vocabularyRoutes = new Hono<AppContext>()

/** GET /api/vocabulary/series —— 所有词库系列 */
vocabularyRoutes.get('/series', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT id, title, en, summary, word_count FROM vocab_series ORDER BY sort_order ASC',
  ).all<VocabSeriesRow>()
  return c.json(results.map(toSummary))
})

/** GET /api/vocabulary/series/:id —— 某个系列的词条（按分类分组）与关联语法 */
vocabularyRoutes.get('/series/:id', async (c) => {
  const id = c.req.param('id')

  const [seriesRes, wordsRes, relatedRes] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, title, en, summary, word_count FROM vocab_series WHERE id = ?').bind(
      id,
    ),
    c.env.DB.prepare(
      'SELECT category, en, zh, note FROM vocab_words WHERE series_id = ? ORDER BY sort_order ASC',
    ).bind(id),
    c.env.DB.prepare(
      'SELECT topic, category, title, reason FROM vocab_related WHERE series_id = ? ORDER BY sort_order ASC',
    ).bind(id),
  ])

  const series = (seriesRes.results?.[0] ?? null) as VocabSeriesRow | null
  if (!series) {
    throw new ApiHttpError(404, `词库系列不存在: ${id}`)
  }

  const words = (wordsRes.results ?? []) as VocabWordRow[]
  const related = (relatedRes.results ?? []) as VocabRelatedRow[]

  const grouped = new Map<string, Array<{ en: string; zh: string; note: string }>>()
  for (const w of words) {
    const list = grouped.get(w.category) ?? []
    list.push({ en: w.en, zh: w.zh, note: w.note })
    grouped.set(w.category, list)
  }

  const categories = Array.from(grouped.entries()).map(([category, items]) => ({
    category,
    words: items,
  }))

  return c.json({
    id: series.id,
    title: series.title,
    en: series.en,
    summary: series.summary,
    wordCount: words.length,
    categories,
    related: related.map((r) => ({
      topic: r.topic,
      category: r.category,
      title: r.title,
      reason: r.reason,
    })),
  })
})

/** GET /api/vocabulary/related?topic=xxx —— 反查关联了某个语法主题的词库系列 */
vocabularyRoutes.get('/related', async (c) => {
  const topic = (c.req.query('topic') ?? '').trim()
  if (!topic) {
    return c.json([])
  }

  const { results } = await c.env.DB.prepare(
    `SELECT DISTINCT s.id, s.title, s.en, s.summary, s.word_count, s.sort_order
     FROM vocab_series s
     INNER JOIN vocab_related r ON r.series_id = s.id
     WHERE r.topic = ?
     ORDER BY s.sort_order ASC`,
  )
    .bind(topic)
    .all<VocabSeriesRow>()

  return c.json(results.map(toSummary))
})
