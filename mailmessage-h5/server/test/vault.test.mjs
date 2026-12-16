import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'vault-'))
const vault = await import('../vault.mjs')
test('roundtrip + 脱敏 list + 删除', () => {
  const r = vault.add({ provider: 'qq', email: 'a@qq.com', kind: 'authcode', secret: 's3cret' })
  assert.equal(vault.getSecret(r.id), 's3cret')
  const row = vault.list().find(x => x.id === r.id)
  assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'email', 'id', 'kind', 'label', 'provider'])
  vault.remove(r.id)
  assert.equal(vault.list().length, 0)
})
test('oauth 字段加密与更新 + clientId 明文不入 list', () => {
  const r = vault.add({ provider: 'gmail', email: 'b@gmail.com', kind: 'oauth2', secret: '', clientId: 'cid-123', oauth: { refresh: 'rf', access: 'ac', expiresAt: 1 } })
  assert.deepEqual(vault.getOAuth(r.id), { refresh: 'rf', access: 'ac', expiresAt: 1 })
  assert.deepEqual(vault.getMeta(r.id), { clientId: 'cid-123' })
  assert.ok(!('clientId' in vault.list().find(x => x.id === r.id)))
  vault.updateOAuth(r.id, { access: 'ac2', expiresAt: 2 })
  assert.equal(vault.getOAuth(r.id).access, 'ac2')
})
test('错密钥解密失败', async () => {
  vault.add({ provider: 'qq', email: 'c@qq.com', kind: 'authcode', secret: 'x' })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(join(process.env.MAILMSG_DATA_DIR, 'key'), Buffer.alloc(32, 7))
  const fresh = await import('../vault.mjs?wrongkey=' + Date.now())
  assert.throws(() => fresh.getSecret(fresh.list()[0].id))
})
rmSync(process.env.MAILMSG_DATA_DIR, { recursive: true, force: true })