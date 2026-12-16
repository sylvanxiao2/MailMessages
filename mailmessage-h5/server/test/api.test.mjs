import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'api-'))
process.env.MAILMSG_MOCK = '1'
const { startMock, ATTACH_BYTES } = await import('./mock-mail-server.mjs')
// 偏差（brief 修正，同 T4 模式）：PRESETS.mock 在模块加载时读 env 端口，
// 必须先起 mock、设 env，再动态 import sync/api（brief 原序在 import 之后设 env → 端口落默认 1143/1025）
const mock = await startMock({})
process.env.MAILMSG_MOCK_IMAP_PORT = String(mock.imapPort)
process.env.MAILMSG_MOCK_SMTP_PORT = String(mock.smtpPort)
const { createSync } = await import('../sync.mjs')
const { createApp, isLoopbackAddr } = await import('../api.mjs')
const { PRESETS } = await import('../providers.mjs')
const vault = await import('../vault.mjs')
const auth = await import('../auth.mjs')

// 挂起保护（同 sync.test.mjs）：超时即失败，而不是拖死整个测试进程
const withTimeout = (p, ms, label) => {
  let t
  return Promise.race([
    p,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout(${ms}ms): ${label}`)), ms) }),
  ]).finally(() => clearTimeout(t))
}

test('绑定→线程→发信→已读→SSE 全链路 + 错误归一 + mock 门禁', async t => {
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  let acc
  // 偏差补充：失败路径也清理——停 engine（防退避重连定时器拖住进程）、强关 srv 全部连接
  // （断言失败时 SSE reader 未 cancel，srv.close 会一直等开放连接）、关 mock
  t.after(async () => { if (acc) { engine.stop(acc); vault.remove(acc) } if (srv.listening) { srv.close(); srv.closeAllConnections() } await mock.close() })
  await new Promise(r => srv.once('listening', r)) // 偏差补充：listen 异步，address() 须待 listening（brief 原样取 null.port 会崩）
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  let r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'qq', email: 'me@x.com', kind: 'authcode', secret: 'x' }) })
  assert.equal(r.status, 400); assert.ok(['AUTH_FAILED', 'NETWORK'].includes(r.body.code)) // qq 真 host 不可达→NETWORK；凭据错→AUTH_FAILED
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })
  assert.equal(r.status, 201)
  acc = r.body.id
  r = await J('/api/threads?account=' + acc)
  // 偏差（brief 断言修正）：实测 mock 夹具经 mapper 主题回退合并 Sent <s1@x>（Re: Hi）入 <m1@x> 线程，
  // 线程数为 2（single m1+m2+s1 / group m3）而非 brief 的 3；mapper 行为有独立测试覆盖，不改上游
  assert.equal(r.body.threads.length, 2)
  const t2 = r.body.threads.find(x => x.type === 'group')
  assert.ok(t2)
  r = await J('/api/send', { method: 'POST', body: JSON.stringify({ account: acc, to: ['peer@x.com'], cc: [], subject: 'T', body: 'B' }) })
  assert.equal(r.status, 200); assert.match(r.body.messageId, /@/)
  assert.equal(mock.sent.length, 1)
  r = await J(`/api/threads/${encodeURIComponent(t2.id)}/read`, { method: 'POST' })
  assert.equal(r.status, 200)
  const ev = fetch(base + '/api/events')
  const reader = (await ev).body.getReader()
  mock.inject('From: peer@x.com\r\nTo: me@x.com\r\nSubject: Push\r\nMessage-ID: <p1@x>\r\nDate: Thu, 19 Nov 2026 04:00:00 +0000\r\n\r\npush\r\n')
  const { value } = await withTimeout(reader.read(), 8000, 'SSE mail-new') // 偏差补充：挂起保护
  assert.match(new TextDecoder().decode(value), /mail-new/)
  reader.cancel()
  delete process.env.MAILMSG_MOCK
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'z@x.com', kind: 'authcode', secret: 'x' }) })
  assert.equal(r.body.code, 'VALIDATION')
  process.env.MAILMSG_MOCK = '1'
  srv.close(); await mock.close()
})

// 本地可测面（控制器裁定 6）：oauth/start 仅构造 URL 不发网络；callback 只测坏 state（不触真实 token 端点）
test('OAuth start 形状/坏 state、列表凭据红线、线程消息、解绑、未运行 404、CORS', async t => {
  const m = await startMock({})
  PRESETS.mock.imap.port = m.imapPort // 既有直接覆写 PRESETS 模式（第二实例端口）
  PRESETS.mock.smtp.port = m.smtpPort
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  const accs = []
  t.after(async () => { for (const id of accs) engine.stop(id); if (srv.listening) { srv.close(); srv.closeAllConnections() } await m.close() })
  await new Promise(r => srv.once('listening', r)) // 同上：待 listening 再取端口
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  // health
  let r = await J('/api/health')
  assert.equal(r.status, 200); assert.equal(r.body.mode, 'live')
  // oauth/start：url 参数形状 + state；redirect_uri 固定 8787（即使本测试 listen 随机端口）
  r = await J('/api/oauth/start', { method: 'POST', body: JSON.stringify({ provider: 'gmail', clientId: 'cid-1', email: 'me@gmail.com' }) })
  assert.equal(r.status, 200)
  assert.ok(typeof r.body.state === 'string' && r.body.state.length > 0)
  const u = new URL(r.body.url)
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(u.searchParams.get('client_id'), 'cid-1')
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:8787/api/oauth/callback')
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  assert.ok(u.searchParams.get('code_challenge'))
  assert.equal(u.searchParams.get('state'), r.body.state)
  // callback 坏 state → 400 VALIDATION（state 校验先于换 token，不触真实端点）
  r = await J('/api/oauth/callback?state=bogus&code=x')
  assert.equal(r.status, 400); assert.equal(r.body.code, 'VALIDATION')
  // 无 oauth 能力的服务商 → VALIDATION
  r = await J('/api/oauth/start', { method: 'POST', body: JSON.stringify({ provider: 'qq', clientId: 'c' }) })
  assert.equal(r.status, 400); assert.equal(r.body.code, 'VALIDATION')
  // custom（其他邮箱）：缺服务器配置 / 内网主机 / 非法端口一律 VALIDATION（不落库、不连网）
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'custom', email: 'me@corp.com', kind: 'authcode', secret: 's' }) })
  assert.equal(r.status, 400); assert.equal(r.body.code, 'VALIDATION')
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'custom', email: 'me@corp.com', kind: 'authcode', secret: 's', imap: { host: '127.0.0.1', port: 993, secure: true }, smtp: { host: 'smtp.corp.com', port: 465, secure: true } }) })
  assert.equal(r.status, 400); assert.ok((r.body.message || '').includes('内网'), '内网主机必须被拒')
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'custom', email: 'me@corp.com', kind: 'authcode', secret: 's', imap: { host: 'imap.corp.com', port: 70000, secure: true }, smtp: { host: 'smtp.corp.com', port: 465, secure: true } }) })
  assert.equal(r.status, 400); assert.ok((r.body.message || '').includes('端口'), '非法端口必须被拒')
  // custom 公网主机：越过校验进入试连阶段（保留域 .example 必解析失败）→ NETWORK 且未落库
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'custom', email: 'me@corp.com', kind: 'authcode', secret: 's', imap: { host: 'imap.corp.example', port: 993, secure: true }, smtp: { host: 'smtp.corp.example', port: 465, secure: true }, label: '公司邮箱' }) })
  assert.equal(r.status, 400); assert.equal(r.body.code, 'NETWORK')
  // 未知账户 → 404 NOT_FOUND + 中文 hint
  r = await J('/api/threads?account=nope')
  assert.equal(r.status, 404); assert.equal(r.body.code, 'NOT_FOUND'); assert.ok(r.body.hint)
  r = await J('/api/send', { method: 'POST', body: JSON.stringify({ account: 'nope', to: ['a@x.com'] }) })
  assert.equal(r.status, 404); assert.equal(r.body.code, 'NOT_FOUND')
  // 绑定 mock → 201 响应仅白名单字段（凭据红线：vault.add 返回含密文的全量记录，不得直出）
  r = await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })
  assert.equal(r.status, 201)
  assert.deepEqual(Object.keys(r.body).sort(), ['createdAt', 'email', 'id', 'kind', 'label', 'provider'])
  const acc = r.body.id; accs.push(acc)
  // 列表带状态、无任何凭据字段
  r = await J('/api/accounts')
  assert.equal(r.status, 200)
  const mine = r.body.find(a => a.id === acc)
  assert.ok(mine && mine.status)
  for (const k of ['secret', 'secretEnc', 'oauth', 'clientId']) assert.ok(!(k in mine), `列表不得含 ${k}`)
  // 线程消息（express 对 :id 解码一次，id 含 ':' 与 '<>'）
  r = await J('/api/threads?account=' + acc)
  const th = r.body.threads.find(x => x.type === 'group')
  r = await J('/api/threads/' + encodeURIComponent(th.id) + '/messages')
  assert.equal(r.status, 200)
  assert.ok(r.body.messages.length >= 1)
  assert.ok(r.body.messages.every(x => x.id && x.from))
  // send 空收件人 → VALIDATION
  r = await J('/api/send', { method: 'POST', body: JSON.stringify({ account: acc, to: [], subject: 's', body: 'b' }) })
  assert.equal(r.status, 400); assert.equal(r.body.code, 'VALIDATION')
  // 已落库但未运行 sync 的账户 read → 404（markRead 对非运行账户抛 TypeError，须前置守卫）
  const idle = vault.add({ provider: 'mock', email: 'idle@x.com', kind: 'authcode', secret: 'any' })
  r = await J(`/api/threads/${encodeURIComponent(idle.id + ':<m1@x>')}/read`, { method: 'POST' })
  assert.equal(r.status, 404); assert.equal(r.body.code, 'NOT_FOUND')
  vault.remove(idle.id)
  // 解绑 → 200，vault 记录即删（密文不留残），随后线程 404
  r = await J('/api/accounts/' + acc, { method: 'DELETE' })
  assert.equal(r.status, 200)
  assert.ok(!vault.list().some(a => a.id === acc))
  // 解绑不留孤儿水位：state.json 中该账户条目必须随凭据一并删除
  assert.ok(!(acc in JSON.parse(readFileSync(join(process.env.MAILMSG_DATA_DIR, 'state.json'), 'utf8'))))
  r = await J('/api/threads?account=' + acc)
  assert.equal(r.status, 404)
  // CORS：仅 loopback 源放行；预检 204
  let res = await fetch(base + '/api/health', { headers: { Origin: 'http://localhost:5173' } })
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173')
  res = await fetch(base + '/api/health', { headers: { Origin: 'http://evil.example' } })
  assert.equal(res.headers.get('access-control-allow-origin'), null)
  res = await fetch(base + '/api/accounts', { method: 'OPTIONS', headers: { Origin: 'http://127.0.0.1:5173', 'Access-Control-Request-Method': 'POST' } })
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173')
})
// 合并前审阅：未归一（无 code）的意外错误只回固定文本——底层 message 可能带绝对路径或库内部信息
test('意外错误不回显底层文本', async t => {
  const rec = vault.add({ provider: 'mock', email: 'leak@x.com', kind: 'authcode', secret: 'any' })
  const engine = {
    rawOf: () => { throw new Error("ENOENT: no such file or directory, open '/home/me/.mailmsg/vault.json'") },
    status: () => 'ready', start: async () => {}, stop: () => {}, forget: () => {}, markRead: async () => {},
    on() {}, off() {}, emit() {},
  }
  const srv = createApp({ engine, wx: { configFor: async () => ({ ready: false }) } }).listen(0, '127.0.0.1')
  t.after(() => { srv.close(); srv.closeAllConnections(); vault.remove(rec.id) })
  await new Promise(r => srv.once('listening', r))
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/threads?account=${rec.id}`)
  const body = await res.json()
  assert.equal(res.status, 500)
  assert.equal(body.code, 'SERVER')
  assert.ok(!body.message.includes('ENOENT') && !body.message.includes('vault.json'), `响应含底层文本：${body.message}`)
  assert.ok(body.hint, '错误必须带可行动 hint')
})

