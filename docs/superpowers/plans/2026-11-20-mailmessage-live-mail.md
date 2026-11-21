# 邮信 MailMessage 子项目 1（live 真实邮件闭环）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 mailmessage-h5 在 live 模式下经本地 Node 后端真实收发邮件（IMAP/SMTP），邮件映射为现有气泡线程，凭据加密保管，demo 模式零变化。

**Architecture:** 新增 `mailmessage-h5/server/`（express + imapflow + nodemailer + html-to-text，loopback:8787）负责凭据库/同步/映射/API/SSE；前端加 `src/api.js` + `src/live-adapter.js` 与 store 模式开关，hydrate 现有 state 形状，视图零重构。测试三层：node:test 单测/集成（mock IMAP/SMTP 服务器）+ headless CDP 浏览器 e2e。

**Tech Stack:** Node ≥22（node:test、global fetch/WebSocket）、express、imapflow、nodemailer、html-to-text；前端 React 18 + antd-mobile 5 + Vite 7（不新增前端依赖）。

**Spec:** `docs/superpowers/specs/2026-11-20-mailmessage-live-mail-design.md`

## Global Constraints

- 服务端运行时依赖**仅 4 个**：express、imapflow、nodemailer、html-to-text；前端不新增依赖。
- 服务只绑 `127.0.0.1`（默认端口 8787）；CORS 仅放行 `http://localhost:*` / `http://127.0.0.1:*`。
- 凭据红线：API 永不回传凭据明文/密文；日志 secret/token 一律 `[redacted]`；`server/data/` 进 .gitignore、不进 zip；凭据只经绑定页 → localhost API。
- `mock` provider 仅 `MAILMSG_MOCK=1` 启动可用；生产启动拒绝（VALIDATION）。
- kind×provider 约束：qq/163 仅 authcode；gmail 可选 app-password/oauth2；outlook 仅 oauth2；mock 仅 authcode。
- OAuth 回调固定 `http://127.0.0.1:8787/api/oauth/callback`，PKCE S256；state 内存 10min TTL。
- 前端永不渲染邮件 HTML（仅 text/plain 或服务端 html-to-text 结果）。
- demo 模式行为与既有 31 项 verification 检查完全不变；live 新检查追加 C32+。
- 首拉上限：近 30 天、200 封/文件夹（INBOX+Sent）；水位 UIDVALIDITY+lastUid 存 `server/data/state.json`。
- git 纪律：每条 commit 用 `git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit …`；**只 add 明确路径**（禁 -A/.）；**push 需用户单独授权，计划内不 push**；不写 git config。
- UI 文案中文；错误提示必须带可行动 hint。
- 工作目录：仓库根 `D:\BaiduSyncdisk\project\my-project\MailMessages`；shell 为 Git Bash（Windows）。

## File Structure

| 文件 | 职责 |
| --- | --- |
| `mailmessage-h5/server/package.json` | 后端包（type:module，4 依赖，test script） |
| `mailmessage-h5/server/vault.mjs` | 凭据库：keyfile + aes-256-gcm 字段加密 + 脱敏 list |
| `mailmessage-h5/server/providers.mjs` | 预设表、kind 约束、PKCE、OAuth URL/换 token |
| `mailmessage-h5/server/mime.mjs` | raw RFC822 → headers/text/html（multipart-lite） |
| `mailmessage-h5/server/mapper.mjs` | raw messages → 前端 thread/contact 形状 |
| `mailmessage-h5/server/sync.mjs` | 水位/首拉/IDLE/退避重连/STORE 已读/EventEmitter |
| `mailmessage-h5/server/api.mjs` | express 路由 + 错误归一 + SSE + OAuth 回调 |
| `mailmessage-h5/server/index.mjs` | 入口：CORS/静态 dist/监听 loopback |
| `mailmessage-h5/server/test/mock-mail-server.mjs` | mock IMAP4rev1 子集 + SMTP 子集 + 控制口 |
| `mailmessage-h5/server/test/*.test.mjs` | node:test 单测与集成 |
| `mailmessage-h5/src/api.js` | fetch 封装 + 错误归一 + EventSource 退避 + mode 读写 |
| `mailmessage-h5/src/live-adapter.js` | 纯函数 hydrate/overlay 保留（可 node:test） |
| `mailmessage-h5/src/store.js` | mode 开关、live hydrate、动作路由、模拟关闭 |
| `mailmessage-h5/src/views/MeViews.jsx` | 绑定页扩展（预设/kind/凭据/OAuth 引导/解绑） |
| `mailmessage-h5/src/views/Main.jsx` | 同步状态副标题 + live 骨架/离线横幅 |
| `mailmessage-h5/src/ui.jsx` | Skeleton/Banner 共享件 |
| `mailmessage-h5/src/theme.css` | skeleton/banner/spinner 样式（三主题令牌） |
| `mailmessage-h5/vite.config.js` | dev proxy /api → 8787 |
| `mailmessage-h5/test/e2e-live.mjs` | headless CDP e2e（live+mock） |
| `docs/real-provider-checklists.md` | 四家真服务商手动验证 checklist |
| `.gitignore` | 追加 server/data/、server/node_modules/ |

---

### Task 1: 后端脚手架 + 凭据库 vault

**Files:**
- Create: `mailmessage-h5/server/package.json`、`mailmessage-h5/server/vault.mjs`、`mailmessage-h5/server/test/vault.test.mjs`
- Modify: `.gitignore`（追加两行）

**Interfaces:**
- Produces: `vault.add({provider,email,kind,secret,oauth,clientId}) → record{id,…}`（clientId 为 OAuth 应用 ID，非凭据，明文存）；`vault.list() → [{id,provider,email,kind,createdAt}]`（无凭据字段、无 clientId）；`vault.getMeta(id) → {clientId}`；`vault.getSecret(id) → string`；`vault.getOAuth(id) → {refresh,access,expiresAt}`；`vault.updateOAuth(id,{access,expiresAt,refresh?})`（refresh 可选，轮换时更新）；`vault.remove(id)`。数据目录 `server/data/`（可用 env `MAILMSG_DATA_DIR` 覆盖供测试隔离）。

- [ ] **Step 1: 写失败测试** `server/test/vault.test.mjs`

```js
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
  assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'email', 'id', 'kind', 'provider'])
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
```

- [ ] **Step 2: 跑测试确认失败**：`cd mailmessage-h5/server && node --test test/vault.test.mjs` → FAIL（Cannot find module ../vault.mjs）。先写 `server/package.json`：`{"name":"mailmessage-server","private":true,"type":"module","scripts":{"test":"node --test test/"},"dependencies":{"express":"^4.21.0","imapflow":"^1.0.160","nodemailer":"^6.9.0","html-to-text":"^9.0.5"}}` 并 `npm install`（本 task 只装依赖，vault 不依赖它们）。
- [ ] **Step 3: 实现 vault.mjs**

