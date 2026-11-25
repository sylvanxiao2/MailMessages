import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import http from 'node:http'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'sync-'))
process.env.MAILMSG_MOCK = '1'
const { startMock, ATTACH_BYTES } = await import('./mock-mail-server.mjs')
// 偏差（brief 修正）：PRESETS.mock 在模块加载时读 env 端口，必须先起 mock、设 env，再动态 import sync/providers
const mock = await startMock({})
process.env.MAILMSG_MOCK_IMAP_PORT = String(mock.imapPort)
const vault = await import('../vault.mjs')
const { PRESETS } = await import('../providers.mjs')
const { createSync } = await import('../sync.mjs')
const { ImapFlow } = await import('imapflow')
const { once } = await import('node:events')

// 挂起保护：超时即失败，而不是拖死整个测试进程（同 mock.test.mjs）
const withTimeout = (p, ms, label) => {
  let t
  return Promise.race([
    p,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout(${ms}ms): ${label}`)), ms) }),
  ]).finally(() => clearTimeout(t))
}
const waitStatus = (eng, want, ms) => withTimeout(new Promise(res => {
  const h = (id, s) => { if (s === want) { eng.off('status', h); res() } }
  eng.on('status', h)
}), ms, `status ${want}`)
const rawMsg = (mid, subject, date = 'Fri, 20 Nov 2026 00:00:00 +0000') =>
  `From: peer@x.com\r\nTo: me@x.com\r\nSubject: ${subject}\r\nMessage-ID: ${mid}\r\nDate: ${date}\r\n\r\nbody\r\n`
const readState = () => JSON.parse(readFileSync(join(process.env.MAILMSG_DATA_DIR, 'state.json'), 'utf8'))
const freePort = async () => {
  const s = net.createServer()
  await new Promise(r => s.listen(0, '127.0.0.1', r))
  const p = s.address().port
  await new Promise(r => s.close(r))
  return p
}
const addAccount = () => vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })

test('首拉→水位→IDLE 增量→已读→UIDVALIDITY 重置', async t => {
  process.env.MAILMSG_MOCK_IMAP_PORT = String(mock.imapPort)
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await mock.close() }) // 失败路径也清理，避免重连定时器拖住进程
  const changed = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(changed, 8000, 'initial changed')
  assert.equal(eng.rawOf(rec.id).length, 4) // INBOX 3 + Sent 1
  const p = once(eng, 'changed')
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: New\r\nMessage-ID: <m9@x>\r\nDate: Thu, 19 Nov 2026 02:00:00 +0000\r\n\r\nnew body\r\n')
  await withTimeout(p, 8000, 'IDLE inject changed')
  assert.equal(eng.rawOf(rec.id).length, 5)
  await eng.markRead(rec.id, ['<m1@x>'])
  assert.ok(mock.storeLog.some(s => s.add && s.fl.includes('\\Seen')))
  mock.resetUidValidity()
  const p2 = once(eng, 'changed')
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: Again\r\nMessage-ID: <m10@x>\r\nDate: Thu, 19 Nov 2026 03:00:00 +0000\r\n\r\nx\r\n')
  await withTimeout(p2, 8000, 'inject after UIDVALIDITY reset')
  assert.ok(eng.rawOf(rec.id).some(m => m.messageId === '<m10@x>'))
  eng.stop(rec.id); await mock.close()
})

test('水位持久化；INBOX 选中期间 UIDVALIDITY 重置→重 SELECT 全量重拉', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  const rec = addAccount()
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  assert.deepEqual(readState()[rec.id], { INBOX: { uidValidity: 1, lastUid: 3 }, Sent: { uidValidity: 1, lastUid: 1 } })
  const p1 = once(eng, 'changed')
  m.inject(rawMsg('<m9@x>', 'New'))
  await withTimeout(p1, 8000, 'first inject') // 此后客户端缓存选中 INBOX
  m.resetUidValidity()
  const p2 = once(eng, 'changed')
  m.inject(rawMsg('<m10@x>', 'Again'))
  await withTimeout(p2, 8000, 'inject after reset while INBOX cached')
  const st = readState()[rec.id]
  assert.equal(st.INBOX.uidValidity, 2) // 必须重新 SELECT 才能发现 UIDVALIDITY 变更
  assert.equal(st.INBOX.lastUid, 5)
  const inbox = eng.rawOf(rec.id).filter(x => x.folder === 'INBOX')
  assert.equal(inbox.length, 5) // 清空后全量重拉：m1 m2 m3 m9 m10
  assert.equal(new Set(inbox.map(x => x.messageId)).size, 5) // 无重复
  assert.ok(inbox.some(x => x.messageId === '<m10@x>'))
  eng.stop(rec.id); await m.close()
})

test('首拉 30 天窗口过滤与每文件夹 200 上限', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  m.inject(rawMsg('<old@x>', 'Old', 'Thu, 01 Oct 2026 00:00:00 +0000')) // 51 天前，超出 30 天窗口
  for (let i = 0; i < 205; i++) m.inject(rawMsg(`<b${i}@x>`, `B${i}`))
  const rec = addAccount()
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'bulk start')
  const raw = eng.rawOf(rec.id)
  assert.ok(!raw.some(x => x.messageId === '<old@x>'))
  assert.equal(raw.filter(x => x.folder === 'INBOX').length, 200)
  assert.equal(raw.filter(x => x.folder === 'Sent').length, 1)
  assert.equal(readState()[rec.id].INBOX.lastUid, 209) // 旧邮件虽被过滤，水位仍推进
  eng.stop(rec.id); await m.close()
})

test('认证失败→reauth 事件与状态，不自动重连', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  m.failNextAuth()
  const rec = addAccount()
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await m.close() })
  const statuses = []
  eng.on('status', (id, s) => statuses.push(s))
  const reauthP = once(eng, 'reauth')
  await eng.start(rec.id)
  await withTimeout(reauthP, 8000, 'reauth event')
  assert.equal(eng.status(rec.id), 'reauth')
  // failAuth 已被消费：若错误地走了退避重连，2s 后必然重连成功 → 状态离开 reauth
  await new Promise(r => setTimeout(r, 2500))
  assert.equal(eng.status(rec.id), 'reauth')
  assert.deepEqual(statuses, ['reauth'])
  eng.stop(rec.id); await m.close()
})

test('连接拒绝→offline 指数退避→服务恢复→ready（无重复重连）', async t => {
  const port = await freePort()
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id))
  const statuses = []
  eng.on('status', (id, s) => statuses.push(s))
  const off = waitStatus(eng, 'offline', 8000)
  await eng.start(rec.id) // ECONNREFUSED 非认证错误 → 退避而非抛出
  await off
  const m = await startMock({ imapPort: port })
  t.after(() => m.close())
  await withTimeout(once(eng, 'changed'), 12000, 'backoff reconnect changed')
  assert.equal(eng.status(rec.id), 'ready')
  assert.equal(eng.rawOf(rec.id).length, 4)
  const readyCount = statuses.filter(s => s === 'ready').length
  // close 事件与 connect catch 会先后各调一次 scheduleReconnect：
  // 若不清旧定时器，孤儿定时器会在首个重连后再触发一次 syncing→ready
  await new Promise(r => setTimeout(r, 3000))
  assert.equal(statuses.filter(s => s === 'ready').length, readyCount)
  assert.equal(eng.rawOf(rec.id).length, 4)
  eng.stop(rec.id); await m.close()
})

test('运行中服务端断开→close→offline→退避重连恢复', async t => {
  const m = await startMock({}); const port = m.imapPort; PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id))
  t.after(() => m.close())
  await withTimeout(eng.start(rec.id), 8000, 'start')
  assert.equal(eng.status(rec.id), 'ready')
  const off = waitStatus(eng, 'offline', 8000)
  await m.close() // 销毁全部 socket → imapflow close 事件
  await off
  const m2 = await startMock({ imapPort: port })
  t.after(() => m2.close())
  await withTimeout(once(eng, 'changed'), 12000, 'reconnect after server restart')
  assert.equal(eng.status(rec.id), 'ready')
  assert.equal(eng.rawOf(rec.id).length, 4) // 重连窗口重建：不丢不重
  eng.stop(rec.id); await m2.close()
})

// 回归缺陷 1：EXPUNGE 后 seq≠uid，水位派生区间必须走 UID FETCH（fetch 第三参 {uid:true}），
// 否则 `lastUid+1:*` 被解释为序号区间 → 漏拉新邮件。经 IDLE 推送触发增量 pull（connect 首拉为窗口重建，
// 不经过水位区间），并断言旧消息仍在缓存，证明走的是增量而非全量。
test('EXPUNGE 后 seq≠uid：增量 UID FETCH 拉到新邮件且不重拉旧邮件', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  const rec = addAccount()
  const eng = createSync()
  const raw = new ImapFlow({ ...PRESETS.mock.imap, auth: { user: 'me@x.com', pass: 'any' }, logger: false })
  raw.on('error', () => {})
  t.after(async () => { eng.stop(rec.id); raw.close(); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  assert.equal(eng.rawOf(rec.id).length, 4) // 水位 INBOX.lastUid=3
  await raw.connect()
  const lock = await raw.getMailboxLock('INBOX')
  await raw.messageDelete('2', { uid: true }) // uid2 置 \Deleted 并 UID EXPUNGE（mock 默认声明 UIDPLUS）
  lock.release()
  await raw.logout()
  // 现 INBOX：uid1(seq1)、uid3(seq2)；注入 uid4(seq3) → seq 区间 4:* 落空，UID 区间 4:* 命中
  const p = once(eng, 'changed')
  m.inject(rawMsg('<m4@x>', 'After expunge'))
  await withTimeout(p, 8000, 'incremental pull after expunge')
  const inbox = eng.rawOf(rec.id).filter(x => x.folder === 'INBOX')
  assert.ok(inbox.some(x => x.messageId === '<m4@x>'), 'uid4 必须被拉到（seq 解释下 4:* 在 max seq=3 时为空）')
  assert.ok(inbox.some(x => x.messageId === '<m2@x>'), '增量路径不清缓存：已 EXPUNGE 的 m2 仍保留（全量重建才会丢）')
  assert.equal(new Set(inbox.map(x => x.messageId)).size, inbox.length, '不得重复拉旧邮件')
  eng.stop(rec.id); await m.close()
})

// 回归缺陷（Task 7 浏览器实测暴露）：raw 仅内存态，进程重启后水位挡住重拉 → 历史会话全丢。
// connect 首拉必须按窗口全量重建（fresh），水位仅用于 IDLE 增量。
test('进程重启（新引擎实例复用 state 水位）按窗口重建历史，不丢不重', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  const rec = addAccount()
  const eng1 = createSync()
  await withTimeout(eng1.start(rec.id), 8000, 'first start')
  assert.equal(eng1.rawOf(rec.id).length, 4)
  eng1.stop(rec.id)
  const eng2 = createSync() // 模拟进程重启：raw 空、state.json 水位已推进
  t.after(async () => { eng2.stop(rec.id); await m.close() })
  await withTimeout(eng2.start(rec.id), 8000, 'restart start')
  const raw = eng2.rawOf(rec.id)
  assert.equal(raw.length, 4)
  assert.equal(new Set(raw.map(x => x.messageId)).size, 4)
  eng2.stop(rec.id); await m.close()
})

// 回归缺陷 2：真实服务商仅对选中 mailbox 的连接推送 EXISTS。connect 最后 pull 的是 Sent，
// 若不选回 INBOX 就 IDLE，INBOX 新邮件永远收不到推送（mock 已改为定向推送以暴露此缺陷）。
test('IDLE 必须落在 INBOX：inject INBOX 触发推送，inject Sent 不触发', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  const rec = addAccount()
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  assert.equal(eng.status(rec.id), 'ready')
  const p = once(eng, 'changed')
  m.inject(rawMsg('<m9@x>', 'Push to INBOX'))
  await withTimeout(p, 8000, 'INBOX inject push while idle')
  assert.ok(eng.rawOf(rec.id).some(x => x.messageId === '<m9@x>'))
  let fired = false
  const h = () => { fired = true }
  eng.on('changed', h)
  m.inject(rawMsg('<s2@x>', 'Sent only'), 'Sent') // sanity：Sent 注入不应惊动 INBOX IDLE
  await new Promise(r => setTimeout(r, 500))
  eng.off('changed', h)
  assert.equal(fired, false)
  eng.stop(rec.id); await m.close()
})

// 回归评审 F1：oauth2 刷新失败的规范错误 code=REAUTH_NEEDED、中文 message（无 'auth' 子串），
// isAuthErr 必须识别 code，否则落退避重连反复打 token 端点，reauth 事件永不发出。
// token 端点用本地 http 400 覆写 PRESETS.gmail.oauth.tokenUrl（既有直接覆写 PRESETS 模式），全程无真实网络。
test('oauth2 刷新失败(REAUTH_NEEDED)→reauth 事件与状态，不退避重连', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  let hits = 0
  const tokenSrv = http.createServer((req, res) => { hits++; res.writeHead(400, { 'Content-Type': 'application/json' }); res.end('{"error":"invalid_grant"}') })
  await new Promise(r => tokenSrv.listen(0, '127.0.0.1', r))
  const savedTokenUrl = PRESETS.gmail.oauth.tokenUrl
  PRESETS.gmail.oauth.tokenUrl = `http://127.0.0.1:${tokenSrv.address().port}/token`
  const rec = vault.add({ provider: 'gmail', email: 'me@x.com', kind: 'oauth2', clientId: 'cid', oauth: { access: 'a', refresh: 'r', expiresAt: Date.now() - 1000 } })
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); PRESETS.gmail.oauth.tokenUrl = savedTokenUrl; tokenSrv.closeAllConnections(); await new Promise(r => tokenSrv.close(r)); await m.close() })
  const statuses = []
  eng.on('status', (id, s) => statuses.push(s))
  const reauthP = once(eng, 'reauth')
  await eng.start(rec.id) // authFor 内 refreshToken 抛 REAUTH_NEEDED（ImapFlow 尚未构造，不触 gmail IMAP）
  await withTimeout(reauthP, 8000, 'reauth event on REAUTH_NEEDED')
  assert.equal(eng.status(rec.id), 'reauth')
  // 若错误地走了退避重连：2s 后必然再次刷新（hits>1）并发出 offline/syncing → 状态离开 reauth
  await new Promise(r => setTimeout(r, 2500))
  assert.equal(eng.status(rec.id), 'reauth')
  assert.deepEqual(statuses, ['reauth'])
  assert.equal(hits, 1) // token 端点仅命中一次，无退避反复刷新
  eng.stop(rec.id); await m.close()
})

