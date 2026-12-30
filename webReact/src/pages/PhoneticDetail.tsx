import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import page from './Page.module.css'
import { fetchVowel, fetchVowels } from '../api/vowels.ts'
import { fetchConsonant, fetchConsonants } from '../api/consonants.ts'
import type { PhoneticType } from '../api/ai.ts'
import PhoneticMedia from '../components/PhoneticMedia.tsx'
import AiPhoneticWords from '../components/AiPhoneticWords.tsx'
import styles from './PhoneticDetail.module.css'

const AUDIO_BASE = `${import.meta.env.BASE_URL}audio/`

interface PhoneticWordItem {
  word: string
  ipa: string | null
  zh: string | null
  note: string | null
}

interface PhoneticDetailData {
  symbol: string
  slug: string
  label: string
  audio: string | null
  mouthImage: string | null
  videoFile: string | null
  word: string
  wordIpa: string | null
  tip: string | null
  examples: PhoneticWordItem[]
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true">
      <path d="M3.6 2.1v7.8L10 6z" fill="currentColor" />
    </svg>
  )
}

function StopIcon() {
  return (
    <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true">
      <rect x="3" y="3" width="6" height="6" rx="1.2" fill="currentColor" />
    </svg>
  )
}

/** 复用的 <audio> 播放器，与元音列表页保持一致 */
function createPlayer() {
  const audio = new Audio()
  return {
    play(src: string, onStop: () => void) {
      audio.pause()
      audio.src = src
      audio.currentTime = 0
      audio.onended = onStop
      audio.onerror = onStop
      return audio.play()
    },
    stop() {
      audio.pause()
      audio.currentTime = 0
    },
  }
}

function useAudioButton(audioFile: string | null) {
  const [player] = useState(createPlayer)
  const tokenRef = useRef(0)
  const [playing, setPlaying] = useState(false)

  useEffect(
    () => () => {
      tokenRef.current += 1
      player.stop()
    },
    [player],
  )

  const toggle = () => {
    if (!audioFile) return
    if (playing) {
      tokenRef.current += 1
      player.stop()
      setPlaying(false)
      return
    }

    const token = ++tokenRef.current
    setPlaying(true)
    const clearIfCurrent = () => {
      if (tokenRef.current === token) setPlaying(false)
    }
    player.play(`${AUDIO_BASE}${audioFile}`, clearIfCurrent).catch(clearIfCurrent)
  }

  return { playing, toggle }
}

