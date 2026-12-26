import assert from 'node:assert/strict'
import test from 'node:test'
import {
  decryptRoomMessage,
  encryptRoomMessage,
  generateRoomKey,
  parseInviteInput,
} from '../lib/friend-crypto.js'

test('AES-GCM friend room encryption round-trips plaintext and rejects wrong keys', async () => {
  const key = generateRoomKey()
  const wrongKey = generateRoomKey()

  const encrypted = await encryptRoomMessage(key, 'What a six over mid-wicket!')
  assert.equal(encrypted.version, 1)
  assert.match(encrypted.ciphertext, /^[A-Za-z0-9_-]+$/)
  assert.match(encrypted.iv, /^[A-Za-z0-9_-]+$/)

  const decrypted = await decryptRoomMessage(key, encrypted)
  assert.equal(decrypted, 'What a six over mid-wicket!')

  const failed = await decryptRoomMessage(wrongKey, encrypted)
  assert.equal(failed, null)
})

test('parseInviteInput extracts room code and URL fragment key', () => {
  const parsedUrl = parseInviteInput('https://krikbuzz.live/match/demo?room=kb-7f3a9c#key=secretKey123')
  assert.deepEqual(parsedUrl, { code: 'KB-7F3A9C', key: 'secretKey123' })

  const parsedCode = parseInviteInput('kb-9x2m4p')
  assert.deepEqual(parsedCode, { code: 'KB-9X2M4P', key: '' })
})