// 回归评审 F2：initial 在 UIDVALIDITY 重置分支清零 lastUid 之前取值 → 重置后的全量重拉
// 绕过近 30 天首拉窗口（仅剩 200 上限），任意旧邮件进入缓存。
test('UIDVALIDITY 重置后的全量重拉仍受 30 天窗口约束', async t => {
  const m = await startMock({}); PRESETS.mock.imap.port = m.imapPort
  const rec = addAccount()
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  assert.equal(eng.rawOf(rec.id).length, 4)
  m.resetUidValidity()
  const p1 = once(eng, 'changed')
  m.inject(rawMsg('<old@x>', 'Old', 'Tue, 22 Sep 2026 00:00:00 +0000')) // ~60 天前，超出 30 天窗口
  await withTimeout(p1, 8000, 'refetch after UIDVALIDITY reset')
  const p2 = once(eng, 'changed')
  m.inject(rawMsg('<new@x>', 'Recent'))
  await withTimeout(p2, 8000, 'recent inject after reset')
  const raw = eng.rawOf(rec.id)
  assert.ok(!raw.some(x => x.messageId === '<old@x>'), '重置重拉不得纳入 30 天窗口外的旧邮件')
  assert.ok(raw.some(x => x.messageId === '<new@x>'))
  assert.equal(readState()[rec.id].INBOX.uidValidity, 2)
  assert.equal(readState()[rec.id].INBOX.lastUid, 5) // 旧邮件虽被过滤，水位仍推进
  eng.stop(rec.id); await m.close()
})

