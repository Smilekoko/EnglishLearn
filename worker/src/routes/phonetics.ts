import { Hono } from 'hono'
import type { AppContext } from '../env.ts'
import { ApiHttpError, safeJsonParse } from '../lib/http.ts'

interface PhoneticRow {
  symbol: string
  slug: string | null
  kind: string
  label: string
  audio_file: string | null
  mouth_image: string | null
  video_file: string | null
  word: string
  word_ipa: string | null
  tip: string | null
  examples_json: string
}

interface PhoneticWordDto {
  word: string
  ipa: string | null
  zh: string | null
  note: string | null
}

function toDto(row: PhoneticRow) {
  const examples = safeJsonParse<PhoneticWordDto[]>(row.examples_json, []).map((item) => ({
    word: item.word,
    ipa: item.ipa ?? null,
    zh: item.zh ?? null,
    note: item.note ?? null,
  }))
  return {
    symbol: row.symbol,
    slug: row.slug,
    kind: row.kind,
    label: row.label,
    audio: row.audio_file,
    mouthImage: row.mouth_image,
    videoFile: row.video_file,
    word: row.word,
    wordIpa: row.word_ipa,
    tip: row.tip,
    examples,
  }
}

const SELECT_COLS =
  'symbol, slug, kind, label, audio_file, mouth_image, video_file, word, word_ipa, tip, examples_json'

export const vowelRoutes = new Hono<AppContext>()

vowelRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${SELECT_COLS} FROM vowels ORDER BY sort_order ASC`,
  ).all<PhoneticRow>()
  return c.json(results.map(toDto))
})

vowelRoutes.get('/:slug', async (c) => {
  const slug = c.req.param('slug').trim()
  const row = await c.env.DB.prepare(`SELECT ${SELECT_COLS} FROM vowels WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<PhoneticRow>()
  if (!row) {
    throw new ApiHttpError(404, '元音不存在')
  }
  return c.json(toDto(row))
})

export const consonantRoutes = new Hono<AppContext>()

consonantRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${SELECT_COLS} FROM consonants ORDER BY sort_order ASC`,
  ).all<PhoneticRow>()
  return c.json(results.map(toDto))
})

consonantRoutes.get('/:slug', async (c) => {
  const slug = c.req.param('slug').trim()
  const row = await c.env.DB.prepare(`SELECT ${SELECT_COLS} FROM consonants WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<PhoneticRow>()
  if (!row) {
    throw new ApiHttpError(404, '辅音不存在')
  }
  return c.json(toDto(row))
})
