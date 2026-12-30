import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  deletePhoneticWord,
  fetchMyPhoneticWords,
  generatePhoneticWords,
  savePhoneticWord,
  type GeneratedPhoneticWord,
  type PhoneticType,
  type UserPhoneticWord,
} from '../api/ai.ts'
import { useAuth } from '../auth/context.ts'
import styles from './AiPhoneticWords.module.css'

interface AiPhoneticWordsProps {
  type: PhoneticType
  slug: string
  symbol: string
  /** 页面上已展示的种子单词（用于提示 AI 已存在） */
  existingWords: string[]
}

function AiPhoneticWords({ type, slug, symbol, existingWords }: AiPhoneticWordsProps) {
  const { user } = useAuth()
  const location = useLocation()

  const [mine, setMine] = useState<UserPhoneticWord[]>([])
  const [generated, setGenerated] = useState<GeneratedPhoneticWord[]>([])
  const [generating, setGenerating] = useState(false)
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [needKey, setNeedKey] = useState(false)

  const loadMine = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const list = await fetchMyPhoneticWords(type, slug, signal)
        if (signal?.aborted) return
        setMine(list)
      } catch {
        // 「我的单词」加载失败不挡生成功能
        if (!signal?.aborted) setMine([])
      }
    },
    [type, slug],
  )

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    // eslint-disable-next-line react/set-state-in-effect
    void loadMine(controller.signal)
    return () => controller.abort()
  }, [user, loadMine])

  if (!user) {
    return (
      <section className={styles.block}>
        <h2 className={styles.blockTitle}>AI 添加更多单词</h2>
        <p className={styles.hint}>
          登录并配置自己的 DeepSeek API Key 后，可以让 AI 针对 /{symbol}/ 推荐更多高频单词，
          觉得有用的可以保存到自己的单词本里（仅本人可见）。
        </p>
        <Link className={styles.primary} to="/login" state={{ from: location.pathname }}>
          去登录
        </Link>
      </section>
    )
  }

  const onGenerate = async () => {
    setGenerating(true)
    setError(null)
    setNotice(null)
    setNeedKey(false)
    try {
      const result = await generatePhoneticWords(type, slug, 5)
      setGenerated(result.words)
    } catch (err) {
      const message = err instanceof Error ? err.message : '生成失败'
      setError(message)
      if (message.includes('API Key') || message.includes('设置页')) {
        setNeedKey(true)
      }
    } finally {
      setGenerating(false)
    }
  }

  const onSave = async (index: number) => {
    const item = generated[index]
    if (!item) return
    setSavingIndex(index)
    setError(null)
    setNotice(null)
    try {
      const saved = await savePhoneticWord({
        type,
        slug,
        word: item.word,
        ipa: item.ipa,
        zh: item.zh,
        note: item.note,
      })
      setMine((prev) => [...prev, saved])
      setNotice(`已将 ${item.word} 保存到「我的单词」`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  const onDelete = async (id: number) => {
    setError(null)
    setNotice(null)
    try {
      await deletePhoneticWord(id)
      setMine((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  const isSaved = (word: string) =>
    mine.some((saved) => saved.word.toLowerCase() === word.toLowerCase())

  const isInSeed = (word: string) =>
    existingWords.some((item) => item.toLowerCase() === word.toLowerCase())

  return (
    <section className={styles.block}>
      <div className={styles.head}>
        <h2 className={styles.blockTitle}>AI 添加更多单词</h2>
        <button type="button" className={styles.primary} onClick={onGenerate} disabled={generating}>
          {generating ? '生成中…' : '生成 5 个新单词'}
        </button>
      </div>
      <p className={styles.hint}>
        使用你自己在设置里配置的 DeepSeek Key，按 /{symbol}/ 推荐常用例词。生成结果不会自动保存，
        点每个单词的「保存」才会写进你的个人词本。
      </p>

      {error && (
        <p className={styles.error}>
          {error}
          {needKey && (
            <>
              {' '}
              <Link to="/settings">去设置页配置</Link>
            </>
          )}
        </p>
      )}
      {notice && <p className={styles.notice}>{notice}</p>}

      {generated.length > 0 && (
        <ul className={styles.grid}>
          {generated.map((item, index) => {
            const saved = isSaved(item.word)
            const duplicate = isInSeed(item.word)
            return (
              <li key={`${item.word}-${index}`} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.word}>{item.word}</span>
                  <span className={styles.ipa}>{item.ipa}</span>
                </div>
                <p className={styles.zh}>{item.zh}</p>
                {item.note && <p className={styles.note}>{item.note}</p>}
                <div className={styles.actions}>
                  {saved ? (
                    <span className={styles.savedTag}>已保存</span>
                  ) : duplicate ? (
                    <span className={styles.mutedTag}>已在基础词表</span>
                  ) : (
                    <button
                      type="button"
                      className={styles.save}
                      onClick={() => onSave(index)}
                      disabled={savingIndex === index}
                    >
                      {savingIndex === index ? '保存中…' : '保存'}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className={styles.mine}>
        <h3 className={styles.mineTitle}>我的保存单词（{mine.length}）</h3>
        {mine.length === 0 ? (
          <p className={styles.hint}>还没有为 /{symbol}/ 保存的单词。</p>
        ) : (
          <ul className={styles.grid}>
            {mine.map((item) => (
              <li key={item.id} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.word}>{item.word}</span>
                  <span className={styles.ipa}>{item.ipa}</span>
                </div>
                <p className={styles.zh}>{item.zh}</p>
                {item.note && <p className={styles.note}>{item.note}</p>}
                <div className={styles.actions}>
                  <button type="button" className={styles.delete} onClick={() => onDelete(item.id)}>
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export default AiPhoneticWords