// 真连缺陷（163 实测）：已发送文件夹名不是 'Sent' → SELECT NO 曾连带整条 connect 抛错，
// 引擎永久停在 offline、前端发送被禁用。契约修正：已发送是次要文件夹，缺失/拉取失败只丢副本，不得打离线。
test('无已发送文件夹仍达 ready 且不进 offline（INBOX 不受连带）', async t => {
  const port = await freePort()
  const m = await startMock({ imapPort: port, folders: ['INBOX'] }) // 仅暴露 INBOX
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id))
  t.after(() => m.close())
  const statuses = []
  eng.on('status', (id, s) => statuses.push(s))
  const changed = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(changed, 8000, 'ready without Sent')
  assert.equal(eng.status(rec.id), 'ready')
  assert.ok(!statuses.includes('offline'), `不得因缺 Sent 打离线：${statuses.join(',')}`)
  assert.equal(eng.rawOf(rec.id).length, 3)   // 只有 INBOX 三封
  assert.equal(eng.errorOf(rec.id), '')
  assert.equal(m.connectionCount(), 1, '健康连接应恰为一条')
  eng.stop(rec.id); await m.close()
})

// 已发送名不叫 'Sent'（QQ 实为 Sent Messages）：两条解析路径都要命中真实文件夹名并拉到副本——
// 服务商不报 SPECIAL-USE 时靠候选名逐个 SELECT，报了时靠 LIST 的 \Sent 标记
for (const [label, extra] of [['候选名', { caps: ['IMAP4rev1', 'IDLE'] }], ['SPECIAL-USE 列表', {}]]) {
  test(`已发送别名经${label}解析后副本入箱`, async t => {
    const port = await freePort()
    const m = await startMock({ imapPort: port, folders: ['INBOX', 'Sent Messages'], ...extra })
    PRESETS.mock.imap.port = port
    const rec = addAccount()
    const eng = createSync()
    t.after(() => eng.stop(rec.id))
    t.after(() => m.close())
    const changed = once(eng, 'changed')
    await eng.start(rec.id)
    await withTimeout(changed, 8000, 'ready with aliased Sent')
    assert.equal(eng.status(rec.id), 'ready')
    assert.equal(eng.rawOf(rec.id).length, 4, 'INBOX 3 + 已发送别名 1')
    assert.ok(eng.rawOf(rec.id).some(x => x.folder === 'Sent Messages'))
    assert.equal(m.connectionCount(), 1)
    eng.stop(rec.id); await m.close()
  })
}
// 缺陷修正（合并前审阅）：已发送仅在连接时全量拉，会话期内新发出的信在服务端始终无回显——
// 前端一次增量刷新就会把新会话整条抹掉，刷新页面也看不见。发信后必须补拉 Sent。
test('syncSent 补拉已发送：新副本入 raw，且 IDLE 仍落在 INBOX 收得到推送', async t => {
  const port = await freePort()
  const m = await startMock({ imapPort: port })
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id)); t.after(() => m.close())
  const ready = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(ready, 8000, 'ready')
  const sentBefore = eng.rawOf(rec.id).filter(x => x.folder === 'Sent').length
  m.inject('From: me@x.com\r\nTo: newpeer@x.com\r\nSubject: 新会话\r\nMessage-ID: <newconv@x>\r\nDate: Fri, 20 Nov 2026 10:00:00 +0000\r\n\r\nsent copy\r\n', 'Sent')
  const ev = once(eng, 'changed')
  await eng.syncSent(rec.id)
  await withTimeout(ev, 5000, 'syncSent 后 changed')
  const raw = eng.rawOf(rec.id)
  assert.ok(raw.some(x => x.folder === 'Sent' && x.messageId === '<newconv@x>'), '补拉后应含新副本')
  assert.equal(raw.filter(x => x.folder === 'Sent').length, sentBefore + 1)
  assert.equal(eng.status(rec.id), 'ready', '补拉不得把连接打成 offline')
  const inboxPush = once(eng, 'changed')
  m.inject(rawMsg('<after@x>', '补拉之后仍要收到 INBOX 推送'))
  await withTimeout(inboxPush, 8000, 'IDLE 仍在 INBOX')
  eng.stop(rec.id); await m.close()
})