// 附件按需下载（live）：列表下发 uid/folder/part 三要素，下载按 part 取回原始字节；
// 参数越界、非附件段、未同步文件夹一律归一错误，绝不代取任意 section
test('GET /api/attachments 取回附件字节 + 参数校验 + 超限 413', async t => {
  const m = await startMock({})
  PRESETS.mock.imap.port = m.imapPort
  PRESETS.mock.smtp.port = m.smtpPort
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  let acc
  t.after(async () => { if (acc) { engine.stop(acc); vault.remove(acc) } if (srv.listening) { srv.close(); srv.closeAllConnections() } await m.close() })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  acc = (await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })).body.id
  const th = (await J('/api/threads?account=' + acc)).body.threads.find(x => x.type === 'group')
  const msg = th.messages.find(x => x.attachments.length)
  assert.deepEqual(msg.attachments, [{ name: 'route.pdf', size: '412 B', type: 'application/pdf', part: '2' }])
  assert.equal(msg.uid, 3); assert.equal(msg.folder, 'INBOX')
  const q = `account=${acc}&folder=INBOX&uid=3&part=2`
  let res = await fetch(`${base}/api/attachments?${q}`)
  const buf = Buffer.from(await res.arrayBuffer())
  assert.equal(res.status, 200)
  assert.ok(buf.equals(ATTACH_BYTES), '下载字节须与附件原文一致')
  assert.equal(res.headers.get('content-type'), 'application/pdf')
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  assert.match(res.headers.get('content-disposition'), /^attachment; filename="route\.pdf"; filename\*=UTF-8''route\.pdf$/)
  // 正文段（part 1）不是附件、不存在的编号、未同步的 mailbox → 404；畸形参数 → 400 VALIDATION
  for (const bad of [{ folder: 'INBOX', part: '1' }, { folder: 'INBOX', part: '9' }, { folder: 'Trash', part: '2' }]) {
    const r = await J(`/api/attachments?account=${acc}&folder=${bad.folder}&uid=3&part=${bad.part}`)
    assert.equal(r.status, 404, `${bad.folder}/${bad.part} 应 404`)
    assert.equal(r.body.code, 'NOT_FOUND')
    assert.ok(r.body.hint)
  }
  for (const bad of ['folder=INBOX&uid=3&part=../etc/passwd', 'folder=INBOX&uid=3a&part=2', 'folder=INBOX&part=2']) {
    const r = await J(`/api/attachments?account=${acc}&${bad}`)
    assert.equal(r.status, 400, `${bad} 应 400`)
    assert.equal(r.body.code, 'VALIDATION')
  }
  assert.equal((await J(`/api/attachments?account=nope&folder=INBOX&uid=3&part=2`)).status, 404)
  // 上限护栏（内存态下载）：超限 413 且带可行动 hint
  process.env.MAILMSG_MAX_ATT_BYTES = '100'
  const big = await J(`/api/attachments?${q}`)
  assert.equal(big.status, 413)
  assert.equal(big.body.code, 'ATTACHMENT_TOO_LARGE')
  assert.ok(big.body.hint.includes('网页端'), `hint 须给出路：${big.body.hint}`)
  delete process.env.MAILMSG_MAX_ATT_BYTES
  // 下载不得影响同步：账户仍 ready
  assert.equal((await J('/api/accounts')).body.find(a => a.id === acc).status, 'ready')
})