```js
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
const persist = db => writeFileSync(join(DIR, 'vault.json'), JSON.stringify(db, null, 2))
export function add({ provider, email, kind, secret, oauth, clientId }) {
  const k = key(), db = load()
  const rec = { id: randomBytes(6).toString('hex'), provider, email, kind, createdAt: Date.now(), clientId: clientId || null,
    secretEnc: enc(k, secret || ''),
    oauth: oauth ? { refreshEnc: enc(k, oauth.refresh), accessEnc: enc(k, oauth.access), expiresAt: oauth.expiresAt } : null }
  db.records.push(rec); persist(db); return rec
}
export const list = () => load().records.map(({ id, provider, email, kind, createdAt }) => ({ id, provider, email, kind, createdAt }))
export const getMeta = id => ({ clientId: load().records.find(r => r.id === id)?.clientId || null }) // clientId 是 OAuth 应用 ID，非凭据，明文存、不进 list
export const getSecret = id => dec(key(), load().records.find(r => r.id === id).secretEnc)
export const getOAuth = id => { const o = load().records.find(r => r.id === id).oauth; const k = key(); return { refresh: dec(k, o.refreshEnc), access: dec(k, o.accessEnc), expiresAt: o.expiresAt } }
export function updateOAuth(id, { access, expiresAt, refresh }) { const db = load(), r = db.records.find(x => x.id === id); r.oauth.accessEnc = enc(key(), access); r.oauth.expiresAt = expiresAt; if (refresh) r.oauth.refreshEnc = enc(key(), refresh); persist(db) }
export function remove(id) { const db = load(); db.records = db.records.filter(r => r.id !== id); persist(db) }
```

- [ ] **Step 4: 跑测试确认通过**：`node --test test/vault.test.mjs` → 3 pass。
- [ ] **Step 5: .gitignore 追加** `mailmessage-h5/server/data/` 与 `mailmessage-h5/server/node_modules/` 两行。
- [ ] **Step 6: Commit**：`git add .gitignore mailmessage-h5/server/package.json mailmessage-h5/server/package-lock.json mailmessage-h5/server/vault.mjs mailmessage-h5/server/test/vault.test.mjs && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(server): 加密凭据库 vault（aes-256-gcm + 脱敏 list）"`

---

### Task 2: providers 预设 + mime 解析 + 线程映射器

**Files:**
- Create: `server/providers.mjs`、`server/mime.mjs`、`server/mapper.mjs`、`server/test/mapper.test.mjs`、`server/test/providers.test.mjs`

**Interfaces:**
- Consumes: 无（纯函数）。
- Produces: `PRESETS`（qq/163/gmail/outlook/mock，含 imap{host,port,secure}、smtp{…}、kinds[]、oauth{authUrl,tokenUrl,scope}|null）；`assertKind(provider,kind)`（违例 throw {code:'VALIDATION'}）；`pkce() → {verifier,challenge}`；`buildAuthUrl(provider,clientId,state,challenge,redirect)`；`exchangeCode(provider,clientId,code,verifier,redirect) → {access,refresh,expiresAt}`（global fetch）；`refreshToken(provider,clientId,refresh) → {access,refresh,expiresAt}`（失败 throw {code:'REAUTH_NEEDED'}）。
- `mime.parse(rawBuffer|string) → {headers:Map, text:string|null, html:string|null, attachments:[{name,size}]}`（附件仅元数据，不解析内容）；`mime.header(raw,name)`。
- `mapper.buildThreads(rawMsgs, account, ownEmail) → {threads, contacts}`；rawMsg 形状 `{uid,messageId,from:{address,name},to:[{address,name}],cc:[…],subject,date,flags:[],references:[],inReplyTo,text,html,attachments:[{name,size}]}`；thread 形状同前端 `{id,type:'single'|'group',account,peer?,members?,name,messages:[{id,from,fromName,to,cc,subject,body,ts,attachments}],unread}`；contact `{address,name,saved:false}`。

