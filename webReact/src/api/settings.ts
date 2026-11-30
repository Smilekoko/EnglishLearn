import { apiDelete, apiGet, apiPut } from './client.ts'

/** 后端只返回「是否已配置 / 末 4 位 / 更新时间」，永远不会回传明文 Key */
export interface AiSettings {
  provider: string
  configured: boolean
  keyHint: string
  baseUrl: string | null
  updatedAt: string | null
}

export interface SaveAiSettings {
  apiKey: string
  baseUrl?: string
}

export function fetchAiSettings(signal?: AbortSignal): Promise<AiSettings> {
  return apiGet<AiSettings>('/api/settings/ai', signal)
}

export function saveAiSettings(payload: SaveAiSettings): Promise<AiSettings> {
  return apiPut<AiSettings>('/api/settings/ai', payload)
}

export function deleteAiSettings(): Promise<void> {
  return apiDelete('/api/settings/ai')
}
