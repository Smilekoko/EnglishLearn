/**
 * 读取 server/src/main/resources/seed/*.json，生成紧凑且幂等的 Cloudflare D1 SQL。
 *
 * 用法：
 *   node scripts/generate-seed.mjs --out .wrangler/seed.sql
 *
 * 约定与 server/ DataSeeder.java 完全一致：
 * - 元音、辅音、语法目录：按主键 upsert（覆盖更新）
 * - 语法条目、词库系列与词条：按主键 / 唯一索引增量插入（INSERT OR IGNORE，不覆盖已有记录）
 * - 词库相关语法元数据：每次同步刷新
 * - 不输出 BEGIN/COMMIT，兼容 wrangler d1 execute --remote
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const workerDir = path.resolve(__dirname, '..')
const seedDir = path.resolve(workerDir, '../server/src/main/resources/seed')

const outArgIndex = process.argv.indexOf('--out')
const outRelative = outArgIndex >= 0 ? process.argv[outArgIndex + 1] : '.wrangler/seed.sql'
const outPath = path.resolve(workerDir, outRelative)

function readJson(fileName) {
  return JSON.parse(fs.readFileSync(path.join(seedDir, fileName), 'utf8'))
}

function q(value) {
  if (value === null || value === undefined) return 'NULL'
  if (typeof value === 'number') return String(value)
  return `'${String(value).replace(/'/g, "''")}'`
}

const stmts = [
  '-- 由 worker/scripts/generate-seed.mjs 自动生成，数据来源：server/src/main/resources/seed/*.json',
]

// 1. 元音（upsert）
const vowels = readJson('vowels.json')
if (vowels.length > 0) {
  const rows = vowels.map(
    (item) =>
      `(${[
        q(item.symbol),
        q(item.slug ?? null),
        q(item.kind),
        q(item.label),
        q(item.word),
        q(item.wordIpa ?? null),
        q(item.audioFile ?? null),
        q(item.mouthImage ?? null),
        q(item.videoFile ?? null),
        q(item.tip ?? null),
        q(item.sortOrder),
        q(
          JSON.stringify(
            (item.examples ?? []).map((e) => ({
              word: e.word,
              ipa: e.ipa ?? null,
              zh: e.zh ?? null,
              note: e.note ?? null,
            })),
          ),
        ),
      ].join(', ')})`,
  )
  stmts.push(
    `INSERT OR REPLACE INTO vowels (symbol, slug, kind, label, word, word_ipa, audio_file, mouth_image, video_file, tip, sort_order, examples_json) VALUES ${rows.join(', ')};`,
  )
}

// 2. 辅音（upsert）
const consonants = readJson('consonants.json')
if (consonants.length > 0) {
  const rows = consonants.map(
    (item) =>
      `(${[
        q(item.symbol),
        q(item.slug ?? null),
        q(item.kind),
        q(item.label),
        q(item.word),
        q(item.wordIpa ?? null),
        q(item.audioFile ?? null),
        q(item.mouthImage ?? null),
        q(item.videoFile ?? null),
        q(item.tip ?? null),
        q(item.sortOrder),
        q(
          JSON.stringify(
            (item.examples ?? []).map((e) => ({
              word: e.word,
              ipa: e.ipa ?? null,
              zh: e.zh ?? null,
              note: e.note ?? null,
            })),
          ),
        ),
      ].join(', ')})`,
  )
  stmts.push(
    `INSERT OR REPLACE INTO consonants (symbol, slug, kind, label, word, word_ipa, audio_file, mouth_image, video_file, tip, sort_order, examples_json) VALUES ${rows.join(', ')};`,
  )
}

// 3. 语法大类与主题目录（upsert）
const categories = readJson('grammar-categories.json')
if (categories.length > 0) {
  const rows = categories.map(
    (item) =>
      `(${[q(item.id), q(item.title), q(item.en), q(item.description ?? null), q(item.sortOrder)].join(', ')})`,
  )
  stmts.push(
    `INSERT OR REPLACE INTO grammar_categories (id, title, en, description, sort_order) VALUES ${rows.join(', ')};`,
  )
}

const topics = readJson('grammar-topics.json')
if (topics.length > 0) {
  const rows = topics.map(
    (item) =>
      `(${[
        q(item.id),
        q(item.category),
        q(item.title),
        q(item.en),
        q(item.cardText ?? null),
        q(item.lead ?? null),
        q(item.sortOrder),
      ].join(', ')})`,
  )
  stmts.push(
    `INSERT OR REPLACE INTO grammar_topics (id, category, title, en, card_text, lead_text, sort_order) VALUES ${rows.join(', ')};`,
  )
}

// 4. 语法条目（每 15 条一批，按 id 增量插入）
const grammarSections = readJson('grammar.json')
for (let i = 0; i < grammarSections.length; i += 15) {
  const rows = grammarSections.slice(i, i + 15).map(
    (item) =>
      `(${[
        q(item.id),
        q(item.topic),
        q(item.title),
        q(item.en),
        q(item.level),
        q(item.summary),
        q(item.sortOrder),
        q(JSON.stringify(item.points ?? [])),
        q(
          JSON.stringify(
            (item.examples ?? []).map((e) => ({ en: e.en, zh: e.zh, note: e.note ?? null })),
          ),
        ),
      ].join(', ')})`,
  )
  stmts.push(
    `INSERT OR IGNORE INTO grammar_sections (id, topic, title, en, level, summary, sort_order, points_json, examples_json) VALUES ${rows.join(', ')};`,
  )
}

// 5. 词库系列、词条（增量插入）与相关语法（每次刷新）
const vocabSeries = readJson('vocabulary.json')
if (vocabSeries.length > 0) {
  const seriesRows = vocabSeries.map(
    (s) =>
      `(${[q(s.id), q(s.title), q(s.en), q(s.summary), q(s.sortOrder), q((s.words ?? []).length)].join(', ')})`,
  )
  stmts.push(
    `INSERT OR IGNORE INTO vocab_series (id, title, en, summary, sort_order, word_count) VALUES ${seriesRows.join(', ')};`,
  )

  const wordRows = []
  const relatedRows = []
  for (const s of vocabSeries) {
    ;(s.words ?? []).forEach((w, idx) => {
      wordRows.push(
        `(${[q(s.id), q(w.category), q(w.en), q(w.zh), q(w.note ?? ''), q(idx + 1)].join(', ')})`,
      )
    })
    ;(s.related ?? []).forEach((r, idx) => {
      relatedRows.push(
        `(${[q(s.id), q(r.topic), q(r.category), q(r.title), q(r.reason ?? null), q(idx + 1)].join(', ')})`,
      )
    })
  }

  for (let i = 0; i < wordRows.length; i += 100) {
    stmts.push(
      `INSERT OR IGNORE INTO vocab_words (series_id, category, en, zh, note, sort_order) VALUES ${wordRows.slice(i, i + 100).join(', ')};`,
    )
  }

  stmts.push('DELETE FROM vocab_related;')
  if (relatedRows.length > 0) {
    stmts.push(
      `INSERT INTO vocab_related (series_id, topic, category, title, reason, sort_order) VALUES ${relatedRows.join(', ')};`,
    )
  }
}

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, `${stmts.join('\n')}\n`, 'utf8')
console.log(
  `已生成 ${path.relative(workerDir, outPath)}（${stmts.length - 1} 条 SQL）：` +
    `元音 ${vowels.length}、辅音 ${consonants.length}、语法大类 ${categories.length}、` +
    `语法主题 ${topics.length}、语法条目 ${grammarSections.length}、词库系列 ${vocabSeries.length}`,
)
