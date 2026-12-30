import { apiGet } from './client.ts'

/** 辅音分组：爆破音 / 摩擦音 / 破擦音 / 鼻音 / 边音 / 半元音 */
export type ConsonantKind = 'plosive' | 'fricative' | 'affricate' | 'nasal' | 'lateral' | 'approximant'

export interface ConsonantWord {
  word: string
  ipa: string | null
  zh: string | null
  note: string | null
}

export interface Consonant {
  symbol: string
  /** URL 友好别名（ASCII），如 p、th、dh、ch、ng */
  slug: string
  kind: ConsonantKind
  /** 中文分组名，直接用作小节标题 */
  label: string
  /** 音频文件名；暂时为空，前端不显示播放按钮 */
  audio: string | null
  /** 口型/舌位示意图文件名，位于 public/mouth/ 下 */
  mouthImage: string | null
  /** 口型发音视频文件名，位于 public/video/ 下 */
  videoFile: string | null
  /** 主例词 */
  word: string
  wordIpa: string | null
  /** 发音要点 */
  tip: string | null
  /** 补充例词 */
  examples: ConsonantWord[]
}

/** GET /api/consonants —— 28 个辅音，按 sortOrder 排序 */
export function fetchConsonants(signal?: AbortSignal): Promise<Consonant[]> {
  return apiGet<Consonant[]>('/api/consonants', signal)
}

/** GET /api/consonants/{slug} —— 单个辅音详情 */
export function fetchConsonant(slug: string, signal?: AbortSignal): Promise<Consonant> {
  return apiGet<Consonant>(`/api/consonants/${encodeURIComponent(slug)}`, signal)
}
