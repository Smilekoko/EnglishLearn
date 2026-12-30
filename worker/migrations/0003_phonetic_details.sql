-- 音标详情页：给 vowels / consonants 增加 slug、mouth_image、video_file，并新增用户保存单词表 user_phonetic_words

ALTER TABLE vowels ADD COLUMN slug TEXT;
ALTER TABLE vowels ADD COLUMN mouth_image TEXT;
ALTER TABLE vowels ADD COLUMN video_file TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_vowels_slug ON vowels (slug);

ALTER TABLE consonants ADD COLUMN slug TEXT;
ALTER TABLE consonants ADD COLUMN mouth_image TEXT;
ALTER TABLE consonants ADD COLUMN video_file TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_consonants_slug ON consonants (slug);

CREATE TABLE IF NOT EXISTS user_phonetic_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  phonetic_type TEXT NOT NULL,
  slug TEXT NOT NULL,
  word TEXT NOT NULL,
  ipa TEXT NOT NULL,
  zh TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, phonetic_type, slug, word COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_user_phonetic_words_lookup
  ON user_phonetic_words (user_id, phonetic_type, slug, created_at);