function PhoneticDetailContent({ type, slug }: { type: PhoneticType; slug: string }) {
  const [item, setItem] = useState<PhoneticDetailData | null>(null)
  const [siblings, setSiblings] = useState<Array<{ slug: string; symbol: string }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const isVowel = type === 'vowel'
  const listPath = isVowel ? '/phonetics/vowels' : '/phonetics/consonants'
  const listTitle = isVowel ? '元音' : '辅音'

  useEffect(() => {
    const controller = new AbortController()

    const detailRequest = isVowel
      ? fetchVowel(slug, controller.signal)
      : fetchConsonant(slug, controller.signal)

    detailRequest
      .then((data) => {
        if (controller.signal.aborted) return
        setItem(data)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : '加载失败')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    const listRequest = isVowel ? fetchVowels(controller.signal) : fetchConsonants(controller.signal)
    listRequest
      .then((list) => {
        if (controller.signal.aborted) return
        setSiblings(list.map((entry) => ({ slug: entry.slug, symbol: entry.symbol })))
      })
      .catch(() => undefined)

    return () => controller.abort()
  }, [isVowel, slug, reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((key) => key + 1)
  }

  const { playing, toggle } = useAudioButton(item?.audio ?? null)

  const currentIndex = siblings.findIndex((entry) => entry.slug === slug)
  const prev = currentIndex > 0 ? siblings[currentIndex - 1] : null
  const next = currentIndex >= 0 && currentIndex < siblings.length - 1 ? siblings[currentIndex + 1] : null

  const allSeedWords = item ? [item.word, ...item.examples.map((ex) => ex.word)] : []

  return (
    <section>
      <nav className={styles.breadcrumb} aria-label="面包屑">
        <Link to="/phonetics">音标</Link>
        <span aria-hidden="true">/</span>
        <Link to={listPath}>{listTitle}</Link>
        <span aria-hidden="true">/</span>
        <span>{item ? `/${item.symbol}/` : slug}</span>
      </nav>

      {loading && <div className={page.state}>正在加载音标详情…</div>}

      {!loading && error && (
        <div className={page.error}>
          <p>{error}</p>
          <button type="button" className={page.retry} onClick={retry}>
            重试
          </button>
        </div>
      )}

      {!loading && !error && !item && <div className={page.state}>未找到该音标。</div>}

      {!loading && !error && item && (
        <>
          <div className={styles.hero}>
            <div className={styles.heroInfo}>
              <div className={styles.titleRow}>
                <h1 className={styles.symbol}>/{item.symbol}/</h1>
                {item.audio && (
                  <button
                    type="button"
                    className={playing ? `${styles.playBtn} ${styles.playing}` : styles.playBtn}
                    onClick={toggle}
                    aria-label={playing ? `停止播放 /${item.symbol}/` : `播放 /${item.symbol}/ 的发音`}
                    aria-pressed={playing}
                  >
                    {playing ? <StopIcon /> : <PlayIcon />}
                    <span>{playing ? '停止' : '听发音'}</span>
                  </button>
                )}
                <span className={styles.badge}>{item.label}</span>
              </div>

              <p className={styles.primaryLine}>
                代表例词：
                <strong className={styles.primaryWord}>{item.word}</strong>
                {item.wordIpa && <span className={styles.primaryIpa}>{item.wordIpa}</span>}
              </p>

              {item.tip && <p className={styles.tip}>{item.tip}</p>}
              {!item.audio && <p className={styles.noAudioHint}>提示：辅音示范音频暂未收录，可先对照口型图跟读。</p>}
            </div>

            <div className={styles.heroMedia}>
              <PhoneticMedia
                symbol={item.symbol}
                mouthImage={item.mouthImage}
                videoFile={item.videoFile}
                tip={item.tip}
              />
            </div>
          </div>

          <section className={styles.wordsSection}>
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>常用例词</h2>
              <span className={styles.count}>{item.examples.length + 1} 个</span>
            </div>

            <div className={styles.wordGrid}>
              <article className={`${styles.wordCard} ${styles.wordCardPrimary}`}>
                <div className={styles.wordTop}>
                  <span className={styles.wordText}>{item.word}</span>
                  {item.wordIpa && <span className={styles.wordIpa}>{item.wordIpa}</span>}
                  <span className={styles.primaryTag}>主例词</span>
                </div>
              </article>

              {item.examples.map((example) => (
                <article key={example.word} className={styles.wordCard}>
                  <div className={styles.wordTop}>
                    <span className={styles.wordText}>{example.word}</span>
                    {example.ipa && <span className={styles.wordIpa}>{example.ipa}</span>}
                  </div>
                  {example.zh && <p className={styles.wordZh}>{example.zh}</p>}
                  {example.note && <p className={styles.wordNote}>{example.note}</p>}
                </article>
              ))}
            </div>
          </section>

          <AiPhoneticWords
            type={type}
            slug={item.slug}
            symbol={item.symbol}
            existingWords={allSeedWords}
          />

          <nav className={styles.pager} aria-label="切换音标">
            {prev ? (
              <Link to={`${listPath}/${prev.slug}`} className={styles.pagerLink}>
                ← 上一个 <span>/{prev.symbol}/</span>
              </Link>
            ) : (
              <span />
            )}
            <Link to={listPath} className={styles.backLink}>
              返回{listTitle}列表
            </Link>
            {next ? (
              <Link to={`${listPath}/${next.slug}`} className={styles.pagerLink}>
                下一个 <span>/{next.symbol}/</span> →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </>
      )}
    </section>
  )
}

function PhoneticDetail({ type }: { type: PhoneticType }) {
  const { slug = '' } = useParams()
  return <PhoneticDetailContent key={`${type}-${slug}`} type={type} slug={slug} />
}

export default PhoneticDetail