- [ ] **Step 1: 写失败测试** `server/test/mapper.test.mjs`

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildThreads } from '../mapper.mjs'
import { parse } from '../mime.mjs'
const M = (over = {}) => ({ uid: 1, messageId: '<m1@x>', from: { address: 'peer@x.com', name: 'Peer' }, to: [{ address: 'me@x.com', name: '' }], cc: [], subject: 'Hi', date: 1000, flags: [], references: [], inReplyTo: '', text: 'hello', html: null, attachments: [], ...over })
test('refs 链成线程 + 方向 + 未读', () => {
  const msgs = [M(), M({ uid: 2, messageId: '<m2@x>', inReplyTo: '<m1@x>', from: { address: 'me@x.com', name: 'Me' }, to: [{ address: 'peer@x.com', name: '' }], subject: 'Re: Hi', date: 2000, flags: ['\\Seen'] })]
  const { threads } = buildThreads(msgs, 'a1', 'me@x.com')
  assert.equal(threads.length, 1)
  const t = threads[0]
  assert.equal(t.type, 'single'); assert.equal(t.peer, 'peer@x.com'); assert.equal(t.id, 'a1:<m1@x>')
  assert.equal(t.messages.length, 2); assert.equal(t.messages[0].from, 'peer@x.com')
  assert.equal(t.unread, 1)
})
test('无链主题回退 + 群判定', () => {
  const msgs = [M({ subject: '答复: 周末徒步' }), M({ uid: 2, messageId: '<m2@x>', subject: 'Re: 周末徒步', date: 2000, to: [{ address: 'me@x.com', name: '' }, { address: 'b@x.com', name: 'B' }] })]
  const { threads } = buildThreads(msgs, 'a1', 'me@x.com')
  assert.equal(threads.length, 1); assert.equal(threads[0].type, 'group')
  assert.deepEqual(threads[0].members.sort(), ['b@x.com', 'peer@x.com'])
})
test('mime multipart 取 text/plain；纯 HTML 留 html', () => {
  const raw = 'Content-Type: multipart/alternative; boundary="BB"\r\n\r\n--BB\r\nContent-Type: text/plain\r\n\r\nplain body\r\n--BB\r\nContent-Type: text/html\r\n\r\n<p>html body</p>\r\n--BB--\r\n'
  const p = parse(raw)
  assert.equal(p.text.trim(), 'plain body'); assert.match(p.html, /html body/)
  const p2 = parse('Content-Type: text/html\r\n\r\n<p>only</p>')
  assert.equal(p2.text, null); assert.match(p2.html, /only/)
})
test('附件仅元数据', () => {
  const raw = 'Content-Type: multipart/mixed; boundary="BB"\r\n\r\n--BB\r\nContent-Type: text/plain\r\n\r\nsee attached\r\n--BB\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="a.pdf"\r\n\r\nPDFBYTES\r\n--BB--\r\n'
  assert.deepEqual(parse(raw).attachments, [{ name: 'a.pdf', size: 8 }])
})
```

`server/test/providers.test.mjs`：

```js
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
```

- [ ] **Step 2: 跑确认失败**：`node --test test/mapper.test.mjs test/providers.test.mjs` → FAIL（模块不存在）。
- [ ] **Step 3: 实现 providers.mjs**

```js
import { randomBytes, createHash } from 'node:crypto'
export const PRESETS = {
  qq: { imap: { host: 'imap.qq.com', port: 993, secure: true }, smtp: { host: 'smtp.qq.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  '163': { imap: { host: 'imap.163.com', port: 993, secure: true }, smtp: { host: 'smtp.163.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  gmail: { imap: { host: 'imap.gmail.com', port: 993, secure: true }, smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, kinds: ['app-password', 'oauth2'], oauth: { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', scope: 'https://mail.google.com/', extra: { access_type: 'offline', prompt: 'consent' } } },
  outlook: { imap: { host: 'outlook.office365.com', port: 993, secure: true }, smtp: { host: 'smtp.office365.com', port: 587, secure: false }, kinds: ['oauth2'], oauth: { authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'offline_access https://outlook.office365.com/IMAP.AccessAsUser.All https://outlook.office365.com/SMTP.Send', extra: {} } },
  mock: { imap: { host: process.env.MAILMSG_MOCK_IMAP_HOST || '127.0.0.1', port: +(process.env.MAILMSG_MOCK_IMAP_PORT || 1143), secure: false }, smtp: { host: process.env.MAILMSG_MOCK_SMTP_HOST || '127.0.0.1', port: +(process.env.MAILMSG_MOCK_SMTP_PORT || 1025), secure: false }, kinds: ['authcode'], oauth: null },
}
export function assertKind(provider, kind) {
  if (provider === 'mock' && process.env.MAILMSG_MOCK !== '1') throw Object.assign(new Error('mock 仅测试模式可用'), { code: 'VALIDATION' })
  const p = PRESETS[provider]
  if (!p || !p.kinds.includes(kind)) throw Object.assign(new Error('服务商与凭据类型不匹配'), { code: 'VALIDATION' })
}
export const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') } }
export function buildAuthUrl(provider, clientId, state, challenge, redirect) {
  const o = PRESETS[provider].oauth
  const u = new URL(o.authUrl)
  u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, scope: o.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...o.extra }).toString()
  return u.toString()
}
export async function exchangeCode(provider, clientId, code, verifier, redirect) {
  const o = PRESETS[provider].oauth
  const res = await fetch(o.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }) })
  if (!res.ok) throw Object.assign(new Error('OAuth 换 token 失败'), { code: 'AUTH_FAILED' })
  const j = await res.json()
  return { access: j.access_token, refresh: j.refresh_token || '', expiresAt: Date.now() + (j.expires_in || 3600) * 1000 }
}
export async function refreshToken(provider, clientId, refresh) {
  const o = PRESETS[provider].oauth
  const res = await fetch(o.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, refresh_token: refresh, grant_type: 'refresh_token' }) })
  if (!res.ok) throw Object.assign(new Error('授权已过期，请重新授权'), { code: 'REAUTH_NEEDED' })
  const j = await res.json()
  return { access: j.access_token, refresh: j.refresh_token || refresh, expiresAt: Date.now() + (j.expires_in || 3600) * 1000 }
}
```

- [ ] **Step 4: 实现 mime.mjs**

```js
const unfold = s => s.replace(/\r\n[ \t]+/g, ' ')
export function parse(raw) {
  const src = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw
  const i = src.indexOf('\r\n\r\n')
  const head = i < 0 ? src : src.slice(0, i)
  let body = i < 0 ? '' : src.slice(i + 4)
  const headers = new Map()
  for (const line of head.split('\r\n')) {
    const m = line.match(/^([^:]+):(.*)$/)
    if (m) headers.set(m[1].toLowerCase().trim(), unfold(m[2]).trim())
  }
  const ct = headers.get('content-type') || 'text/plain'
  let text = null, html = null
  const attachments = []
  const dispName = h => (h.match(/filename="?([^";\r\n]+)"?/i) || [])[1] || ''
  const mb = ct.match(/boundary="?([^";]+)"?/i)
  if (/^multipart\//i.test(ct) && mb) {
    for (const part of body.split('--' + mb[1])) {
      const pi = part.indexOf('\r\n\r\n')
      if (pi < 0) continue
      const phead = part.slice(0, pi).toLowerCase(), pbody = part.slice(pi + 4).replace(/\r\n--$/, '')
      if (phead.includes('content-disposition: attachment')) attachments.push({ name: dispName(phead), size: Buffer.byteLength(pbody) })
      else if (phead.includes('text/plain') && text == null) text = pbody
      else if (phead.includes('text/html') && html == null) html = pbody
    }
  } else if (/content-disposition:\s*attachment/i.test(head)) attachments.push({ name: dispName(head.toLowerCase()), size: Buffer.byteLength(body) })
  else if (/text\/html/i.test(ct)) html = body
  else text = body
  return { headers, text, html, attachments }
}
export const header = (raw, name) => parse(raw).headers.get(name.toLowerCase()) || ''
```

- [ ] **Step 5: 实现 mapper.mjs**

```js
import { convert } from 'html-to-text'
export const normSubject = s => String(s || '').replace(/^(re|fwd|fw|答复|转发)\s*[:：]\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase()
const addr = a => (a || []).map(x => x.address.toLowerCase())
export function buildThreads(rawMsgs, account, ownEmail) {
  const own = ownEmail.toLowerCase()
  const parent = new Map(), byId = new Map()
  const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x }
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
  for (const m of rawMsgs) { byId.set(m.messageId, m); parent.set(m.messageId, m.messageId) }
  for (const m of rawMsgs) {
    const up = m.inReplyTo || (m.references || []).slice(-1)[0]
    if (up && byId.has(up)) union(m.messageId, up)
  }
  const subjRoot = new Map()
  for (const m of rawMsgs) {
    if (m.inReplyTo || (m.references || []).length) continue
    const k = normSubject(m.subject)
    if (subjRoot.has(k)) union(m.messageId, subjRoot.get(k)); else subjRoot.set(k, m.messageId)
  }
  const groups = new Map()
  for (const m of rawMsgs) {
    const r = find(m.messageId)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r).push(m)
  }
  const threads = [], contacts = new Map()
  for (const [root, msgs] of groups) {
    msgs.sort((a, b) => a.date - b.date)
    const parts = new Set()
    for (const m of msgs) for (const a of [...addr(m.from ? [m.from] : []), ...addr(m.to), ...addr(m.cc)]) if (a !== own) parts.add(a)
    for (const m of msgs) if (m.from && m.from.address.toLowerCase() !== own && !contacts.has(m.from.address)) contacts.set(m.from.address, { address: m.from.address, name: m.from.name || m.from.address.split('@')[0], saved: false })
    const list = [...parts]
    threads.push({
      id: `${account}:${root}`, account,
      type: list.length === 1 ? 'single' : 'group',
      ...(list.length === 1 ? { peer: list[0] } : { members: list, name: normSubject(msgs[0].subject) || '群聊' }),
      unread: msgs.filter(m => !m.flags.includes('\\Seen')).length,
      messages: msgs.map(m => ({ id: m.messageId, from: m.from.address.toLowerCase(), fromName: m.from.name, to: addr(m.to), cc: addr(m.cc), subject: m.subject, body: m.text != null ? m.text : (m.html ? convert(m.html, { wordwrap: false }) : ''), ts: m.date, attachments: m.attachments || [] })),
    })
  }
  threads.sort((a, b) => (b.messages.at(-1)?.ts || 0) - (a.messages.at(-1)?.ts || 0))
  return { threads, contacts: [...contacts.values()] }
}
```

- [ ] **Step 6: 跑确认通过**：`node --test test/mapper.test.mjs test/providers.test.mjs` → 8 pass。
- [ ] **Step 7: Commit**：`git add mailmessage-h5/server/providers.mjs mailmessage-h5/server/mime.mjs mailmessage-h5/server/mapper.mjs mailmessage-h5/server/test/mapper.test.mjs mailmessage-h5/server/test/providers.test.mjs && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(server): 服务商预设/PKCE + mime 解析 + 邮件线程映射器"`

---

### Task 3: mock IMAP/SMTP 服务器（测试基础设施）

**Files:**
- Create: `server/test/mock-mail-server.mjs`、`server/test/mock.test.mjs`

**Interfaces:**
- Produces: `startMock({imapPort,smtpPort}) → Promise<{imapPort,smtpPort,sent:[rawStrings],storeLog:[{uid,add,fl}],inject(raw),resetUidValidity(),failNextAuth(),close()}>`。IMAP 子集：CAPABILITY/LOGIN/SELECT(INBOX|Sent)/FETCH(UID FLAGS BODY[])/STORE/IDLE/LOGOUT；UIDVALIDITY 初始 1（`resetUidValidity()` 置 2 模拟变化）；SMTP 子集：EHLO/MAIL/RCPT/DATA/QUIT（明文 loopback，无 TLS）。fixture：3 封 INBOX（refs 链 2 封 + 群发 1 封，m1/m3 未读）+ 1 封 Sent。控制口即导出函数（同进程调用，无需网络控制端口）。

