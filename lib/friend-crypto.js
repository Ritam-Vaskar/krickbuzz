/**
 * Client-side End-to-End Encryption (AES-256-GCM via WebCrypto) for Friend Rooms.
 *
 * The room key is generated in the browser and shared only via URL fragment
 * (`#key=...`) or manual copy—never sent to the server.
 */

const ROOM_KEY_STORAGE_PREFIX = 'kb_friend_room_key:'

function getSubtleCrypto() {
  const cryptoObj = globalThis.crypto
  if (!cryptoObj?.subtle || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('WebCrypto AES-GCM is unavailable in this browser.')
  }
  return { cryptoObj, subtle: cryptoObj.subtle }
}

export function bytesToBase64Url(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlToBytes(value) {
  const normalized = String(value ?? '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function generateRoomKey() {
  const { cryptoObj } = getSubtleCrypto()
  const raw = new Uint8Array(32)
  cryptoObj.getRandomValues(raw)
  return bytesToBase64Url(raw)
}

async function importAesKey(keyBase64Url, usages) {
  const { subtle } = getSubtleCrypto()
  const raw = base64UrlToBytes(keyBase64Url)
  if (raw.byteLength !== 32) {
    throw new Error('Invalid room encryption key.')
  }
  return subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, usages)
}

export async function encryptRoomMessage(keyBase64Url, plaintext) {
  const text = String(plaintext ?? '')
  if (!text.trim()) {
    throw new Error('Message cannot be empty.')
  }
  const { cryptoObj, subtle } = getSubtleCrypto()
  const key = await importAesKey(keyBase64Url, ['encrypt'])
  const iv = new Uint8Array(12)
  cryptoObj.getRandomValues(iv)

  const encoded = new TextEncoder().encode(text)
  const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  return {
    ciphertext: bytesToBase64Url(new Uint8Array(encrypted)),
    iv: bytesToBase64Url(iv),
    version: 1,
  }
}

export async function decryptRoomMessage(keyBase64Url, { ciphertext, iv }) {
  if (!keyBase64Url || !ciphertext || !iv) return null
  try {
    const { subtle } = getSubtleCrypto()
    const key = await importAesKey(keyBase64Url, ['decrypt'])
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(iv) },
      key,
      base64UrlToBytes(ciphertext),
    )
    return new TextDecoder().decode(decrypted)
  } catch {
    return null
  }
}

export function saveRoomKey(roomId, keyBase64Url) {
  if (typeof window === 'undefined' || !roomId || !keyBase64Url) return
  try {
    window.localStorage.setItem(`${ROOM_KEY_STORAGE_PREFIX}${roomId}`, keyBase64Url)
  } catch {
    // Ignore storage quota errors; key remains in memory for the current session.
  }
}

export function loadRoomKey(roomId) {
  if (typeof window === 'undefined' || !roomId) return null
  try {
    return window.localStorage.getItem(`${ROOM_KEY_STORAGE_PREFIX}${roomId}`)
  } catch {
    return null
  }
}

export function parseInviteInput(rawInput, fallbackCode = '') {
  const trimmed = String(rawInput ?? '').trim()
  if (!trimmed) return { code: fallbackCode.trim().toUpperCase(), key: '' }

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
      const url = new URL(trimmed, 'https://krikbuzz.local')
      const code = (url.searchParams.get('room') || fallbackCode || '').trim().toUpperCase()
      const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash
      const hashParams = new URLSearchParams(hash)
      const key = (hashParams.get('key') || '').trim()
      return { code, key }
    }
  } catch {
    // Fall through to plain code parsing.
  }

  return { code: trimmed.toUpperCase(), key: '' }
}