// 块③ 发附件 + 回复全部：附件必须真的成为 MIME 的一部分（字段对上不等于信里带了文件），
// 且超界/畸形的请求要在建 SMTP 连接之前就被拦下——拿真连接去发一封注定被服务商退掉的信既慢又白挨退信
test('POST /api/send：附件成真 MIME、Cc 头随回复全部上行、超界不发信', async t => {
  const m = await startMock({})
  PRESETS.mock.imap.port = m.imapPort
  PRESETS.mock.smtp.port = m.smtpPort
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  let acc
  t.after(async () => { if (acc) { engine.stop(acc); vault.remove(acc) } if (srv.listening) { srv.close(); srv.closeAllConnections() } await m.close() })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  const send = body => J('/api/send', { method: 'POST', body: JSON.stringify({ account: acc, to: ['a@x.com'], subject: 'S', body: 'plain body marker', ...body }) })
  acc = (await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })).body.id
  const PAY = Buffer.from(Array.from({ length: 600 }, (_, i) => (i * 97) % 256)) // 非 ASCII 二进制：转码或截断都会被字节比对抓到
  const n0 = m.sent.length
  let r = await send({ cc: ['b@x.com', 'c@x.com'], attachments: [{ name: 'data-2.bin', type: 'application/octet-stream', content: PAY.toString('base64') }] })
  assert.equal(r.status, 200, `带附件须发送成功：${JSON.stringify(r.body)}`)
  assert.equal(m.sent.length, n0 + 1, 'SMTP 须实收这一封')
  const raw = String(m.sent.at(-1))
  assert.match(raw, /^Cc: b@x\.com, c@x\.com$/im, `回复全部的 Cc 头未上行：${raw.slice(0, 300)}`)
  const bm = raw.match(/boundary="?([^"\r\n;]+)"?/i)
  assert.ok(bm, `须为 multipart：${raw.slice(0, 300)}`)
  const att = raw.split('--' + bm[1]).find(p => /Content-Disposition: attachment/i.test(p))
  assert.ok(att, '附件段缺失')
  assert.match(att, /Content-Transfer-Encoding: base64/i)
  assert.match(att, /filename="?data-2\.bin"?/i, `附件文件名须原样上行：${att.slice(0, 200)}`)
  const b64 = att.slice(att.indexOf('\r\n\r\n') + 4).replace(/[\s-]/g, '')
  assert.ok(Buffer.from(b64, 'base64').equals(PAY), '附件解码字节须与原文一致')
  // 正文不因 multipart 化而丢失（ASCII 标记，避开 QP/base64 两种传输编码的歧义）
  assert.ok(raw.includes('plain body marker'), `正文段缺失：${raw.slice(0, 300)}`)
  // 中文文件名：须按 RFC 2231 带字符集上行，不得退化成问号或乱码
  r = await send({ attachments: [{ name: '报表.bin', content: Buffer.from('x').toString('base64') }] })
  assert.equal(r.status, 200)
  assert.match(String(m.sent.at(-1)), /filename\*\d*\*=utf-8''%E6%8A%A5%E8%A1%A8\.bin/i)
  // 无附件的普通信保持旧形状：不得凭空长出一个附件段
  r = await send({})
  assert.equal(r.status, 200)
  assert.doesNotMatch(String(m.sent.at(-1)), /Content-Disposition: attachment/i)
  // 超上限 → 413 + 发送口径 hint（不是下载口径），且一封都没发出去
  process.env.MAILMSG_MAX_SEND_BYTES = '1024'
  const n1 = m.sent.length
  r = await send({ attachments: [{ name: 'big.bin', content: Buffer.alloc(4000, 3).toString('base64') }] })
  assert.equal(r.status, 413)
  assert.equal(r.body.code, 'ATTACHMENT_TOO_LARGE')
  assert.match(r.body.hint, /压缩|更小|网页端|发送/, `hint 须给出路：${r.body.hint}`)
  assert.equal(m.sent.length, n1, '超界的信不得碰 SMTP')
  // 畸形附件 → 400 VALIDATION，同样不发信；响应不回显附件内容
  r = await send({ attachments: [{ content: PAY.toString('base64') }] })
  assert.equal(r.status, 400)
  assert.equal(r.body.code, 'VALIDATION')
  assert.ok(r.body.hint)
  assert.equal(m.sent.length, n1)
  assert.ok(!JSON.stringify(r.body).includes(PAY.toString('base64')), '响应不得回显附件内容')
  delete process.env.MAILMSG_MAX_SEND_BYTES
})

