import { Hono } from 'hono'
import type { AppContext } from '../env.ts'
import { safeJsonParse } from '../lib/http.ts'

interface PhoneticRow {
  symbol: string
  kind: string
  label: string
  audio_file: string | null
  word: string
  word_ipa: string | null
  tip: string | null
  examples_json: string
}

interface PhoneticWordDto {
  word: string
  ipa: string | null
}

function toDto(row: PhoneticRow) {
  return {
    symbol: row.symbol,
    kind: row.kind,
    label: row.label,
    audio: row.audio_file,
    word: row.word,
    wordIpa: row.word_ipa,
    tip: row.tip,
    examples: safeJsonParse<PhoneticWordDto[]>(row.examples_json, []),
  }
}

export const vowelRoutes = new Hono<AppContext>()

vowelRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT symbol, kind, label, audio_file, word, word_ipa, tip, examples_json FROM vowels ORDER BY sort_order ASC',
  ).all<PhoneticRow>()
  return c.json(results.map(toDto))
})

export const consonantRoutes = new Hono<AppContext>()

consonantRoutes.get('/', async (c) => {
  const { results } = await c.env.DB.prepare(
    'SELECT symbol, kind, label, audio_file, word, word_ipa, tip, examples_json FROM consonants ORDER BY sort_order ASC',
  ).all<PhoneticRow>()
  return c.json(results.map(toDto))
})
