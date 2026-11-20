import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PRESETS, assertKind, pkce, buildAuthUrl } from '../providers.mjs'
test('kind 约束', () => {
  assert.throws(() => assertKind('qq', 'oauth2'), /VALIDATION/)
  assert.throws(() => assertKind('outlook', 'authcode'), /VALIDATION/)
  assertKind('gmail', 'app-password'); assertKind('163', 'authcode')
})
test('mock 门禁', () => {
  delete process.env.MAILMSG_MOCK
  assert.throws(() => assertKind('mock', 'authcode'), /VALIDATION/)
  process.env.MAILMSG_MOCK = '1'; assertKind('mock', 'authcode'); delete process.env.MAILMSG_MOCK
})
test('pkce + authUrl', () => {
  const { verifier, challenge } = pkce()
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/)
  const u = new URL(buildAuthUrl('gmail', 'cid', 'st', challenge, 'http://127.0.0.1:8787/api/oauth/callback'))
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(u.searchParams.get('code_challenge'), challenge)
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:8787/api/oauth/callback')
})
test('refreshToken 失败归一 REAUTH_NEEDED', async () => {
  const { refreshToken } = await import('../providers.mjs')
  const orig = global.fetch
  global.fetch = async () => ({ ok: false })
  await assert.rejects(() => refreshToken('gmail', 'cid', 'rf'), e => e.code === 'REAUTH_NEEDED')
  global.fetch = orig
})