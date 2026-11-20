import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'sync-'))
process.env.MAILMSG_MOCK = '1'
const { startMock } = await import('./mock-mail-server.mjs')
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
  assert.equal(eng.rawOf(rec.id).length, 4) // 水位增量：不重复拉旧邮件
  eng.stop(rec.id); await m2.close()
})

// 回归缺陷 1：EXPUNGE 后 seq≠uid，水位派生区间必须走 UID FETCH（fetch 第三参 {uid:true}），
// 否则 `lastUid+1:*` 被解释为序号区间 → 漏拉新邮件。用 stop/start 触发增量 pull，
// 与 IDLE 推送解耦（缺陷 2 单独覆盖），RED 时精确暴露 seq 区间落空而非推送超时。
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
  await raw.messageDelete('2', { uid: true }) // uid2 置 \Deleted 并 EXPUNGE（mock 无 UIDPLUS → 裸 EXPUNGE）
  lock.release()
  await raw.logout()
  // 现 INBOX：uid1(seq1)、uid3(seq2)；注入 uid4(seq3) → seq 区间 4:* 落空，UID 区间 4:* 命中
  m.inject(rawMsg('<m4@x>', 'After expunge'))
  eng.stop(rec.id)
  const p = once(eng, 'changed')
  await eng.start(rec.id) // 复用 state 水位 lastUid=3 → 增量 pull
  await withTimeout(p, 8000, 'incremental pull after expunge')
  const inbox = eng.rawOf(rec.id).filter(x => x.folder === 'INBOX')
  assert.ok(inbox.some(x => x.messageId === '<m4@x>'), 'uid4 必须被拉到（seq 解释下 4:* 在 max seq=3 时为空）')
  assert.equal(inbox.length, 1) // uid1/uid3 低于水位，不得重拉
  eng.stop(rec.id); await m.close()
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