- [ ] **Step 1: 写失败测试** `server/test/mock.test.mjs`

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { startMock } from './mock-mail-server.mjs'
test('imapflow 能登录/拉取/STORE；nodemailer 能发', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const client = new ImapFlow({ host: '127.0.0.1', port: mock.imapPort, secure: false, auth: { user: 'me@x.com', pass: 'any' }, logger: false })
  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  const got = []
  for await (const m of client.fetch('1:*', { uid: true, flags: true, source: true })) got.push(m)
  assert.equal(got.length, 3)
  assert.ok(got.some(m => !m.flags.has('\\Seen')))
  await client.messageFlagsAdd({ uid: got[0].uid }, ['\\Seen'])
  lock.release()
  await client.logout()
  const tx = nodemailer.createTransport({ host: '127.0.0.1', port: mock.smtpPort, secure: false })
  const info = await tx.sendMail({ from: 'me@x.com', to: 'peer@x.com', subject: 'T', text: 'B' })
  assert.match(info.messageId, /@/)
  assert.equal(mock.sent.length, 1)
  await mock.close()
})
```

- [ ] **Step 2: 跑确认失败**：`node --test test/mock.test.mjs` → FAIL（模块不存在）。
- [ ] **Step 3: 实现 mock-mail-server.mjs**（node:net 行协议；fixture 与命令归一如下，完整可执行）

```js
import net from 'node:net'
const mail = ({ from = 'Peer <peer@x.com>', to = 'me@x.com', subject = 'Hi', mid = '<m1@x>', extra = [], body = 'hello' }) =>
  [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: Thu, 19 Nov 2026 01:00:00 +0000`, `Message-ID: ${mid}`, ...extra, 'Content-Type: text/plain', '', body, ''].join('\r\n')
export function startMock({ imapPort = 0, smtpPort = 0 } = {}) {
  const boxes = {
    INBOX: [
      { uid: 1, flags: new Set(), raw: mail({}) },
      { uid: 2, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<m2@x>', extra: ['In-Reply-To: <m1@x>'] }) },
      { uid: 3, flags: new Set(), raw: mail({ to: 'me@x.com, b@x.com', subject: '周末徒步', mid: '<m3@x>' }) },
    ],
    Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<s1@x>' }) }],
  }
  let uidValidity = 1, failAuth = false, idleTag = 'idle'
  const sent = [], storeLog = [], idleSockets = new Set()
  const imap = net.createServer(sock => {
    let box = null, buf = ''
    const send = s => sock.write(s + '\r\n')
    send('* OK [CAPABILITY IMAP4rev1 IDLE] mock ready')
    sock.on('data', d => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (line.toUpperCase().endsWith(' DONE')) { idleSockets.delete(sock); send(`${idleTag} OK`); continue }
        const m = line.match(/^(\S+)\s+(UID\s+)?(\w+)(?:\s+(.*))?$/i)
        if (!m) continue
        const [, tag, uidPrefix, cmdRaw, args = ''] = m
        const cmd = cmdRaw.toUpperCase()
        if (cmd === 'CAPABILITY') { send('* CAPABILITY IMAP4rev1 IDLE'); send(`${tag} OK`) }
        else if (cmd === 'LOGIN') { if (failAuth) { failAuth = false; send(`${tag} NO auth failed`) } else send(`${tag} OK`) }
        else if (cmd === 'SELECT') {
          box = boxes[args.replace(/"/g, '')] || boxes.INBOX
          send(`* ${box.length} EXISTS`); send('* 0 RECENT')
          send(`* OK [UIDVALIDITY ${uidValidity}]`); send(`* OK [UIDNEXT ${Math.max(...box.map(x => x.uid)) + 1}]`)
          send(`${tag} OK [READ-WRITE]`)
        }
        else if (cmd === 'FETCH') {
          const seq = args.split(' ')[0]
          const items = box.map((mm, idx) => ({ mm, idx })).filter(({ mm, idx }) => seq === '1:*' || (uidPrefix ? String(mm.uid) === seq : String(idx + 1) === seq))
          for (const { mm, idx } of items) send(`* ${idx + 1} FETCH (UID ${mm.uid} FLAGS (${[...mm.flags].join(' ')}) BODY[] {${Buffer.byteLength(mm.raw)}}\r\n${mm.raw})`)
          send(`${tag} OK`)
        }
        else if (cmd === 'STORE') {
          const [seq, op, ...fl] = args.split(' ')
          const add = op.toUpperCase().includes('+')
          const flags = fl.join(' ').replace(/[()]/g, '').split(' ').filter(Boolean)
          const mm = box.find(x => String(x.uid) === seq)
          for (const f of flags) add ? mm.flags.add(f) : mm.flags.delete(f)
          storeLog.push({ uid: mm.uid, add, fl: flags })
          send(`* ${box.indexOf(mm) + 1} FETCH (FLAGS (${[...mm.flags].join(' ')}))`); send(`${tag} OK`)
        }
        else if (cmd === 'IDLE') { idleTag = tag; idleSockets.add(sock); send('+ idling') }
        else if (cmd === 'LOGOUT') { send('* BYE'); send(`${tag} OK`); sock.end() }
        else send(`${tag} OK`)
      }
    })
  })
  const smtp = net.createServer(sock => {
    let inData = false, data = ''
    sock.write('220 mock smtp\r\n')
    sock.on('data', d => {
      const s = d.toString('utf8')
      if (inData) {
        data += s
        const e = data.indexOf('\r\n.\r\n')
        if (e >= 0) { sent.push(data.slice(0, e)); inData = false; sock.write('250 OK\r\n') }
        return
      }
      for (const line of s.split('\r\n').filter(Boolean)) {
        const C = line.split(' ')[0].toUpperCase()
        if (C === 'EHLO' || C === 'HELO') sock.write('250-mock\r\n250 OK\r\n')
        else if (C === 'DATA') { inData = true; data = ''; sock.write('354 go\r\n') }
        else if (C === 'QUIT') { sock.write('221 bye\r\n'); sock.end() }
        else sock.write('250 OK\r\n')
      }
    })
  })
  return new Promise(res => imap.listen(imapPort, '127.0.0.1', () => smtp.listen(smtpPort, '127.0.0.1', () => res({
    imapPort: imap.address().port, smtpPort: smtp.address().port, sent, storeLog,
    inject(raw) { boxes.INBOX.push({ uid: Math.max(...boxes.INBOX.map(x => x.uid)) + 1, flags: new Set(), raw }); for (const s of idleSockets) s.write(`* ${boxes.INBOX.length} EXISTS\r\n`) },
    resetUidValidity() { uidValidity = 2 },
    failNextAuth() { failAuth = true },
    close: () => new Promise(r => { for (const s of idleSockets) s.destroy(); imap.close(() => smtp.close(r)) }),
  }))))
}
```
- [ ] **Step 4: 跑确认通过**：`node --test test/mock.test.mjs` → 1 pass（imapflow/nodemailer 真客户端握手成功）。
- [ ] **Step 5: Commit**：`git add mailmessage-h5/server/test/mock-mail-server.mjs mailmessage-h5/server/test/mock.test.mjs && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "test(server): mock IMAP/SMTP 服务器（imapflow/nodemailer 真客户端可握手）"`

---

### Task 4: sync 引擎（水位/首拉/IDLE/重连/已读）

**Files:**
- Create: `server/sync.mjs`、`server/test/sync.test.mjs`

**Interfaces:**
- Consumes: `vault.getSecret/getOAuth/updateOAuth/getMeta`、`PRESETS`、`providers.refreshToken`、`mime.parse`、mock 的 inject/resetUidValidity/failNextAuth。
- Produces: `createSync() → engine`（EventEmitter）：`engine.start(accountId)`、`engine.stop(accountId)`、`engine.rawOf(accountId) → rawMsg[]`（已含 envelope 字段：messageId/from/to/cc/subject/date/flags/references/inReplyTo/text/html/attachments）、`engine.markRead(accountId, messageIds[])`（api 侧由线程 messages 取 id 列表传入）、`engine.status(accountId) → 'syncing'|'ready'|'offline'|'reauth'`；事件 `changed(accountId)`、`status(accountId,status)`、`reauth(accountId)`。rawMsg 的 headers→字段提取在 sync 内用 `mime.parse` + 地址解析 helper `parseAddrList(v)`（`"Name" <a@b>, c@d>` → [{address,name}]）。state.json 水位 `{[accountId]:{[folder]:{uidValidity,lastUid}}}`，目录同 vault（env 覆盖）。oauth2 账户 access 过期先经 `providers.refreshToken`（Task 2 已定义）刷新并 `vault.updateOAuth`；clientId 取 `vault.getMeta`（Task 1 已定义）。

- [ ] **Step 1: 写失败测试** `server/test/sync.test.mjs`

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'sync-'))
process.env.MAILMSG_MOCK = '1'
const { startMock } = await import('./mock-mail-server.mjs')
const vault = await import('../vault.mjs')
const { createSync } = await import('../sync.mjs')
const { once } = await import('node:events')
test('首拉→水位→IDLE 增量→已读→UIDVALIDITY 重置', async () => {
  const mock = await startMock({})
  process.env.MAILMSG_MOCK_IMAP_PORT = String(mock.imapPort)
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  const changed = once(eng, 'changed')
  await eng.start(rec.id)
  await changed
  assert.equal(eng.rawOf(rec.id).length, 4) // INBOX 3 + Sent 1
  const p = once(eng, 'changed')
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: New\r\nMessage-ID: <m9@x>\r\nDate: Thu, 19 Nov 2026 02:00:00 +0000\r\n\r\nnew body\r\n')
  await p
  assert.equal(eng.rawOf(rec.id).length, 5)
  await eng.markRead(rec.id, ['<m1@x>'])
  assert.ok(mock.storeLog.some(s => s.add && s.fl.includes('\\Seen')))
  mock.resetUidValidity()
  const p2 = once(eng, 'changed')
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: Again\r\nMessage-ID: <m10@x>\r\nDate: Thu, 19 Nov 2026 03:00:00 +0000\r\n\r\nx\r\n')
  await p2
  assert.ok(eng.rawOf(rec.id).some(m => m.messageId === '<m10@x>'))
  eng.stop(rec.id); await mock.close()
})
```

- [ ] **Step 2: 跑确认失败**：`node --test test/sync.test.mjs` → FAIL（sync.mjs 不存在）。
- [ ] **Step 3: 实现 sync.mjs**（完整可执行；真实服务商 TLS 走 ImapFlow 默认证书校验，不做任何禁用）

```js
import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import * as vault from './vault.mjs'
import { PRESETS, refreshToken } from './providers.mjs'
import { parse } from './mime.mjs'

