import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  deleteAiSettings,
  fetchAiSettings,
  saveAiSettings,
  type AiSettings,
} from '../api/settings.ts'
import { useAuth } from '../auth/context.ts'
import page from './Page.module.css'
import styles from './Settings.module.css'

function formatTime(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('zh-CN', { hour12: false })
}

function Settings() {
  const { user, loading: authLoading } = useAuth()
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await fetchAiSettings(signal)
      if (signal?.aborted) return
      setSettings(data)
      setBaseUrl(data.baseUrl ?? '')
      setError(null)
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (authLoading || !user) return
    const controller = new AbortController()
    // 数据在 await 之后才落地，不会在渲染期同步触发重渲染
    // eslint-disable-next-line react/set-state-in-effect
    void load(controller.signal)
    return () => controller.abort()
  }, [authLoading, user, load])

  if (authLoading) {
    return <div className={page.state}>正在检查登录状态…</div>
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: '/settings' }} />
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    void load()
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!apiKey.trim()) {
      setActionError('请填写 API Key')
      return
    }
    setSaving(true)
    setActionError(null)
    setNotice(null)
    try {
      const saved = await saveAiSettings({ apiKey: apiKey.trim(), baseUrl: baseUrl.trim() })
      setSettings(saved)
      setApiKey('')
      setNotice('已加密保存')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    setSaving(true)
    setActionError(null)
    setNotice(null)
    try {
      await deleteAiSettings()
      setSettings({
        provider: 'deepseek',
        configured: false,
        keyHint: '',
        baseUrl: null,
        updatedAt: null,
      })
      setBaseUrl('')
      setNotice('已删除')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '删除失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <h1 className={page.pageTitle}>设置</h1>
      <p className={page.lead}>登录后可以在这里配置自己的 AI 服务，密钥只存在服务器上。</p>

      {loading && <div className={page.state}>正在加载设置…</div>}

      {!loading && error && (
        <div className={page.error}>
          <p>{error}</p>
          <button type="button" className={page.retry} onClick={retry}>
            重试
          </button>
        </div>
      )}

      {!loading && !error && settings && (
        <div className={styles.card}>
          <div className={styles.cardHead}>
            <div>
              <h2 className={styles.cardTitle}>DeepSeek API Key</h2>
              <p className={styles.cardHint}>
                用于后续的 AI 功能（例句讲解、语法答疑等）。密钥经 AES-GCM 加密后存库，接口只返回末 4 位。
              </p>
            </div>
            <span className={settings.configured ? styles.badgeOn : styles.badgeOff}>
              {settings.configured ? '已配置' : '未配置'}
            </span>
          </div>

          {settings.configured && (
            <dl className={styles.meta}>
              <div>
                <dt>当前密钥</dt>
                <dd>{settings.keyHint || '已保存'}</dd>
              </div>
              {settings.baseUrl && (
                <div>
                  <dt>接口地址</dt>
                  <dd>{settings.baseUrl}</dd>
                </div>
              )}
              <div>
                <dt>更新时间</dt>
                <dd>{formatTime(settings.updatedAt)}</dd>
              </div>
            </dl>
          )}

          <form className={styles.form} onSubmit={onSubmit}>
            <label className={styles.field}>
              <span className={styles.label}>API Key</span>
              <input
                className={styles.input}
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={settings.configured ? '填写新的 Key 以替换' : 'sk-...'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>
                接口地址 <span className={styles.optional}>可选</span>
              </span>
              <input
                className={styles.input}
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://api.deepseek.com（留空用默认）"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
              />
            </label>

            {actionError && <p className={styles.actionError}>{actionError}</p>}
            {notice && <p className={styles.notice}>{notice}</p>}

            <div className={styles.actions}>
              <button type="submit" className={styles.primary} disabled={saving}>
                {saving ? '保存中…' : settings.configured ? '替换密钥' : '保存密钥'}
              </button>
              {settings.configured && (
                <button type="button" className={styles.danger} disabled={saving} onClick={onDelete}>
                  删除
                </button>
              )}
            </div>
          </form>

          <ul className={styles.notes}>
            <li>密钥不会返回给浏览器，保存后只能看到末 4 位。</li>
            <li>换主密钥（AI_SECRET_KEY）后旧密钥无法解密，需要重新填写。</li>
            <li>
              密钥申请地址：<span className={styles.mono}>platform.deepseek.com</span>；在{' '}
              <Link to="/login">登录</Link> 状态下才能保存。
            </li>
          </ul>
        </div>
      )}
    </section>
  )
}

export default Settings
