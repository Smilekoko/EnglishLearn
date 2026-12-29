-- EnglishLearn D1 (SQLite) 初始化表结构
-- 对应 server/ 的 MySQL 实体，并增加 bili_qr_sessions 以便无状态 Worker 跨实例轮询 B 站扫码登录。

-- 1. 音标：元音与辅音
CREATE TABLE IF NOT EXISTS vowels (
  symbol TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  word TEXT NOT NULL,
  word_ipa TEXT,
  audio_file TEXT,
  tip TEXT,
  sort_order INTEGER NOT NULL,
  examples_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS consonants (
  symbol TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  word TEXT NOT NULL,
  word_ipa TEXT,
  audio_file TEXT,
  tip TEXT,
  sort_order INTEGER NOT NULL,
  examples_json TEXT NOT NULL DEFAULT '[]'
);

-- 2. 语法目录与语法条目
CREATE TABLE IF NOT EXISTS grammar_categories (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  en TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS grammar_topics (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  en TEXT NOT NULL,
  card_text TEXT,
  lead_text TEXT,
  sort_order INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_grammar_topics_category ON grammar_topics (category, sort_order);

CREATE TABLE IF NOT EXISTS grammar_sections (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  en TEXT NOT NULL,
  level TEXT NOT NULL,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  points_json TEXT NOT NULL DEFAULT '[]',
  examples_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_grammar_sections_topic ON grammar_sections (topic, sort_order);

-- 3. 词库系列、词条与关联语法
CREATE TABLE IF NOT EXISTS vocab_series (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  en TEXT NOT NULL,
  summary TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  word_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vocab_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id TEXT NOT NULL,
  category TEXT NOT NULL,
  en TEXT NOT NULL,
  zh TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vocab_words_series ON vocab_words (series_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vocab_words_unique ON vocab_words (series_id, sort_order);

CREATE TABLE IF NOT EXISTS vocab_related (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  reason TEXT,
  sort_order INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vocab_related_series ON vocab_related (series_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_vocab_related_topic ON vocab_related (topic);

-- 4. 用户、第三方身份、登录会话与扫码临时态
CREATE TABLE IF NOT EXISTS app_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_identities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  UNIQUE (provider, subject)
);

CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities (user_id, provider);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS bili_qr_sessions (
  qr_key TEXT PRIMARY KEY,
  cookies_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bili_qr_sessions_expires ON bili_qr_sessions (expires_at);

-- 5. 用户 AI 凭据（密文存储）与保存的例句
CREATE TABLE IF NOT EXISTS user_ai_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL,
  encrypted_key TEXT NOT NULL,
  key_hint TEXT NOT NULL DEFAULT '',
  base_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, provider)
);

CREATE TABLE IF NOT EXISTS user_examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  section_id TEXT NOT NULL,
  en TEXT NOT NULL,
  zh TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, section_id, en)
);

CREATE INDEX IF NOT EXISTS idx_user_examples_user_section
  ON user_examples (user_id, section_id, created_at);