const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const loadState = () => existsSync(join(DIR, 'state.json')) ? JSON.parse(readFileSync(join(DIR, 'state.json'), 'utf8')) : {}
const saveState = s => { mkdirSync(DIR, { recursive: true }); writeFileSync(join(DIR, 'state.json'), JSON.stringify(s, null, 2)) }
export const parseAddrList = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/)
  return m ? { address: m[2].trim().toLowerCase(), name: (m[1] || '').trim() } : { address: s.toLowerCase(), name: '' }
})
const FOLDERS = ['INBOX', 'Sent']
const isAuthErr = e => e.authenticationFailed || /authenticationfailed|invalid credentials|auth/i.test(e.message || '')

export function createSync() {
  const eng = new EventEmitter()
  const runs = new Map()
  const state = loadState()
  const authFor = async rec => {
    if (rec.kind !== 'oauth2') return { user: rec.email, pass: vault.getSecret(rec.id) }
    let o = vault.getOAuth(rec.id)
    if (o.expiresAt < Date.now() + 60e3) {
      const t = await refreshToken(rec.provider, vault.getMeta(rec.id).clientId, o.refresh)
      vault.updateOAuth(rec.id, t)
      o = { ...o, ...t }
    }
    return { user: rec.email, accessToken: o.access }
  }
  const pull = async (run, rec, folder) => {
    const lock = await run.client.getMailboxLock(folder)
    try {
      const mb = run.client.mailbox
      const w = ((state[rec.id] ||= {})[folder] ||= { uidValidity: mb.uidValidity, lastUid: 0 })
      const initial = w.lastUid === 0
      if (w.uidValidity !== mb.uidValidity) { w.uidValidity = mb.uidValidity; w.lastUid = 0; run.raw = run.raw.filter(m => m.folder !== folder) }
      const cutoff = Date.now() - 30 * 864e5
      const range = w.lastUid ? `${w.lastUid + 1}:*` : '1:*'
      for await (const m of run.client.fetch(range, { uid: true, flags: true, source: true })) {
        if (m.uid <= w.lastUid) continue
        const p = parse(m.source)
        const h = p.headers
        const date = Date.parse(h.get('date') || '') || Date.now()
        w.lastUid = Math.max(w.lastUid, m.uid)
        if (initial && date < cutoff) continue
        run.raw.push({
          folder, uid: m.uid,
          messageId: h.get('message-id') || `<uid${m.uid}@${rec.id}>`,
          from: parseAddrList(h.get('from'))[0] || { address: '', name: '' },
          to: parseAddrList(h.get('to')), cc: parseAddrList(h.get('cc')),
          subject: h.get('subject') || '', date, flags: [...m.flags],
          references: (h.get('references') || '').match(/<[^>]+>/g) || [],
          inReplyTo: (h.get('in-reply-to') || '').match(/<[^>]+>/)?.[0] || '',
          text: p.text, html: p.html, attachments: p.attachments,
        })
      }
      const inFolder = run.raw.filter(m => m.folder === folder)
      if (inFolder.length > 200) {
        const drop = new Set(inFolder.slice(0, inFolder.length - 200).map(m => m.messageId))
        run.raw = run.raw.filter(m => !drop.has(m.messageId))
      }
      saveState(state)
    } finally { lock.release() }
  }
  const scheduleReconnect = (rec, run) => {
    if (run.stopped) return
    run.status = 'offline'; eng.emit('status', rec.id, 'offline')
    run.delay = Math.min((run.delay || 1000) * 2, 60000)
    run.timer = setTimeout(async () => {
      try { await connect(rec, run); run.delay = 1000 }
      catch (e) { if (isAuthErr(e)) { run.status = 'reauth'; eng.emit('status', rec.id, 'reauth'); eng.emit('reauth', rec.id) } else scheduleReconnect(rec, run) }
    }, run.delay)
  }
  const connect = async (rec, run) => {
    run.client = new ImapFlow({ ...PRESETS[rec.provider].imap, auth: await authFor(rec), logger: false })
    run.client.on('error', () => {})
    run.client.on('close', () => { if (!run.stopped) scheduleReconnect(rec, run) })
    await run.client.connect()
    run.status = 'syncing'; eng.emit('status', rec.id, 'syncing')
    for (const f of FOLDERS) await pull(run, rec, f)
    run.status = 'ready'; eng.emit('status', rec.id, 'ready')
    eng.emit('changed', rec.id)
    run.client.on('exists', async () => { try { await pull(run, rec, 'INBOX'); eng.emit('changed', rec.id) } catch { /* close 事件接管重连 */ } })
    run.client.idle().catch(() => {})
  }
  const start = async accountId => {
    const rec = { ...vault.list().find(r => r.id === accountId), ...vault.getMeta(accountId) }
    const run = { raw: [], status: 'syncing', stopped: false, delay: 1000 }
    runs.set(accountId, run)
    try { await connect(rec, run) }
    catch (e) { if (isAuthErr(e)) { run.status = 'reauth'; eng.emit('status', accountId, 'reauth'); eng.emit('reauth', accountId) } else scheduleReconnect(rec, run) }
  }
  const stop = accountId => {
    const run = runs.get(accountId)
    if (!run) return
    run.stopped = true; clearTimeout(run.timer)
    run.client?.logout().catch(() => {})
    runs.delete(accountId)
  }
  const markRead = async (accountId, messageIds) => {
    const run = runs.get(accountId)
    const uids = run.raw.filter(m => m.folder === 'INBOX' && messageIds.includes(m.messageId) && !m.flags.includes('\\Seen')).map(m => m.uid)
    if (!uids.length) return
    const lock = await run.client.getMailboxLock('INBOX')
    try { await run.client.messageFlagsAdd({ uid: uids.join(',') }, ['\\Seen']) } finally { lock.release() }
    for (const m of run.raw) if (uids.includes(m.uid)) m.flags.push('\\Seen')
    eng.emit('changed', accountId)
  }
  return Object.assign(eng, { start, stop, markRead, rawOf: id => runs.get(id)?.raw || [], status: id => runs.get(id)?.status || 'offline' })
}
```
- [ ] **Step 4: 跑确认通过**：`node --test test/sync.test.mjs` → 1 pass；回归 `node --test test/` 全绿。
- [ ] **Step 5: Commit**：`git add mailmessage-h5/server/sync.mjs mailmessage-h5/server/test/sync.test.mjs && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(server): sync 引擎（水位/IDLE/退避重连/已读/UIDVALIDITY 重置）"`

