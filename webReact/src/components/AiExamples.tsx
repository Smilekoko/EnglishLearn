import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  deleteExample,
  fetchMyExamples,
  generateExamples,
  saveExample,
  type GeneratedExample,
  type UserExample,
} from '../api/ai.ts'
import type { GrammarSection } from '../api/grammar.ts'
import { useAuth } from '../auth/context.ts'
import styles from './AiExamples.module.css'

function AiExamples({ section }: { section: GrammarSection }) {
  const { user } = useAuth()
  const location = useLocation()

  const [mine, setMine] = useState<UserExample[]>([])
  const [generated, setGenerated] = useState<GeneratedExample[]>([])
  const [generating, setGenerating] = useState(false)
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [needKey, setNeedKey] = useState(false)

  const loadMine = useCallback(
    async (sectionId: string, signal?: AbortSignal) => {
      try {
        const list = await fetchMyExamples(sectionId, signal)
        if (signal?.aborted) return
        setMine(list)
      } catch {
        // 「我的例句」加载失败不挡生成功能
        if (!signal?.aborted) setMine([])
      }
    },
    [],
  )

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    // 数据在 await 之后才落地，不会在渲染期同步触发重渲染
    // eslint-disable-next-line react/set-state-in-effect
    void loadMine(section.id, controller.signal)
    return () => controller.abort()
  }, [user, section.id, loadMine])

  if (!user) {
    return (
      <section className={styles.block}>
        <h3 className={styles.blockTitle}>AI 探索新例句</h3>
        <p className={styles.hint}>
          登录并配置自己的 DeepSeek API Key 后，可以让 AI 针对这个语法点写一些新例句，
          觉得有用的可以保存到自己的词句本里。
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
      const result = await generateExamples(section.id, 3)
      setGenerated(result.examples)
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
      const saved = await saveExample({
        sectionId: section.id,
        en: item.en,
        zh: item.zh,
        note: item.note,
      })
      setMine((prev) => [...prev, saved])
      setNotice('已保存到「我的例句」')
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
      await deleteExample(id)
      setMine((prev) => prev.filter((item) => item.id !== id))
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  const isSaved = (item: GeneratedExample) => mine.some((saved) => saved.en === item.en)

  return (
    <section className={styles.block}>
      <div className={styles.head}>
        <h3 className={styles.blockTitle}>AI 探索新例句</h3>
        <button type="button" className={styles.primary} onClick={onGenerate} disabled={generating}>
          {generating ? '生成中…' : '生成 3 个新例句'}
        </button>
      </div>
      <p className={styles.hint}>
        使用你自己在设置里配置的 DeepSeek Key，按这个语法点造句。生成结果不会自动保存，
        点每句的「保存」才会写进你的例句本。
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
        <ol className={styles.list}>
          {generated.map((item, index) => {
            const saved = isSaved(item)
            return (
              <li key={`${item.en}-${index}`} className={styles.item}>
                <p className={styles.itemEn}>{item.en}</p>
                <p className={styles.itemZh}>{item.zh}</p>
                {item.note && <p className={styles.itemNote}>{item.note}</p>}
                <div className={styles.itemActions}>
                  {saved ? (
                    <span className={styles.savedTag}>已保存</span>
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
        </ol>
      )}

      <div className={styles.mine}>
        <h4 className={styles.mineTitle}>我的例句（{mine.length}）</h4>
        {mine.length === 0 ? (
          <p className={styles.hint}>还没有保存的例句。</p>
        ) : (
          <ul className={styles.list}>
            {mine.map((item) => (
              <li key={item.id} className={styles.item}>
                <p className={styles.itemEn}>{item.en}</p>
                <p className={styles.itemZh}>{item.zh}</p>
                {item.note && <p className={styles.itemNote}>{item.note}</p>}
                <div className={styles.itemActions}>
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

export default AiExamples
