import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs'
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { join } from 'node:path'
const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const key = () => {
  mkdirSync(DIR, { recursive: true })
  const p = join(DIR, 'key')
  if (!existsSync(p)) { writeFileSync(p, randomBytes(32)); chmodSync(p, 0o600) }
  return readFileSync(p)
}
const enc = (k, plain) => {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', k, iv)
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()])
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') }
}
const dec = (k, f) => {
  const d = createDecipheriv('aes-256-gcm', k, Buffer.from(f.iv, 'base64'))
  d.setAuthTag(Buffer.from(f.tag, 'base64'))
  return Buffer.concat([d.update(Buffer.from(f.ct, 'base64')), d.final()]).toString('utf8')
}
const load = () => existsSync(join(DIR, 'vault.json')) ? JSON.parse(readFileSync(join(DIR, 'vault.json'), 'utf8')) : { records: [] }
const persist = db => {
  const p = join(DIR, 'vault.json')
  writeFileSync(p, JSON.stringify(db, null, 2))
  chmodSync(p, 0o600) // 凭据保险库密文仅本人可读（Unix 生效；Windows 下等价只读位，另由系统 ACL 兜底）
}
// servers：custom（其他邮箱）的 IMAP/SMTP 明文配置（非凭据），随记录存；label 仅用于列表显示名
export function add({ provider, email, kind, secret, oauth, clientId, servers, label }) {
  const k = key(), db = load()
  const rec = { id: randomBytes(6).toString('hex'), provider, email, kind, createdAt: Date.now(), clientId: clientId || null,
    label: label || null,
    servers: servers || null,
    secretEnc: enc(k, secret || ''),
    oauth: oauth ? { refreshEnc: enc(k, oauth.refresh), accessEnc: enc(k, oauth.access), expiresAt: oauth.expiresAt } : null }
  db.records.push(rec); persist(db); return rec
}
export const list = () => load().records.map(({ id, provider, email, kind, createdAt, label }) => ({ id, provider, email, kind, createdAt, label }))
// full：服务端内部使用（试连/发信/同步取 servers 与 clientId）；API 响应一律走 list 白名单
export const full = id => load().records.find(r => r.id === id) || null
export const getMeta = id => ({ clientId: load().records.find(r => r.id === id)?.clientId || null }) // clientId 是 OAuth 应用 ID，非凭据，明文存、不进 list
export const getSecret = id => dec(key(), load().records.find(r => r.id === id).secretEnc)
export const getOAuth = id => { const o = load().records.find(r => r.id === id).oauth; const k = key(); return { refresh: dec(k, o.refreshEnc), access: dec(k, o.accessEnc), expiresAt: o.expiresAt } }
export function updateOAuth(id, { access, expiresAt, refresh }) { const db = load(), r = db.records.find(x => x.id === id); r.oauth.accessEnc = enc(key(), access); r.oauth.expiresAt = expiresAt; if (refresh) r.oauth.refreshEnc = enc(key(), refresh); persist(db) }
export function remove(id) { const db = load(); db.records = db.records.filter(r => r.id !== id); persist(db) }