test('markRead 对已停同步的账户静默返回，不抛裸 TypeError（api 侧 500 会带内部文本）', async () => {
  const eng = createSync()
  await eng.markRead('no-such-account', ['<x@y>'])
  assert.equal(eng.status('no-such-account'), 'offline')
})

// 附件按需下载。part 号取自服务商自己的 BODYSTRUCTURE：自研 MIME 解析推不出可靠的 IMAP section 编号，
// 而下载要的正是这个编号（对不上就是取错字节）。同 markRead/syncSent：取完必须把选中态交回 INBOX 再 IDLE。
const attachMail = (mid, bytes) => {
  const b64 = Buffer.alloc(bytes, 7).toString('base64').replace(/(.{76})/g, '$1\r\n')
  return ['From: Peer <peer@x.com>', 'To: me@x.com', 'Subject: 大附件', 'Date: Fri, 20 Nov 2026 11:00:00 +0000', `Message-ID: ${mid}`,
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="BB1"', '',
    '--BB1', 'Content-Type: text/plain', '', 'ok', '',
    '--BB1', 'Content-Type: application/octet-stream', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="big.bin"', '', b64, '',
    '--BB1--', ''].join('\r\n')
}
test('附件 part 随 BODYSTRUCTURE 入缓存；按 UID+part 下载字节一致且不打断 IDLE', async t => {
  const port = await freePort()
  const m = await startMock({ imapPort: port })
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id)); t.after(() => m.close())
  const ready = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(ready, 8000, 'ready')
  const cached = eng.rawOf(rec.id).find(x => x.uid === 3 && x.folder === 'INBOX')
  assert.deepEqual(cached.attachments, [{ part: '2', name: 'route.pdf', type: 'application/pdf', size: 412 }])
  assert.equal(cached.text.trim(), '路线见附件', 'multipart 正文仍要取到')
  const f = await withTimeout(eng.attachmentOf(rec.id, { folder: 'INBOX', uid: 3, part: '2' }), 8000, 'attachmentOf')
  assert.ok(f.bytes && f.bytes.equals(ATTACH_BYTES), `base64 分片下载须字节一致：${JSON.stringify(f)}`)
  assert.equal(f.name, 'route.pdf'); assert.equal(f.type, 'application/pdf')
  assert.equal(eng.status(rec.id), 'ready', '下载不得把连接打成 offline')
  assert.equal((await eng.attachmentOf(rec.id, { folder: 'INBOX', uid: 3, part: '1' })).code, 'NOT_FOUND', '正文段不是附件，不得代取')
  assert.equal((await eng.attachmentOf(rec.id, { folder: 'INBOX', uid: 3, part: '9' })).code, 'NOT_FOUND', '不存在的 part')
  assert.equal((await eng.attachmentOf(rec.id, { folder: 'Trash', uid: 3, part: '2' })).code, 'NOT_FOUND', '未同步过的 mailbox 名不得代查')
  assert.equal((await eng.attachmentOf('no-such-account', { folder: 'INBOX', uid: 3, part: '2' })).code, 'SYNC_OFF')
  const push = once(eng, 'changed')
  m.inject(rawMsg('<afteratt@x>', '下载之后仍要收到 INBOX 推送'))
  await withTimeout(push, 8000, 'IDLE 仍在 INBOX')
  eng.stop(rec.id); await m.close()
})

