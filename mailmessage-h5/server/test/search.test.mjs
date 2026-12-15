import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'search-'))
process.env.MAILMSG_MOCK = '1'
const { startMock, mail } = await import('./mock-mail-server.mjs')
const { terms, snippet, cacheSearch, hitOf } = await import('../search.mjs')
const { PRESETS } = await import('../providers.mjs')
const { createSync } = await import('../sync.mjs')
const { createApp } = await import('../api.mjs')
const vault = await import('../vault.mjs')

const withTimeout = (p, ms, label) => {
  let t
  return Promise.race([
    p,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout(${ms}ms): ${label}`)), ms) }),
  ]).finally(() => clearTimeout(t))
}
const waitStatus = (eng, id, want, ms = 8000) => withTimeout(new Promise(res => {
  if (eng.status(id) === want) { res(); return }
  const h = (acc, s) => { if (acc === id && s === want) { eng.off('status', h); res() } }
  eng.on('status', h)
}), ms, `status ${want}`)
const raw = (subject, body, opts = {}) => mail({ subject, body, ...opts })
// 一把邮箱：一封在最近 30 天内、一封在 2020 年（同步窗口之外）
const OLD = 'Wed, 01 Jan 2020 00:00:00 +0000'
const fixtureBox = () => ({
  INBOX: [
    { uid: 1, flags: new Set(), raw: raw('项目周报 Q3', '内含 KPI 数据，附件略') },
    { uid: 2, flags: new Set(['\\Seen']), raw: raw('午餐提醒', '楼下新开的面馆', { mid: '<old@x>', date: OLD }) },
  ],
  Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: raw('发件里的面馆话题', '那家面馆确实不错', { from: 'me@x.com', to: 'peer@x.com', mid: '<sold@x>', date: OLD }) }],
})
const bootEngine = async (t, opts) => {
  const m = await startMock(opts)
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  t.after(() => { eng.stop(rec.id); vault.remove(rec.id) })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  return { m, rec, eng }
}

test('纯函数：多词 AND、大小写与中文、命中排序与分页、附件名参与匹配', () => {
  const msgs = [
    { folder: 'INBOX', uid: 1, messageId: '<a>', subject: '项目周报 Q3', text: '内含 KPI 数据', date: 300, from: { address: 'Peer@X.com', name: '同事' }, to: [], cc: [], flags: [], attachments: [] },
    { folder: 'INBOX', uid: 2, messageId: '<b>', subject: '附件在这里', text: '没有关键词', date: 500, from: { address: 'b@x.com', name: '' }, to: [], cc: [], flags: ['\\Seen'], attachments: [{ name: 'KPI 明细.xlsx', size: 10 }] },
    { folder: 'INBOX', uid: 3, messageId: '<c>', subject: 'kpi 但更早', text: 'KPI 与周报都提到', date: 100, from: { address: 'c@x.com', name: '' }, to: [], cc: [], flags: [], attachments: [] },
  ]
  assert.deepEqual(terms('  KPI   周报 '), ['kpi', '周报'])
  assert.equal(cacheSearch(msgs, 'acc', '不存在的词').total, 0)
  const r = cacheSearch(msgs, 'acc', 'kpi 周报')
  assert.deepEqual(r.hits.map(h => h.uid), [1, 3], '两个词都要命中，且按时间倒序')
  assert.equal(cacheSearch(msgs, 'acc', 'kpi 周报', { limit: 1 }).hits.length, 1)
  assert.deepEqual(cacheSearch(msgs, 'acc', 'kpi', { offset: 2 }).hits.map(h => h.uid), [3], '翻页：单词命中 2、1、3 三封（按时间倒序）')
  assert.deepEqual(cacheSearch(msgs, 'acc', 'kpi', { offset: 9 }).hits, [], '翻过头是空页，不是报错')
  assert.equal(cacheSearch(msgs, 'acc', 'kpi').total, 3, 'total 是命中总数，与分页无关')
  assert.deepEqual(cacheSearch(msgs, 'acc', 'KPI 明细').hits.map(h => h.uid), [2], '附件名也是搜索域')
  const hit = r.hits[0]
  assert.equal(hit.account, 'acc')
  assert.equal(hit.from, 'peer@x.com', '命中记录里的地址一律小写')
  assert.equal(hit.seen, false)
  assert.ok(hit.snippet.includes('KPI'), `摘要应含命中词：${hit.snippet}`)
})

test('缓存搜索按 Message-ID 去重，同信收件/已发副本只计一封', () => {
  const msgs = [
    { folder: 'Sent', uid: 1, messageId: '<same@x>', subject: '自收发验收', text: '标记', date: 200, flags: ['\\Seen'] },
    { folder: 'INBOX', uid: 1, messageId: '<same@x>', subject: '自收发验收', text: '标记', date: 200, flags: [] },
  ]
  const r = cacheSearch(msgs, 'acc', '标记')
  assert.equal(r.total, 1)
  assert.equal(r.hits.length, 1)
  assert.equal(r.hits[0].folder, 'INBOX')
})

test('纯函数：摘要取命中处上下文、首尾加省略号；无正文（仅信头命中）时摘要为空', () => {
  const long = 'x'.repeat(200) + '关键词' + 'y'.repeat(200)
  const s = snippet({ text: long }, ['关键词'])
  assert.ok(s.startsWith('…') && s.endsWith('…'), s)
  assert.ok(s.includes('关键词'))
  assert.ok(s.length < 200)
  assert.equal(snippet({ text: '   多  空白\n\n一行 ' }, ['空白']), '多 空白 一行')
  assert.equal(snippet({ text: null, html: null }, ['x']), '', 'IMAP 命中只取了信头 → 没有正文可摘')
})

test('IMAP 搜索覆盖同步窗口之外的信；缓存里没有也不影响命中', async t => {
  const { m, rec, eng } = await bootEngine(t, { mailbox: fixtureBox() })
  t.after(() => m.close())
  assert.ok(!eng.rawOf(rec.id).some(x => x.messageId === '<old@x>'), '前提：2020 年那封在 30 天窗口之外，未被同步')
  const out = await withTimeout(eng.searchMessages(rec.id, { q: '面馆' }), 8000, 'search')
  assert.equal(out.source, 'imap')
  assert.equal(out.total, 2, '收件箱与已发送里各一封（窗口外也算）')
  assert.deepEqual(out.hits.map(h => h.uid).sort(), [1, 2])
  assert.ok(out.hits.every(h => h.synced === false), '窗口外的信标记未同步，前端据此说明要点开取全文')
  assert.ok(out.hits.every(h => h.snippet === ''), '没有正文字节就不编造摘要')
  assert.ok(out.hits.some(h => h.folder === 'Sent'))
  assert.equal((await eng.searchMessages(rec.id, { q: 'KPI' })).total, 1, '窗口内的信同样由 IMAP 命中')
})

test('IMAP 搜索也按 Message-ID 去重，同信收件/已发副本只计一封', async t => {
  const box = {
    INBOX: [{ uid: 1, flags: new Set(), raw: raw('重复搜索', '标记', { mid: '<same-search@x>' }) }],
    Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: raw('重复搜索', '标记', { from: 'me@x.com', to: 'peer@x.com', mid: '<same-search@x>' }) }],
  }
  const { m, rec, eng } = await bootEngine(t, { mailbox: box })
  t.after(() => m.close())
  const out = await withTimeout(eng.searchMessages(rec.id, { q: '标记' }), 8000, 'search duplicate')
  assert.equal(out.source, 'imap')
  assert.equal(out.total, 1)
  assert.equal(out.hits.length, 1)
  assert.equal(out.hits[0].folder, 'INBOX')
})

test('搜索命中点开：按 UID 把那封补进缓存并回整条会话', async t => {
  const { m, rec, eng } = await bootEngine(t, { mailbox: fixtureBox() })
  t.after(() => m.close())
  const out = await withTimeout(eng.searchMessages(rec.id, { q: '面馆' }), 8000, 'search')
  const hit = out.hits.find(h => h.folder === 'INBOX')
  assert.ok(hit)
  const opened = await withTimeout(eng.pullOne(rec.id, { folder: hit.folder, uid: hit.uid }), 8000, 'pullOne')
  assert.ok(opened.thread, JSON.stringify(opened))
  assert.equal(opened.thread.messages.length, 1)
  assert.equal(opened.thread.messages[0].subject, '午餐提醒')
  assert.ok(opened.thread.messages[0].body.includes('面馆'), '点开时取到的是整封，正文在')
  assert.ok(eng.rawOf(rec.id).some(x => x.messageId === '<old@x>'), '取回后进入同步缓存（重开不用再拉）')
  const again = await withTimeout(eng.searchMessages(rec.id, { q: '面馆' }), 8000, 'search again')
  assert.ok(again.hits.find(h => h.folder === 'INBOX').synced === true, '再搜一次这封已算同步在册，且带得上摘要')
  assert.ok(again.hits.find(h => h.folder === 'INBOX').snippet.includes('面馆'))
  assert.deepEqual((await eng.pullOne(rec.id, { folder: 'Trash', uid: 1 })).code, 'NOT_FOUND', '只允许本引擎同步过的文件夹')
  assert.deepEqual((await eng.pullOne(rec.id, { folder: 'INBOX', uid: 999 })).code, 'NOT_FOUND')
})

test('服务商不支持 SEARCH → 回落缓存搜，来源如实标 cache（只覆盖最近 30 天）', async t => {
  const { m, rec, eng } = await bootEngine(t, { mailbox: fixtureBox(), searchUnsupported: true })
  t.after(() => m.close())
  const out = await withTimeout(eng.searchMessages(rec.id, { q: '面馆' }), 8000, 'search')
  assert.equal(out.source, 'cache')
  assert.equal(out.total, 0, '窗口外那封缓存里没有 → 回落结果确实搜不到，这是必须向用户说明的差别')
  const inWindow = await eng.searchMessages(rec.id, { q: 'KPI' })
  assert.equal(inWindow.source, 'cache')
  assert.deepEqual(inWindow.hits.map(h => h.subject), ['项目周报 Q3'])
})

test('SEARCH 返回空但缓存已有命中 → 回落缓存，不能误报邮箱里没有', async t => {
  const { m, rec, eng } = await bootEngine(t, { mailbox: fixtureBox(), searchEmpty: true })
  t.after(() => m.close())
  const out = await withTimeout(eng.searchMessages(rec.id, { q: 'KPI' }), 8000, 'search false negative')
  assert.equal(out.source, 'cache')
  assert.equal(out.total, 1)
  assert.deepEqual(out.hits.map(h => h.subject), ['项目周报 Q3'])
})

test('空关键词 / 未知账户 / 未同步账户：错误码齐备，不抛异常', async t => {
  const { m, rec, eng } = await bootEngine(t, { mailbox: fixtureBox() })
  t.after(() => m.close())
  assert.deepEqual((await eng.searchMessages(rec.id, { q: '   ' })).code, 'QUERY_MISSING')
  assert.deepEqual((await eng.searchMessages('nope', { q: 'x' })).code, 'ACCOUNT_NOT_FOUND')
  eng.stop(rec.id)
  assert.deepEqual((await eng.searchMessages(rec.id, { q: 'x' })).code, 'ACCOUNT_NOT_FOUND')
})

test('HTTP /api/search + /api/threads 分页 + /api/threads/:id + /api/messages/open', async t => {
  const m = await startMock({ mailbox: fixtureBox() })
  PRESETS.mock.imap.port = m.imapPort
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  let id
  t.after(async () => {
    if (id) engine.stop(id)
    if (srv.listening) { srv.close(); srv.closeAllConnections() }
    await m.close()
  })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  id = (await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })).body.id
  await waitStatus(engine, id, 'ready')

  assert.equal((await J('/api/search?account=' + id)).status, 400, '缺 q → 400')
  assert.equal((await J('/api/search?account=nope&q=x')).status, 404, '未知账户')
  const scopeAll = await J(`/api/search?q=${encodeURIComponent('面馆')}`)
  assert.equal(scopeAll.status, 200)
  assert.equal(scopeAll.body.source, 'imap', '不带 account = 「全部邮箱」范围：逐账号搜再合并')
  assert.equal(scopeAll.body.hits.length, 2)
  const hit = await J(`/api/search?account=${id}&q=${encodeURIComponent('面馆')}`)
  assert.equal(hit.status, 200)
  assert.equal(hit.body.source, 'imap')
  assert.equal(hit.body.hits.length, 2)
  assert.ok(hit.body.hits[0].ts > 0 && !Number.isNaN(hit.body.hits[0].ts))
  const open = await J(`/api/messages/open?account=${id}&folder=INBOX&uid=2`)
  assert.equal(open.status, 200)
  assert.equal(open.body.thread.messages[0].subject, '午餐提醒')
  assert.equal((await J('/api/messages/open?account=' + id + '&folder=Trash&uid=2')).status, 404)
  assert.equal((await J('/api/messages/open?account=' + id + '&folder=INBOX&uid=abc')).status, 400)

  // 会话分页：limit=1 时 hasMore/nextCursor 齐备，游标能续上且不重不漏
  const p1 = await J(`/api/threads?account=${id}&limit=1`)
  assert.equal(p1.status, 200)
  assert.equal(p1.body.threads.length, 1)
  assert.equal(p1.body.hasMore, true)
  assert.ok(p1.body.nextCursor)
  const p2 = await J(`/api/threads?account=${id}&limit=10&before=${encodeURIComponent(p1.body.nextCursor)}`)
  assert.equal(p2.body.hasMore, false, '游标之后剩余不足一页')
  const ids = [...p1.body.threads, ...p2.body.threads].map(x => x.id)
  assert.equal(new Set(ids).size, ids.length, '分页之间不重复')
  assert.equal((await J(`/api/threads?account=${id}&limit=1&before=不存在`)).body.error ? 'hint' : 'ok', 'ok', '坏游标不得 500')
  // 单条会话：分页外的会话要能按 id 取回（前端点搜索结果/翻旧页时用）
  const one = await J(`/api/threads/${encodeURIComponent(p2.body.threads[0].id)}`)
  assert.equal(one.status, 200)
  assert.equal(one.body.thread.id, p2.body.threads[0].id)
  assert.equal((await J('/api/threads/mock:%3Cnope%3E')).status, 404)
})

test('hitOf：缺字段的历史条目不炸，时间缺省 0，附件计数只认有无', () => {
  const h = hitOf({ folder: 'INBOX', uid: 9 }, 'acc', ['x'])
  assert.equal(h.subject, '')
  assert.equal(h.ts, 0)
  assert.equal(h.hasAttachments, false)
  assert.equal(h.seen, false)
  assert.equal(h.synced, true, '缓存记录没标 synced 即视为在册')
})
