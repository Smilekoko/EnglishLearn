import { ApiHttpError, safeJsonParse } from './http.ts'

const DEFAULT_BASE_URL = 'https://api.deepseek.com'
const MODEL = 'deepseek-chat'

/**
 * DeepSeek 对话接口（OpenAI 兼容格式）。
 * apiKey 仅在内存中使用，不落库、不打日志。
 */
export async function deepSeekChat(params: {
  apiKey: string
  baseUrl: string | null
  systemPrompt: string
  userPrompt: string
  maxTokens: number
}): Promise<string> {
  const base = normalizeBase(params.baseUrl)
  const url = `${base}/chat/completions`

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        temperature: 1.0,
        max_tokens: params.maxTokens,
        stream: false,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(55_000),
    })
  } catch {
    throw new ApiHttpError(502, '连接 DeepSeek 失败，请检查网络或接口地址')
  }

  const bodyText = await response.text()
  const status = response.status
  if (status === 401) {
    throw new ApiHttpError(400, 'API Key 无效或已失效，请到设置页重新填写')
  }
  if (status === 402) {
    throw new ApiHttpError(400, 'DeepSeek 账户余额不足')
  }
  if (status === 429) {
    throw new ApiHttpError(429, '请求过于频繁，请稍后再试')
  }
  if (status !== 200) {
    const detail = extractErrorMessage(bodyText)
    throw new ApiHttpError(
      502,
      `DeepSeek 返回异常（HTTP ${status}）${detail ? `：${detail}` : ''}`,
    )
  }

  const node = safeJsonParse<{
    choices?: Array<{ message?: { content?: string } }>
  }>(bodyText, {})
  const content = node.choices?.[0]?.message?.content ?? ''
  if (!content.trim()) {
    throw new ApiHttpError(502, 'DeepSeek 没有返回内容，请重试')
  }
  return content
}

function normalizeBase(baseUrl: string | null): string {
  const value = !baseUrl || !baseUrl.trim() ? DEFAULT_BASE_URL : baseUrl.trim()
  return value.endsWith('/') ? value.slice(0, -1) : value
}

function extractErrorMessage(body: string): string {
  const parsed = safeJsonParse<{ error?: { message?: string } }>(body, {})
  const message = parsed.error?.message ?? ''
  return message.length > 160 ? message.slice(0, 160) : message
}