---

### Task 5: API 路由 + SSE + OAuth 回调 + 入口（集成全链路）

**Files:**
- Create: `server/api.mjs`、`server/index.mjs`、`server/test/api.test.mjs`

**Interfaces:**
- Consumes: vault、providers、mapper.buildThreads、createSync。
- Produces: `createApp({engine}) → express app`（供测试 supertest-free：用 `app.listen(0)` + global fetch）；`index.mjs` 默认端口 8787（env PORT 可改但 OAuth 提示失效）、CORS 白名单、`dist/` 存在则静态服务、`/api` 挂载。路由与错误码严格按 spec §2.1/§8。SSE：`GET /api/events` 写 `event: mail-new|sync-status|reauth-needed\ndata: JSON\n\n`，订阅 engine 事件，res close 时 unsubscribe。send：nodemailer transport 按 preset smtp + auth（oauth2 走 XOAUTH2 `{type:'OAuth2',user,accessToken}`）；`inReplyTo`/`references` 透传；返回 `{messageId: info.messageId}`。bind：assertKind → ImapFlow 试连（login+logout）→ vault.add → engine.start → 201 {account}。oauth/start：pkce + state 存 Map（10min TTL）→ {url,state}；callback：state 校验 → exchangeCode → 试连 → vault.add(kind oauth2, clientId) → engine.start → 302 重定向 `/#/?entered=1&tab=me`。threads：`mapper.buildThreads(engine.rawOf(acc), acc, email)`；threads/:id/messages 同取单线程；read：取该线程 `messages.map(m => m.id)` → `engine.markRead(acc, ids)`。

- [ ] **Step 1: 写失败测试** `server/test/api.test.mjs`（起 mock + createApp listen(0)，fetch 全链路）

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'api-'))
process.env.MAILMSG_MOCK = '1'
const { startMock } = await import('./mock-mail-server.mjs')
const { createSync } = await import('../sync.mjs')
const { createApp } = await import('../api.mjs')
test('绑定→线程→发信→已读→SSE 全链路 + 错误归一 + mock 门禁', async () => {
  const mock = await startMock({})
  process.env.MAILMSG_MOCK_IMAP_PORT = String(mock.imapPort)
  process.env.MAILMSG_MOCK_SMTP_PORT = String(mock.smtpPort)
  const app = createApp({ engine: createSync() })
  const srv = app.listen(0, '127.0.0.1')
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  let r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'qq', email: 'me@x.com', kind: 'authcode', secret: 'x' }) })
  assert.equal(r.status, 400); assert.ok(['AUTH_FAILED', 'NETWORK'].includes(r.body.code)) // qq 真 host 不可达→NETWORK；凭据错→AUTH_FAILED
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })
  assert.equal(r.status, 201)
  const acc = r.body.id
  r = await J('/api/threads?account=' + acc)
  assert.equal(r.body.threads.length, 3)
  const t = r.body.threads.find(x => x.type === 'group')
  assert.ok(t)
  r = await J('/api/send', { method: 'POST', body: JSON.stringify({ account: acc, to: ['peer@x.com'], cc: [], subject: 'T', body: 'B' }) })
  assert.equal(r.status, 200); assert.match(r.body.messageId, /@/)
  assert.equal(mock.sent.length, 1)
  r = await J(`/api/threads/${encodeURIComponent(t.id)}/read`, { method: 'POST' })
  assert.equal(r.status, 200)
  const ev = fetch(base + '/api/events')
  const reader = (await ev).body.getReader()
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: Push\r\nMessage-ID: <p1@x>\r\nDate: Thu, 19 Nov 2026 04:00:00 +0000\r\n\r\npush\r\n')
  const { value } = await reader.read()
  assert.match(new TextDecoder().decode(value), /mail-new/)
  reader.cancel()
  delete process.env.MAILMSG_MOCK
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'z@x.com', kind: 'authcode', secret: 'x' }) })
  assert.equal(r.body.code, 'VALIDATION')
  process.env.MAILMSG_MOCK = '1'
  srv.close(); await mock.close()
})
```

（bind/oauth 试连的错误归一：`e.authenticationFailed || /auth/i.test(e.message)` → `{code:'AUTH_FAILED'}`，其余连接类错误 → `{code:'NETWORK'}`，再走 fail helper。）
- [ ] **Step 2: 跑确认失败**：`node --test test/api.test.mjs` → FAIL。
- [ ] **Step 3: 实现 api.mjs + index.mjs**（错误归一 helper：`const fail=(res,e,st=400)=>res.status(st).json({code:e.code||'SERVER',message:e.message,hint:HINTS[e.code]||'请稍后重试'})`；HINTS 中文可行动文案表：AUTH_FAILED→'请确认已开通 IMAP/SMTP 并使用授权码（非登录密码）；Gmail 需应用专用密码或 OAuth'；NETWORK→'检查网络后重试；国内连接 Gmail 可能需要代理'；SMTP_FAILED→'发送失败，草稿已保留，可重试'；REAUTH_NEEDED→'授权已过期，请在绑定页重新授权'；VALIDATION→按 message。CORS middleware：Origin 匹配 `^http://(localhost|127\.0\.0\.1)(:\d+)?$` 才设 ACAO。index.mjs：`app.use(express.static(dist))` 当 existsSync；listen(+(process.env.PORT||8787),'127.0.0.1')，启动日志不打印任何凭据）。
- [ ] **Step 4: 跑确认通过**：`node --test test/api.test.mjs` → 1 pass；`node --test test/` 全绿。
- [ ] **Step 5: Commit**：`git add mailmessage-h5/server/api.mjs mailmessage-h5/server/index.mjs mailmessage-h5/server/test/api.test.mjs && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(server): API/SSE/OAuth loopback 回调 + 集成全链路测试"`

