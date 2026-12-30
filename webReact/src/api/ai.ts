import { apiDelete, apiGet, apiPost } from './client.ts'

export interface GeneratedExample {
  en: string
  zh: string
  note: string
}

export interface GenerationResult {
  examples: GeneratedExample[]
}

/** 用户保存到数据库的例句（只有本人可见） */
export interface UserExample {
  id: number
  sectionId: string
  en: string
  zh: string
  note: string
  createdAt: string
}

/** 调用 DeepSeek 生成新例句；不落库，用户点保存才写数据库 */
export function generateExamples(sectionId: string, count = 3): Promise<GenerationResult> {
  return apiPost<GenerationResult>('/api/ai/examples', { sectionId, count })
}

export function fetchMyExamples(sectionId: string, signal?: AbortSignal): Promise<UserExample[]> {
  return apiGet<UserExample[]>(`/api/examples?sectionId=${encodeURIComponent(sectionId)}`, signal)
}

export function saveExample(input: {
  sectionId: string
  en: string
  zh: string
  note: string
}): Promise<UserExample> {
  return apiPost<UserExample>('/api/examples', input)
}

export function deleteExample(id: number): Promise<void> {
  return apiDelete(`/api/examples/${id}`)
}

export type PhoneticType = 'vowel' | 'consonant'

export interface GeneratedPhoneticWord {
  word: string
  ipa: string
  zh: string
  note: string
}

export interface PhoneticWordGenerationResult {
  words: GeneratedPhoneticWord[]
}

/** 用户保存到数据库的音标例词（只有本人可见） */
export interface UserPhoneticWord {
  id: number
  type: PhoneticType
  slug: string
  word: string
  ipa: string
  zh: string
  note: string
  createdAt: string
}

/** 调用 DeepSeek 为指定音标生成更多高频例词；不落库，用户点保存才写数据库 */
export function generatePhoneticWords(
  type: PhoneticType,
  slug: string,
  count = 5,
): Promise<PhoneticWordGenerationResult> {
  return apiPost<PhoneticWordGenerationResult>('/api/ai/phonetic-words', { type, slug, count })
}

export function fetchMyPhoneticWords(
  type: PhoneticType,
  slug: string,
  signal?: AbortSignal,
): Promise<UserPhoneticWord[]> {
  const qs = `type=${encodeURIComponent(type)}&slug=${encodeURIComponent(slug)}`
  return apiGet<UserPhoneticWord[]>(`/api/phonetic-words?${qs}`, signal)
}

export function savePhoneticWord(input: {
  type: PhoneticType
  slug: string
  word: string
  ipa: string
  zh: string
  note: string
}): Promise<UserPhoneticWord> {
  return apiPost<UserPhoneticWord>('/api/phonetic-words', input)
}

export function deletePhoneticWord(id: number): Promise<void> {
  return apiDelete(`/api/phonetic-words/${id}`)
}
