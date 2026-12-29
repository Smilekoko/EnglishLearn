import { useEffect, useState } from 'react'
import { Alert, Button, Space, Spin, Typography } from 'antd'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import {
  buildOAuthStartUrl,
  fetchAuthProviders,
  type AuthProviders,
  type OAuthProvider,
} from '../api/auth.ts'
import { useAuth } from '../auth/context.ts'
import styles from './Login.module.css'

function GoogleIcon() {
  return (
    <svg className={styles.providerIcon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4.01-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z"
      />
    </svg>
  )
}

function BiliIcon() {
  return (
    <svg className={styles.providerIcon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#00AEEC"
        d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906ZM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773ZM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z"
      />
    </svg>
  )
}

function Login() {
  const { user, loading, logout } = useAuth()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const authError = searchParams.get('authError')

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const normalizedFrom = from.startsWith('/') ? from : `/${from}`
  const loginPath = `${basePath}/#/login`
  const returnTo = `${basePath}/#${normalizedFrom}`

  const [providers, setProviders] = useState<AuthProviders | null>(null)
  const [providersError, setProvidersError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchAuthProviders(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setProviders(data)
          setProvidersError(null)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setProvidersError(err instanceof Error ? err.message : '无法读取登录配置')
        }
      })
    return () => controller.abort()
  }, [])

  if (!loading && user && user.role === 'ADMIN') {
    return <Navigate to={normalizedFrom} replace />
  }

  const startOAuth = (provider: OAuthProvider) => {
    window.location.href = buildOAuthStartUrl(provider, { returnTo, loginPath })
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            EL
          </span>
          <div>
            <div className={styles.title}>EnglishLearn</div>
            <div className={styles.subtitle}>管理后台</div>
          </div>
        </div>

        {loading ? (
          <div className={styles.loadingBox}>
            <Spin tip="正在检查登录状态…" />
          </div>
        ) : (
          <>
            {(authError || providersError) && (
              <Alert
                type="error"
                showIcon
                message={authError || providersError}
                style={{ marginBottom: 16 }}
              />
            )}

            {user && user.role !== 'ADMIN' && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                message="没有后台权限"
                description={
                  <span>
                    当前登录账号（{user.nickname}
                    {user.email || user.mid ? ` · ${user.email || user.mid}` : ''}
                    ）不在管理员白名单内。
                    <br />
                    默认管理员为 <Typography.Text code>qq179621228@gmail.com</Typography.Text>，
                    如需新增其他管理员请配置环境变量{' '}
                    <Typography.Text code>ADMIN_EMAILS</Typography.Text>。
                  </span>
                }
              />
            )}

            <Space direction="vertical" size={12} style={{ width: '100%' }}>
              <Button
                type="primary"
                size="large"
                block
                className={styles.oauthButton}
                disabled={providers !== null && !providers.google}
                onClick={() => startOAuth('google')}
              >
                <GoogleIcon />
                <span>
                  {providers !== null && !providers.google
                    ? 'Google 授权登录未配置'
                    : '使用 Google 管理员账号登录'}
                </span>
              </Button>

              <Button
                size="large"
                block
                className={styles.oauthButton}
                disabled={providers === null || !providers.bilibili}
                onClick={() => startOAuth('bilibili')}
              >
                <BiliIcon />
                <span>
                  {providers?.bilibili
                    ? '使用 B 站账号授权登录'
                    : 'B 站授权登录（需配置开放平台密钥）'}
                </span>
              </Button>

              {user && user.role !== 'ADMIN' && (
                <Button block onClick={() => void logout()}>
                  退出当前账号
                </Button>
              )}
            </Space>

            <div className={styles.hint}>
              默认管理员 Google 账号：<code>qq179621228@gmail.com</code>
              <br />
              如需增补其他管理员，可在服务端环境变量 <code>ADMIN_EMAILS</code> 中以逗号分隔追加。
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default Login