---

### Task 6: 前端 api.js + live-adapter + store 模式路由

**Files:**
- Create: `mailmessage-h5/src/api.js`、`mailmessage-h5/src/live-adapter.js`、`mailmessage-h5/src/live-adapter.test.mjs`
- Modify: `mailmessage-h5/src/store.js`（sendMail:361、sendReply:384、markReadToggle:397、simulateReply:340、boot/hash 解析段、save:178 附近 mode 持久化）、`mailmessage-h5/vite.config.js`（server.proxy）、`mailmessage-h5/package.json`（scripts.test）

**Interfaces:**
- Consumes: 后端 API（Task 5）。
- Produces: `api.req(path,{method,body}) → json`（!ok throw {code,message,hint}）；`api.events({onMail,onStatus,onReauth}) → closeFn`（EventSource 退避 1s×2≤30s）；`api.getMode()/setMode(m)`（localStorage `mailmessage-mode`）；`adapter.hydrate(state,{accounts,threads,contacts}) → {accounts,threads,contacts}`（accounts 映射 {id,email,provider,primary:i===0,color:AV_COLORS[i%10]}；overlay 按 thread.id 从旧 state 保留 pinned/muted/draftData/draftTs；contacts 合并去重 address）。store live 分支：boot hydrate；sendMail/sendReply live 走 api.req 后乐观追加（messageId 用返回值）；失败 toast(hint) 且**不丢草稿**；markReadToggle live 走 api；simulateReply 与 18s 模拟来信 live 直接 return。

- [ ] **Step 1: 写失败测试** `src/live-adapter.test.mjs`（node:test，纯函数）

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hydrate } from './live-adapter.js'
test('hydrate 保留 overlay + accounts 映射 + contacts 去重', () => {
  const old = { accounts: [], threads: [{ id: 'a1:<m1@x>', pinned: true, muted: false, draftData: { subject: 'D' }, messages: [] }], contacts: [{ address: 'peer@x.com', name: '旧名', saved: true }] }
  const out = hydrate(old, { accounts: [{ id: 'a1', email: 'me@x.com', provider: 'mock' }], threads: [{ id: 'a1:<m1@x>', type: 'single', peer: 'peer@x.com', messages: [{ id: '<m1@x>' }], unread: 1 }], contacts: [{ address: 'peer@x.com', name: '新名', saved: false }, { address: 'b@x.com', name: 'B', saved: false }] })
  assert.equal(out.threads[0].pinned, true)
  assert.deepEqual(out.threads[0].draftData, { subject: 'D' })
  assert.equal(out.accounts[0].primary, true)
  assert.equal(out.contacts.find(c => c.address === 'peer@x.com').saved, true) // 已存联系人不被陌生人覆盖
  assert.equal(out.contacts.length, 2)
})
```

- [ ] **Step 2: 跑确认失败**：`cd mailmessage-h5 && node --test src/live-adapter.test.mjs` → FAIL。
- [ ] **Step 3: 实现 live-adapter.js + api.js**（api.js：`const BASE='/api'`；req 解析 error body 透传；events 用 EventSource，onerror close+setTimeout 重连退避；getMode 默认 'demo'）。
- [ ] **Step 4: 跑 adapter 测试通过** → 1 pass。
- [ ] **Step 5: 改 store.js**（锚点：`export function sendMail()` 361 行起、`sendReply` 384、`markReadToggle` 397、`simulateReply` 340；boot 段用 grep `location.hash` 定位）：顶部 import { req, events, getMode }、{ hydrate }；`export const mode = () => getMode()`；boot 内 hash 解析后：`if (getMode()==='live') { const [a,t] = await Promise.all([req('/accounts'),req('/threads')]); const h = hydrate(state, {accounts:a, threads:t.threads, contacts:t.contacts}); Object.assign(state,h); ui.sync='syncing'; events({ onMail: async()=>{ const t=await req('/threads'); Object.assign(state, hydrate(state,{accounts:state.accounts,threads:t.threads,contacts:t.contacts})); emit() }, onStatus:s=>{ui.sync=s;emit()}, onReauth:()=>{ui.sync='reauth';emit()} }) }`（boot 改 async 或 .then 链，保持 demo 同步路径不变）；sendMail 开头 `if (getMode()==='live') { …api.req('/send',…) 成功乐观追加+emit；catch e→toast(e.hint||e.message) 且 return（草稿保留）}`；sendReply/markReadToggle 同模式；simulateReply 首行 `if (getMode()==='live') return`；18s 来信 timer 回调首行同 guard。
- [ ] **Step 6: vite.config.js 加 proxy**：`server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } } }`（保留现有 base/react 配置）；package.json scripts 加 `"test": "node --test src/"`。
- [ ] **Step 7: demo 回归**：`npm run build` 成功；headless 快速抽查 demo 启动（复用既有探针：`#/?entered=1&theme=paper&tab=chats` 线程数=种子数）。
- [ ] **Step 8: Commit**：`git add mailmessage-h5/src/api.js mailmessage-h5/src/live-adapter.js mailmessage-h5/src/live-adapter.test.mjs mailmessage-h5/src/store.js mailmessage-h5/vite.config.js mailmessage-h5/package.json && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(h5): live 模式适配层 + store 动作路由（demo 零变化）"`

---

### Task 7: 绑定页 UI + 同步状态 + live edge must 态

**Files:**
- Modify: `mailmessage-h5/src/views/MeViews.jsx`（绑定邮箱视图）、`mailmessage-h5/src/views/Main.jsx`（导航副标题/骨架/横幅）、`mailmessage-h5/src/views/Compose.jsx`（发送 loading-submit）、`mailmessage-h5/src/ui.jsx`（Skeleton/Banner）、`mailmessage-h5/src/theme.css`（新组件样式，三主题令牌）、`mailmessage-h5/src/views/Login.jsx` 或设置视图（mode 开关入口：设置→「数据模式」整行 Cell + Switch，文案 演示数据/真实邮箱）

**Interfaces:**
- Consumes: api.req/events/getMode/setMode、store.ui.sync。
- Produces: 绑定页表单（provider Select→kind Select 按 PRESETS kinds 前端镜像常量、email Input、secret Input type=password、OAuth 区 clientId Input + 「去授权」按钮 → req('/oauth/start') 后 location.assign(url)）；已绑定列表（email/provider/状态 + 解绑确认 Dialog）；live 未绑定空态 CTA；Main 副标题 sync 状态文案（同步中/离线/需重新授权）；threads 加载骨架；离线 Banner + 重试；Compose 发送中 disabled+spinner。

