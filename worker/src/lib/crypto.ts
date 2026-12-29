import { ApiHttpError } from './http.ts'

const IV_LENGTH = 12
const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

/** 计算 UTF-8 字符串的 SHA-256 十六进制摘要（小写） */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  const bytes = new Uint8Array(digest)
  let out = ''
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0')
  }
  return out
}

/** 生成 32 字节密码学安全的随机 URL-Safe Base64 会话 token */
export function generateSessionToken(): string {
  const raw = new Uint8Array(32)
  crypto.getRandomValues(raw)
  return bytesToBase64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

/**
 * 对用户 API Key 做 AES-256-GCM 对称加密，格式与 server/ AiKeyCipher.java 完全兼容：
 * Base64(12 字节 IV || 密文 || 16 字节 GCM tag)。
 */
export async function encryptApiKey(plain: string, secret: string | undefined): Promise<string> {
  const key = await importAesKey(secret)
  const iv = new Uint8Array(IV_LENGTH)
  crypto.getRandomValues(iv)

  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      textEncoder.encode(plain),
    ),
  )

  const combined = new Uint8Array(iv.length + encrypted.length)
  combined.set(iv, 0)
  combined.set(encrypted, iv.length)
  return bytesToBase64(combined)
}

/** 解密已保存的 API Key；主密钥变更或密文损坏时抛出异常 */
export async function decryptApiKey(stored: string, secret: string | undefined): Promise<string> {
  const key = await importAesKey(secret)
  try {
    const combined = base64ToBytes(stored)
    if (combined.length <= IV_LENGTH) {
      throw new Error('密文长度不足')
    }
    const iv = combined.subarray(0, IV_LENGTH)
    const ciphertext = combined.subarray(IV_LENGTH)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      ciphertext,
    )
    return textDecoder.decode(plain)
  } catch {
    throw new ApiHttpError(400, '已保存的 API Key 无法解密，请到设置页重新填写')
  }
}

/** 支持 32 字节 Base64（推荐）或任意字符串（取 SHA-256 作为 32 字节密钥） */
async function importAesKey(secret: string | undefined): Promise<CryptoKey> {
  const value = (secret ?? '').trim()
  if (!value) {
    throw new ApiHttpError(
      500,
      '服务端未配置 AI_SECRET_KEY，请先在 Cloudflare Worker Secrets 中设置加密主密钥',
    )
  }

  let keyBytes: Uint8Array | null = null
  try {
    const decoded = base64ToBytes(value)
    if (decoded.length === 32) {
      keyBytes = decoded
    }
  } catch {
    // 非 Base64 字符串，走 SHA-256 派生
  }

  if (!keyBytes) {
    const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
    keyBytes = new Uint8Array(digest)
  }

  const rawBuffer = new ArrayBuffer(keyBytes.byteLength)
  new Uint8Array(rawBuffer).set(keyBytes)

  return crypto.subtle.importKey('raw', rawBuffer, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}