// 上限是内存态下载的护栏：超限必须拒发而不是把整封信拖进本机内存
test('附件超过 MAILMSG_MAX_ATT_BYTES 上限→TOO_LARGE', async t => {
  const port = await freePort()
  const m = await startMock({ imapPort: port })
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  const saved = process.env.MAILMSG_MAX_ATT_BYTES
  t.after(() => { process.env.MAILMSG_MAX_ATT_BYTES = saved; eng.stop(rec.id); return m.close() })
  const ready = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(ready, 8000, 'ready')
  m.inject(attachMail('<big@x>', 5000))
  await withTimeout(once(eng, 'changed'), 8000, '大附件邮件入缓存')
  const big = eng.rawOf(rec.id).find(x => x.messageId === '<big@x>')
  assert.equal(big.attachments.length, 1)
  process.env.MAILMSG_MAX_ATT_BYTES = '200'
  assert.equal((await eng.attachmentOf(rec.id, { folder: 'INBOX', uid: big.uid, part: big.attachments[0].part })).code, 'TOO_LARGE')
  process.env.MAILMSG_MAX_ATT_BYTES = '20000'
  const ok = await eng.attachmentOf(rec.id, { folder: 'INBOX', uid: big.uid, part: big.attachments[0].part })
  assert.ok(ok.bytes && ok.bytes.length === 5000, '放宽上限后同一附件应可下载')
  assert.equal(eng.status(rec.id), 'ready')
  eng.stop(rec.id); await m.close()
})