// 局域网真机验证（MAILMSG_BIND 显式放开监听）后，手机能看信/回信，但凭据仍只准从本机提交：
// 绑定类接口对非 loopback 请求 403，且拒绝必须发生在试连与落库之前。
// 加了应用层门禁之后，这里跑的是「手机已登录」的完整形态：过得了读信门禁，依旧过不了绑邮箱那道门（两层独立）。
test('绑定类接口只认 loopback 请求（局域网可读，不交凭据）', async t => {
  const m = await startMock({})
  PRESETS.mock.imap.port = m.imapPort
  PRESETS.mock.smtp.port = m.smtpPort
  const engine = createSync()
  const srv = createApp({ engine, isLoopback: () => false }).listen(0, '127.0.0.1') // 注入：把请求当远端来的
  const dropAll = (eng, email) => { for (const a of vault.list().filter(x => x.email === email)) { eng.stop(a.id); vault.remove(a.id) } }
  t.after(async () => { dropAll(engine, 'lan@x.com'); if (srv.listening) { srv.close(); srv.closeAllConnections() } await m.close(); auth.clearPassword() })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o = {}) => fetch(base + p, { headers: { 'Content-Type': 'application/json', ...(o.cookie ? { Cookie: o.cookie } : {}) }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  auth.clearPassword()
  auth.setPassword('lan-guard#2026')
  // 未登录连读信都到不了：门禁在业务之前（401 而不是 403 NOT_LOOPBACK，两层各说各的话）
  assert.equal((await J('/api/threads?account=any')).status, 401)
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'lan-guard#2026' }) })
  const cookie = String(login.headers.get('set-cookie')).split(';')[0]
  assert.match(cookie, /^mailmsg_session=/, '须先拿到已登录会话，才谈得上第二道门')
  for (const [p, body] of [['/api/accounts', { provider: 'mock', email: 'lan@x.com', kind: 'authcode', secret: 'any' }],
    ['/api/oauth/start', { provider: 'gmail', clientId: 'cid', email: 'me@gmail.com' }]]) {
    const r = await J(p, { method: 'POST', body: JSON.stringify(body), cookie })
    assert.equal(r.status, 403, `${p} 非本机请求须拒绝`)
    assert.equal(r.body.code, 'NOT_LOOPBACK')
    assert.match(r.body.hint, /127\.0\.0\.1/, `hint 要给出路：${r.body.hint}`)
    assert.ok(!JSON.stringify(r.body).includes('any'), '响应不得回显凭据')
  }
  assert.ok(!vault.list().some(a => a.email === 'lan@x.com'), '拒绝须发生在落库之前')
  // 纯函数口径：IPv4 回环 / IPv6 回环 / IPv4-mapped 回环放行；局域网、公网、未定义地址拒绝
  for (const [addr, ok] of [['127.0.0.1', true], ['127.5.5.5', true], ['::1', true], ['::ffff:127.0.0.1', true],
    ['192.168.40.122', false], ['10.0.0.5', false], ['::ffff:192.168.1.7', false], ['::', false], [undefined, false]]) {
    assert.equal(isLoopbackAddr(addr), ok, `isLoopbackAddr(${addr})`)
  }
  // 默认参数：电脑上的绑定页（本机请求）不得被守卫挡住
  const engine2 = createSync()
  const srv2 = createApp({ engine: engine2 }).listen(0, '127.0.0.1')
  let acc2
  t.after(async () => { if (acc2) engine2.stop(acc2); dropAll(engine2, 'ok@x.com'); srv2.close(); srv2.closeAllConnections() })
  await new Promise(r => srv2.once('listening', r))
  const res2 = await fetch(`http://127.0.0.1:${srv2.address().port}/api/accounts`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'mock', email: 'ok@x.com', kind: 'authcode', secret: 'any' }) })
  assert.equal(res2.status, 201, `本机绑定应放行：${JSON.stringify(await res2.json().catch(() => null))}`)
  acc2 = (await res2.json().catch(() => ({})))?.id
  if (acc2) vault.remove(acc2)
})