- [ ] **Step 1: ui.jsx 增 Skeleton/Banner**（Skeleton：3 行 shimmer 块，class `mm-skeleton`；Banner：`mm-banner` + 文案 + 可选 action 按钮；样式用 var(--primary-soft)/var(--ink-3)/var(--grad-inbox) 等既有令牌，三主题自动适配；shimmer 动画尊重 prefers-reduced-motion）。
- [ ] **Step 2: MeViews 绑定页扩展**（现有「绑定新邮箱」promptDialog 流程在 live 模式替换为整页表单视图 `bindLive`：push('bindLive')；demo 模式原流程不变；表单实时校验 isEmail + secret 非空；提交 req POST /accounts → 成功 toast + pop；AUTH_FAILED 显示 hint inline 红字 var(--red)）。
- [ ] **Step 3: Main.jsx live 态**（`mode()==='live' && ui.sync==='syncing' && !state.threads.length` → Skeleton；`ui.sync==='offline'` → Banner「网络 disconnected…缓存可读」+ 重试按钮 req('/threads')；副标题 `scopeLabel() + (live? ' · '+syncText : '')`；live 未绑定 → EmptyBox CTA「绑定第一个邮箱」push bindLive）。
- [ ] **Step 4: Compose 发送 loading-submit**（live 发送期间 state.ui.sending=true → sendbtn/NavTextBtn disabled + spinner class；成功/失败复位）。
- [ ] **Step 5: 设置 mode 开关**（MeViews 设置视图加 Cell「数据模式」sub=演示数据/真实邮箱 + Switch；切换 setMode + 提示需重启视图 → goMain('chats') + location.reload()）。
- [ ] **Step 6: 浏览器实测（live+mock）**：起 mock（node -e 调 startMock 常驻）+ `MAILMSG_MOCK=1 node server/index.mjs` + `npm run dev`；headless CDP：设置切 live → 绑定页填 mock/any → 列表出现 3 线程（单/群正确）→ 发信 → 气泡出现 → kill mock → 离线横幅 + 发送禁用 → 恢复 → 续拉。每步 DOM 断言 + 截图存 `spark-output/qa/shots/live-*.png`。
- [ ] **Step 7: demo 回归**：切回 demo 重载 → 种子/三主题/草稿横幅抽查与 v2 一致。
- [ ] **Step 8: Commit**：`git add mailmessage-h5/src/ui.jsx mailmessage-h5/src/theme.css mailmessage-h5/src/views/MeViews.jsx mailmessage-h5/src/views/Main.jsx mailmessage-h5/src/views/Compose.jsx && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "feat(h5): 绑定页/同步状态/live edge must 态（骨架/离线/发送中/空态）"`

---

### Task 8: e2e 固化 + 真服务商 checklist + 交付链更新

**Files:**
- Create: `mailmessage-h5/test/e2e-live.mjs`、`docs/real-provider-checklists.md`
- Modify: `mailmessage-h5/verification.json`（C32+）、`mailmessage-h5/DESIGN.md`（§12 live 模式）、`mailmessage-h5/README.md`（live 运行段）、`mailmessage-h5.zip`（重打包）、memory（project-mailchat-prototype-state.md）

**Interfaces:**
- Consumes: Task 3 mock、Task 5 server、Task 7 UI。
- Produces: 可重复跑的 e2e 脚本（node built-in WebSocket CDP；自起 mock+server+headless chrome fresh profile；断言 spec §9 八条 GWT 中浏览器可验六条 + demo 回归）；checklists 文档（QQ/163/Gmail/Outlook 各：开通步骤/凭据获取/绑定/收发/已读/新信推送/常见失败 hint）；verification 真连接项 `not_run` 标注。

- [ ] **Step 1: 写 e2e-live.mjs**（CDP helper：fetch /json/list → ws → Page.navigate/Runtime.evaluate/Emulation.setDeviceMetricsOverride；流程：localStorage 设 mode=live+entered → reload → API 绑定（page 内 fetch）→ reload → 断言线程数/群判定 → compose 真输入发信（native setter+input event，action/read 分两次 evaluate）→ 断言气泡 → mock.close 触发断网 → 断言横幅+发送 disabled → 重启 mock → 断言续拉 → 切 demo reload 断言种子数）。运行：`node test/e2e-live.mjs` 退出码 0=全过。
- [ ] **Step 2: 跑 e2e 确认全过**（失败则修 UI/adapter，不改断言迁就）。
- [ ] **Step 3: 写 docs/real-provider-checklists.md**（四家步骤 + 「凭据只进绑定页」红线 + OAuth client 创建引导 + 端口 8787 约束 + Gmail 网络提示）。
- [ ] **Step 4: verification.json 追加 C32–C37**（C32 vault/映射单测集成全绿计数；C33 mock 全链路 API 断言；C34 e2e 六条 GWT；C35 live edge 态截图清单；C36 demo 回归 31 项复核抽查；C37 真连接 not_run 声明）；checked_at 更新；build sha256 重算（npm run build 后）。
- [ ] **Step 5: DESIGN.md §12 + README live 段**（运行：`cd server && npm i && MAILMSG_MOCK=1 node index.mjs` 演示级真协议；生产 `node index.mjs` + 绑定页；模式开关位置；安全红线摘要）。
- [ ] **Step 6: 重打包 zip**（python zipfile，POSIX 路径，含 server/ 源码与测试、**不含 server/data/ 与 node_modules**；testzip + sha256 断言；hash 只进回复/memory 不进 zip 内 verification）。
- [ ] **Step 7: 更新 memory**（track-2 子项目 1 交付状态、e2e 命令、真连接 not_run、commit  hashes）。
- [ ] **Step 8: Commit**：`git add mailmessage-h5/test/e2e-live.mjs docs/real-provider-checklists.md mailmessage-h5/verification.json mailmessage-h5/DESIGN.md mailmessage-h5/README.md mailmessage-h5.zip && git -c user.name=sylvan -c user.email=sylvanxiao@outlook.com commit -m "test+docs: live e2e 固化 + 真服务商 checklist + 交付链更新（C32–C37）"`
- [ ] **Step 9: 向用户汇报**：e2e 证据 + zip hash + **真连接待用户提供凭据后按 checklist 执行**；push 与托管仍待单独授权。

---

## Self-Review 记录

- **Spec 覆盖**：§2 架构/API→T5；§3 凭据→T1；§4 预设/OAuth→T2+T5；§5 映射→T2+T4（附件元数据在 T2 mime.parse 直接实现并带测试）；§6 同步/发信→T4+T5；§7 前端/edge→T6+T7；§8 错误矩阵→T5 HINTS+T7 UI；§9 测试/验收→T3–T8；§10 限制→文档 T8；§11 不做→无任务（正确）。
- **占位符扫描**：T3 mock 与 T4 sync 均已补为完整可执行代码（fixture 字面量、FETCH/STORE/IDLE 命令归一、水位/首拉/重连/已读全链路）；原 T4 回补项（vault.clientId/getMeta、providers.refreshToken、mime.attachments）已前移至 T1/T2 并各带测试断言，无 TBD/TODO/骨架残留。
- **类型一致**：rawMsg 字段（folder/uid/messageId/from/to/cc/subject/date/flags/references/inReplyTo/text/html/attachments）在 T2 测试、T4 组装、T5 mapper 消费三处一致；thread.id=`${account}:${rootMessageId}` 一致；`markRead(accountId, messageIds[])` 在 T4 接口/测试与 T5 read 路由三处一致；vault clientId/getMeta 在 T1 定义、T4/T5 消费；api 错误码枚举与 spec 一致。
- **安全**：mock SMTP 为明文 loopback（secure:false），测试 transport 不带任何 TLS 禁用项；真实服务商 preset 全部走 ImapFlow/nodemailer 默认证书校验（outlook 587 为 STARTTLS，nodemailer secure:false 会自动升级，不禁用校验）。