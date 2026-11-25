import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { startMock, ATTACH_BYTES, mail } from './mock-mail-server.mjs'

// 挂起保护：超时即失败，而不是拖死整个测试进程
const withTimeout = (p, ms, label) => {
  let t
  return Promise.race([
    p,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout(${ms}ms): ${label}`)), ms) }),
  ]).finally(() => clearTimeout(t))
}
const mkClient = port => {
  const c = new ImapFlow({ host: '127.0.0.1', port, secure: false, auth: { user: 'me@x.com', pass: 'any' }, logger: false })
  c.on('error', () => {}) // 服务端 destroy socket 时避免未处理 error 事件
  return c
}
// raw IMAP 连接：imapflow 会在客户端过滤不存在的 uid（resolveRange 返回 false 不发命令），
// 非法 STORE / SELECT 前 FETCH 这类协议级回归用裸 socket 直发
const rawImap = port => {
  const sock = net.connect(port, '127.0.0.1')
  sock.on('error', () => {}) // 客户端主动 RST/destroy 时避免客户端侧未处理 error
  let buf = ''
  sock.on('data', d => { buf += d.toString('utf8') })
  const waitFor = re => withTimeout(new Promise(res => {
    const check = () => { const m = buf.match(re); if (m) { sock.off('data', check); res(m) } }
    sock.on('data', check); check()
  }), 3000, `raw wait ${re}`)
  return { sock, waitFor, buf: () => buf }
}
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

// 附件下载的地基：服务商要能报 BODYSTRUCTURE（part 号）并按 BODY[n]<offset.len> 回分片字节
test('mock 应答 BODYSTRUCTURE 与按 section 分片下载', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const client = mkClient(mock.imapPort)
  try {
    await withTimeout(client.connect(), 5000, 'connect')
    const lock = await client.getMailboxLock('INBOX')
    const m3 = await withTimeout(client.fetchOne(3, { uid: true, bodyStructure: true }, { uid: true }), 5000, 'fetchOne bodyStructure')
    assert.equal(m3.bodyStructure.type, 'multipart/mixed')
    assert.deepEqual(m3.bodyStructure.childNodes.map(n => n.part), ['1', '2'])
    assert.equal(m3.bodyStructure.childNodes[0].type, 'text/plain')
    assert.equal(m3.bodyStructure.childNodes[1].disposition, 'attachment')
    assert.equal(m3.bodyStructure.childNodes[1].dispositionParameters.filename, 'route.pdf')
    const dl = await withTimeout(client.download(3, '2', { uid: true }), 5000, 'download part 2')
    const chunks = []
    for await (const c of dl.content) chunks.push(c)
    assert.equal(dl.meta.filename, 'route.pdf')
    assert.equal(dl.meta.contentType, 'application/pdf')
    assert.ok(Buffer.concat(chunks).equals(ATTACH_BYTES))
    lock.release()
    await client.logout()
  } finally {
    client.close()
    await mock.close()
  }
})

// 回归 a1：存活非 IDLE 连接（login+select+fetch，不 logout）时 close() 必须能完成
test('close() 在存活非 IDLE 客户端连接下仍能 resolve', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const client = mkClient(mock.imapPort)
  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  for await (const m of client.fetch('1:*', { uid: true })) void m
  lock.release() // 不 logout：底层 socket 仍存活
  try {
    await withTimeout(mock.close(), 3000, 'mock.close() with live non-IDLE socket')
  } finally {
    client.close()
  }
})

// 回归 a2：failNextAuth 拒绝后遗留的 socket 不应阻塞 close()
test('close() 在 failNextAuth 拒绝后仍能 resolve', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  mock.failNextAuth()
  const bad = mkClient(mock.imapPort)
  await assert.rejects(bad.connect())
  try {
    await withTimeout(mock.close(), 3000, 'mock.close() after failNextAuth rejection')
  } finally {
    bad.close()
  }
})

// 回归 b：inject 后 UID FETCH `${maxUid+1}:*` 增量区间 + n:m / 逗号集合 / n>max 空结果
test('UID FETCH 增量区间 4:* 与 n:m 集合', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const client = mkClient(mock.imapPort)
  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  mock.inject('From: n@x.com\r\nTo: me@x.com\r\nSubject: NEW-MSG\r\nMessage-ID: <m4@x>\r\n\r\nnew body\r\n')
  const inc = []
  for await (const m of client.fetch('4:*', { uid: true, source: true }, { uid: true })) inc.push(m)
  assert.equal(inc.length, 1)
  assert.equal(inc[0].uid, 4)
  assert.match(inc[0].source.toString(), /NEW-MSG/)
  const rng = []
  for await (const m of client.fetch('2:3', { uid: true }, { uid: true })) rng.push(m)
  assert.deepEqual(rng.map(m => m.uid), [2, 3])
  const seqs = [] // 无 UID 前缀 → 按 1-based 序号匹配
  for await (const m of client.fetch('1,3', { uid: true })) seqs.push(m)
  assert.deepEqual(seqs.map(m => m.uid), [1, 3])
  const empty = [] // n > max 时 n:* 为空（IMAP 语义）
  for await (const m of client.fetch('5:*', { uid: true }, { uid: true })) empty.push(m)
  assert.equal(empty.length, 0)
  lock.release()
  await client.logout()
  await mock.close()
})

// 回归 c：STORE 不存在的 uid → 干净 NO，服务器存活可继续服务；seq STORE 按序号匹配
test('STORE 不存在 uid 返回 NO 且服务器存活', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const { sock, waitFor, buf } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('s1 SELECT INBOX\r\n')
  await waitFor(/^s1 OK/m)
  sock.write('s2 UID STORE 999 +FLAGS (\\Seen)\r\n')
  assert.ok(await waitFor(/^s2 NO/m))
  sock.write('s3 UID FETCH 1:* (UID FLAGS)\r\n') // 后续命令仍正常
  await waitFor(/^s3 OK/m)
  assert.equal((buf().match(/^\* \d+ FETCH/gm) || []).length, 3)
  sock.write('s4 STORE 2 +FLAGS (\\Flagged)\r\n') // 无 UID 前缀 → 序号 2
  await waitFor(/^s4 OK/m)
  assert.ok(mock.storeLog.some(e => e.uid === 2 && e.add === true && e.fl.includes('\\Flagged')))
  sock.destroy()
  await mock.close()
})

// 回归 d：SELECT 前 FETCH → NO 而非崩溃（raw socket）
test('SELECT 前 FETCH 返回 NO 不崩溃', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('a1 UID FETCH 1:* (UID FLAGS)\r\n')
  assert.ok(await waitFor(/^a1 NO/m))
  sock.write('a2 SELECT INBOX\r\n')
  await waitFor(/^a2 OK/m)
  sock.write('a3 FETCH 1 (UID)\r\n')
  await waitFor(/^a3 OK/m)
  sock.destroy()
  await mock.close()
})

// 回归 e：IDLE 客户端 abrupt RST 断开后 inject 不得崩溃（idleSockets 需在 close 时清理），新客户端可见注入邮件
test('IDLE 客户端断开后 inject 不崩溃且新客户端能取到新邮件', async t => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  t.after(() => mock.close())
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('i1 SELECT INBOX\r\n')
  await waitFor(/^i1 OK/m)
  sock.write('i2 IDLE\r\n')
  await waitFor(/^\+ idling/m)
  sock.resetAndDestroy() // 不发 DONE，直接 RST 断开（Task 4 场景）
  await new Promise(r => setTimeout(r, 100)) // 等服务端处理 socket error/close
  await withTimeout(Promise.resolve().then(() =>
    mock.inject('From: n@x.com\r\nTo: me@x.com\r\nSubject: AFTER-IDLE\r\nMessage-ID: <m9@x>\r\n\r\nx\r\n')
  ), 3000, 'inject after IDLE disconnect')
  const fresh = rawImap(mock.imapPort)
  await fresh.waitFor(/^\* OK/m)
  fresh.sock.write('f1 SELECT INBOX\r\n')
  await fresh.waitFor(/^\* 4 EXISTS/m)
  await fresh.waitFor(/^f1 OK/m)
  fresh.sock.write('f2 FETCH 4 (UID BODY[])\r\n')
  await fresh.waitFor(/AFTER-IDLE/)
  await fresh.waitFor(/^f2 OK/m)
  fresh.sock.destroy()
})

// 回归 f：半条命令后客户端 RST，服务端吞掉 ECONNRESET，后续客户端正常
test('半条命令后客户端 RST 服务器存活', async t => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  t.after(() => mock.close())
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('r1 LOGIN me@x.com') // 半条命令，无 CRLF
  await new Promise(r => setTimeout(r, 50)) // 确保服务端已收到半包
  sock.resetAndDestroy() // 发 RST 而非 FIN
  await new Promise(r => setTimeout(r, 100)) // 等服务端收到 ECONNRESET
  const fresh = rawImap(mock.imapPort)
  await fresh.waitFor(/^\* OK/m)
  fresh.sock.write('r2 SELECT INBOX\r\n')
  await fresh.waitFor(/^r2 OK/m)
  fresh.sock.write('r3 FETCH 1 (UID)\r\n')
  await fresh.waitFor(/^r3 OK/m)
  fresh.sock.destroy()
})

// 回归 h：EXPUNGE 移除 \Deleted 消息，按 seq 降序回 EXPUNGE（RFC 3501），uid 与 seq 解耦
test('EXPUNGE 按 seq 降序删除 \\Deleted 消息且 uid 不变', async t => {
  const mock = await startMock({})
  t.after(() => mock.close())
  const { sock, waitFor, buf } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('e1 SELECT INBOX\r\n')
  await waitFor(/^e1 OK/m)
  sock.write('e2 STORE 1,3 +FLAGS (\\Deleted)\r\n')
  await waitFor(/^e2 OK/m)
  sock.write('e3 EXPUNGE\r\n')
  await waitFor(/^e3 OK/m)
  const b = buf()
  assert.ok(b.includes('* 3 EXPUNGE'), 'seq 3 的 EXPUNGE 应答')
  assert.ok(b.includes('* 1 EXPUNGE'), 'seq 1 的 EXPUNGE 应答')
  assert.ok(b.indexOf('* 3 EXPUNGE') < b.indexOf('* 1 EXPUNGE'), '必须按 seq 降序')
  sock.write('e4 FETCH 1:* (UID)\r\n')
  await waitFor(/^e4 OK/m)
  const uids = [...buf().matchAll(/^\* \d+ FETCH \(UID (\d+)/gm)].map(x => Number(x[1]))
  assert.deepEqual(uids, [2]) // 剩 uid2 占 seq1：uid 与 seq 解耦
  sock.destroy()
})

// 回归 i：inject 定向推送——仅向选中目标 mailbox 的 IDLE socket 发 EXISTS（真实服务商行为）
test('inject 仅向选中对应 mailbox 的 IDLE 连接推送 EXISTS', async t => {
  const mock = await startMock({})
  t.after(() => mock.close())
  const a = rawImap(mock.imapPort), b = rawImap(mock.imapPort)
  await a.waitFor(/^\* OK/m); await b.waitFor(/^\* OK/m)
  a.sock.write('a1 SELECT INBOX\r\n'); await a.waitFor(/^a1 OK/m)
  b.sock.write('b1 SELECT Sent\r\n'); await b.waitFor(/^b1 OK/m)
  a.sock.write('a2 IDLE\r\n'); await a.waitFor(/^\+ idling/m)
  b.sock.write('b2 IDLE\r\n'); await b.waitFor(/^\+ idling/m)
  mock.inject('From: n@x.com\r\nTo: me@x.com\r\nSubject: INBOX-ONLY\r\nMessage-ID: <i1@x>\r\n\r\nx\r\n') // 默认 INBOX
  await a.waitFor(/^\* 4 EXISTS/m)
  mock.inject('From: n@x.com\r\nTo: me@x.com\r\nSubject: SENT-ONLY\r\nMessage-ID: <i2@x>\r\n\r\ny\r\n', 'Sent')
  await b.waitFor(/^\* 2 EXISTS/m)
  await new Promise(r => setTimeout(r, 200)) // 给错误广播留出到达窗口
  assert.equal((a.buf().match(/EXISTS/g) || []).length, 2) // SELECT 3 + INBOX inject 4；无 Sent 推送
  assert.equal((b.buf().match(/EXISTS/g) || []).length, 2) // SELECT 1 + Sent inject 2；无 INBOX 推送
  a.sock.destroy(); b.sock.destroy()
})

// 回归 j：folders 选项控制 mailbox 存在性；未知 mailbox SELECT → NO（收紧原回退 INBOX 的宽松行为）；
// connectionCount 暴露存活连接数（sync 泄漏 socket 回归需要）
test('folders 选项：缺失 mailbox SELECT 返回 NO；connectionCount 反映存活连接', async t => {
  const mock = await startMock({ folders: ['INBOX'] })
  t.after(() => mock.close())
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  assert.equal(mock.connectionCount(), 1)
  sock.write('j1 SELECT Sent\r\n')
  assert.ok(await waitFor(/^j1 NO/m), 'Sent 不在 folders 中，SELECT 必须 NO 而非回退 INBOX')
  sock.write('j2 SELECT INBOX\r\n')
  await waitFor(/^j2 OK/m)
  sock.write('j3 FETCH 1 (UID)\r\n') // NO 之后连接仍可服务
  await waitFor(/^j3 OK/m)
  sock.destroy()
  await new Promise(r => setTimeout(r, 100))
  assert.equal(mock.connectionCount(), 0)
})

// 回归 g：STORE 缺 op/flags → BAD 而非 TypeError 崩溃，服务器存活
test('STORE 缺 op 返回 BAD 且服务器存活', async t => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  t.after(() => mock.close())
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('b1 SELECT INBOX\r\n')
  await waitFor(/^b1 OK/m)
  sock.write('b2 STORE 1\r\n')
  assert.ok(await waitFor(/^b2 BAD/m))
  sock.write('b3 FETCH 1 (UID)\r\n') // 后续命令仍正常
  await waitFor(/^b3 OK/m)
  sock.destroy()
})

// ④-A 服务端搜索：SEARCH 要覆盖整个邮箱（含 30 天窗口外的信），且只认实现得了的条件——
// 答不了的条件必须 BAD 让引擎回落缓存搜，绝不能把「不认识的筛选」当成「全部命中」
test('SEARCH：TEXT 命中信头与正文（大小写不敏感）、UID SEARCH 回 UID、无命中回空行、未知条件回 BAD', async t => {
  const mock = await startMock({ mailbox: {
    INBOX: [
      { uid: 1, flags: new Set(), raw: mail({ subject: '项目周报 Q3', body: '内含 KPI 数据' }) },
      { uid: 7, flags: new Set(), raw: mail({ subject: '午餐提醒', body: '楼下新开的面馆', mid: '<old@x>', date: 'Wed, 01 Jan 2020 00:00:00 +0000' }) },
    ],
    Sent: [],
  } })
  t.after(() => mock.close())
  const { sock, waitFor, buf } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('q1 SELECT INBOX\r\n')
  await waitFor(/^q1 OK/m)
  const ask = async (tag, cmd) => {
    const at = buf().length
    sock.write(`${tag} ${cmd}\r\n`)
    await waitFor(new RegExp(`^${tag} `, 'm'))
    return buf().slice(at).split('\r\n')
  }
  const searchLines = lines => lines.filter(l => /^\* SEARCH/.test(l))
  assert.deepEqual(searchLines(await ask('q2', 'SEARCH TEXT "周报"')), ['* SEARCH 1'], '主题命中')
  assert.deepEqual(searchLines(await ask('q3', 'SEARCH TEXT "kpi 数据"')), ['* SEARCH 1'], '正文命中且大小写不敏感')
  assert.deepEqual(searchLines(await ask('q4', 'UID SEARCH TEXT "面馆"')), ['* SEARCH 7'], '窗口外（2020 年）的信也要搜得到，且回 UID')
  assert.deepEqual(searchLines(await ask('q5', 'UID SEARCH SUBJECT "午餐"')), ['* SEARCH 7'], 'SUBJECT 只匹主题')
  assert.equal((await ask('q6', 'UID SEARCH SUBJECT "KPI"')).filter(l => /^\* SEARCH \d/.test(l)).length, 0, '主题里没有 KPI → 不得命中')
  assert.deepEqual(searchLines(await ask('q7', 'UID SEARCH CHARSET UTF-8 TEXT "周报"')), ['* SEARCH 1'], 'imapflow 对非 ASCII 关键词带 CHARSET UTF-8 前缀')
  assert.match((await ask('q8', 'UID SEARCH BOGUS "x"')).join('\n'), /q8 BAD/, '不认识的筛选条件必须 BAD（不假装命中）')
  assert.match((await ask('q9', 'UID SEARCH TEXT "不存在"')).join('\n'), /q9 OK/, '无命中仍是成功')
  sock.destroy()
})

// ④-B 删除的地基之一：服务商要能报出「已发送 / 已删除」到底叫什么名字（SPECIAL-USE），
// 引擎才不会拿硬编码名去 SELECT 撞 NO
test('LIST 报出文件夹与 SPECIAL-USE（imapflow client.list 解析）', async t => {
  const mock = await startMock({ folders: ['INBOX', 'Sent Messages', 'Trash'] })
  t.after(() => mock.close())
  const { sock, waitFor, buf } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('l1 LIST "" "*"\r\n')
  await waitFor(/^l1 OK/m)
  const listed = buf().match(/^\* LIST .*/gm) || []
  assert.equal(listed.length, 3, '每个 mailbox 一条 untagged LIST')
  assert.ok(listed.some(l => /\(\\HasNoChildren\) "\/" "INBOX"/.test(l)), listed.join('\n'))
  assert.ok(listed.some(l => /\\Sent.*"Sent Messages"/.test(l)), '已发送别名要带 \\Sent 标记')
  assert.ok(listed.some(l => /\\Trash.*"Trash"/.test(l)), '回收箱要带 \\Trash 标记')
  sock.destroy()
  const client = mkClient(mock.imapPort)
  try {
    await withTimeout(client.connect(), 5000, 'connect')
    const boxes = await withTimeout(client.list(), 5000, 'list')
    const byUse = Object.fromEntries(boxes.filter(b => b.specialUse).map(b => [b.specialUse, b.path]))
    assert.equal(byUse['\\Sent'], 'Sent Messages', 'imapflow 按 SPECIAL-USE 归名')
    assert.equal(byUse['\\Trash'], 'Trash')
  } finally { await client.logout().catch(() => {}) }
})

// ④-B 删除的地基之二：搬到回收箱靠 UID COPY，映射由 COPYUID 应答给出；
// 目的地不存在必须 NO（引擎据此放弃删除，绝不能「复制失败还照删」）
test('UID COPY 落到目标箱并回 COPYUID 映射；目的地不存在回 NO', async t => {
  const mock = await startMock({ folders: ['INBOX', 'Sent', 'Trash'] })
  t.after(() => mock.close())
  const { sock, waitFor, buf } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('c1 SELECT INBOX\r\n')
  await waitFor(/^c1 OK/m)
  sock.write('c2 UID COPY 1,3 Trash\r\n')
  await waitFor(/^c2 OK/m)
  assert.ok(buf().includes('c2 OK [COPYUID 1 1,3 1,2]'), 'tagged OK 必须带 UIDPLUS 的 COPYUID 映射')
  assert.deepEqual(mock.boxOf('Trash').map(x => x.uid), [1, 2], '回收箱按自身编号续接')
  assert.deepEqual(mock.boxOf('INBOX').map(x => x.uid), [1, 2, 3], 'COPY 不动源箱')
  sock.write('c3 SELECT Trash\r\n')
  await waitFor(/^c3 OK/m)
  const at = buf().length
  sock.write('c4 UID FETCH 1 (BODY.PEEK[HEADER])\r\n')
  await waitFor(/^c4 OK/m)
  assert.match(buf().slice(at), /Subject: Hi/, '搬过去的是同一封信（原样字节）')
  sock.write('c5 UID COPY 1 Nope\r\n')
  assert.ok(await waitFor(/^c5 NO/m), '目的地不存在 → NO（不是静默成功）')
  sock.destroy()
})

// ④-B 删除的地基之三：UID EXPUNGE（UIDPLUS）只删点名的那几封，裸 EXPUNGE 会连坐整箱 \Deleted。
// 引擎正是靠这条差别决定「按 UID 精确清除」还是「只打标记不真删」
test('UID EXPUNGE 只删集合内 \\\\Deleted；裸 EXPUNGE 连坐全部', async t => {
  const mock = await startMock({})
  t.after(() => mock.close())
  const { sock, waitFor } = rawImap(mock.imapPort)
  await waitFor(/^\* OK/m)
  sock.write('x1 SELECT INBOX\r\n')
  await waitFor(/^x1 OK/m)
  sock.write('x2 STORE 1,2,3 +FLAGS (\\Deleted)\r\n')
  await waitFor(/^x2 OK/m)
  sock.write('x3 UID EXPUNGE 2\r\n')
  await waitFor(/^x3 OK/m)
  assert.deepEqual(mock.boxOf('INBOX').map(x => x.uid), [1, 3], '只清 uid2，另两封仍挂着 \\\\Deleted')
  sock.write('x4 EXPUNGE\r\n')
  await waitFor(/^x4 OK/m)
  assert.deepEqual(mock.boxOf('INBOX'), [], '裸 EXPUNGE 把带标记的全清掉')
  sock.destroy()
})

// 服务商声明不支持 UIDPLUS（caps 选项造出来）时，UID EXPUNGE 这种写法根本不会出现在真实链路上；
// 这里钉住 caps 开关本身，避免降级用例其实跑在默认带 UIDPLUS 的夹具上
test('caps 选项可关掉 UIDPLUS/SPECIAL-USE 声明', async t => {
  const mock = await startMock({ caps: ['IMAP4rev1', 'IDLE'] })
  t.after(() => mock.close())
  const client = mkClient(mock.imapPort)
  try {
    await withTimeout(client.connect(), 5000, 'connect')
    assert.equal(client.capabilities.has('UIDPLUS'), false)
    assert.equal(client.capabilities.has('SPECIAL-USE'), false)
  } finally { await client.logout().catch(() => {}) }
})