// 缺陷回归：带附件的真实邮件几乎都是 mixed → alternative + 附件，旧扁平解析只数顶层边界，
// alternative 段既不是 text/* 也不是 attachment 被整段跳过 → 缓存里正文为空串（附件反倒正常，掩盖了缺陷）
test('嵌套 multipart（mixed → alternative + 附件）：正文不丢，附件仍按 BODYSTRUCTURE 段号取回', async t => {
  const port = await freePort()
  const m = await startMock({ imapPort: port })
  PRESETS.mock.imap.port = port
  const rec = addAccount()
  const eng = createSync()
  t.after(() => eng.stop(rec.id)); t.after(() => m.close())
  const ready = once(eng, 'changed')
  await eng.start(rec.id)
  await withTimeout(ready, 8000, 'ready')
  const b64 = Buffer.from('附件字节流').toString('base64')
  m.inject(['From: Peer <peer@x.com>', 'To: me@x.com', 'Subject: 嵌套结构', 'Date: Fri, 20 Nov 2026 12:00:00 +0000', 'Message-ID: <nested@x>', 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="OUT"', '',
    '--OUT', 'Content-Type: multipart/alternative; boundary="IN"', '',
    '--IN', 'Content-Type: text/plain; charset=utf-8', '', '嵌套正文', '',
    '--IN', 'Content-Type: text/html; charset=utf-8', '', '<p>嵌套 <b>HTML</b></p>', '',
    '--IN--', '',
    '--OUT', 'Content-Type: application/pdf; name="n.pdf"', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="n.pdf"', '', b64, '',
    '--OUT--', ''].join('\r\n'))
  await withTimeout(once(eng, 'changed'), 8000, '嵌套邮件入缓存')
  const msg = eng.rawOf(rec.id).find(x => x.messageId === '<nested@x>')
  assert.ok(msg, '增量未拉到该邮件')
  assert.equal(msg.text.trim(), '嵌套正文', '嵌套 alternative 的 plain 必须取到且优先于 html')
  assert.match(msg.html, /嵌套/)
  // size 是编码后octets（含 base64 分段换行），随服务商分块口径而变，不在本用例口径内
  assert.deepEqual(msg.attachments.map(({ part, name, type }) => ({ part, name, type })),
    [{ part: '2', name: 'n.pdf', type: 'application/pdf' }], '嵌套结构下 imapflow 的段号仍是 2（附件是根的第二个子节点）')
  const f = await withTimeout(eng.attachmentOf(rec.id, { folder: 'INBOX', uid: msg.uid, part: '2' }), 8000, '嵌套附件下载')
  assert.ok(f.bytes && f.bytes.toString('utf8') === '附件字节流', JSON.stringify(f))
  assert.equal(eng.status(rec.id), 'ready', '取嵌套附件不得打断收信连接')
  eng.stop(rec.id); await m.close()
})
