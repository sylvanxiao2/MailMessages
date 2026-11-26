import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildThreads } from '../mapper.mjs'
import { parse, attachmentsOf } from '../mime.mjs'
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
test('自己发给自己仍是单聊，不产生空成员群聊', () => {
  const msgs = [M({ from: { address: 'me@x.com', name: 'Me' }, to: [{ address: 'me@x.com', name: '' }] })]
  const { threads } = buildThreads(msgs, 'a1', 'me@x.com')
  assert.equal(threads.length, 1)
  assert.equal(threads[0].type, 'single')
  assert.equal(threads[0].peer, 'me@x.com')
  assert.equal(threads[0].members, undefined)
})

test('同 Message-ID 的收件箱与已发送副本只显示一条消息', () => {
  const inbox = M({ folder: 'INBOX', uid: 1 })
  const sent = M({ folder: '已发送', uid: 1, flags: ['\\Seen'] })
  const { threads } = buildThreads([sent, inbox], 'a1', 'me@x.com')
  assert.equal(threads.length, 1)
  assert.equal(threads[0].messages.length, 1)
  assert.equal(threads[0].messages[0].folder, 'INBOX')
})

test('去重后仍保留另一文件夹的删除引用', () => {
  const inbox = M({ folder: 'INBOX', uid: 1 })
  const sent = M({ folder: '已发送', uid: 1, flags: ['\\Seen'] })
  const { threads } = buildThreads([sent, inbox], 'a1', 'me@x.com')
  assert.deepEqual(threads[0].messages[0].copies, [{ folder: '已发送', uid: 1 }])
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
// 缺陷回归：mixed → alternative + 附件 是真实客户端最常见的带附件结构，
// 旧解析只数顶层边界：alternative 段既不是 text/* 也不是 attachment，整段被跳过 → 正文丢失（视图上邮件正文空白）
test('嵌套 multipart 递归取正文（mixed → alternative + 附件）', () => {
  const raw = 'Content-Type: multipart/mixed; boundary="OUT"\r\n\r\n'
    + '--OUT\r\nContent-Type: multipart/alternative; boundary="IN"\r\n\r\n'
    + '--IN\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from('嵌套正文').toString('base64') + '\r\n'
    + '--IN\r\nContent-Type: text/html\r\n\r\n<p>html 正文</p>\r\n--IN--\r\n'
    + '--OUT\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="a.pdf"\r\n\r\nPDFBYTES\r\n'
    + '--OUT--\r\n'
  const p = parse(raw)
  assert.equal(p.text, '嵌套正文')
  assert.match(p.html, /html 正文/)
  assert.deepEqual(p.attachments, [{ name: 'a.pdf', size: 8 }])
  // 三层嵌套（mixed → related → alternative）同样要走到叶子
  const deep = 'Content-Type: multipart/mixed; boundary="A"\r\n\r\n--A\r\nContent-Type: multipart/related; boundary="B"\r\n\r\n'
    + '--B\r\nContent-Type: multipart/alternative; boundary="C"\r\n\r\n--C\r\nContent-Type: text/plain\r\n\r\n最深层正文\r\n--C--\r\n--A--\r\n'
  assert.equal(parse(deep).text, '最深层正文')
})
test('mime 折叠头展开（RFC 5322 continuation lines）', () => {
  const raw = 'Subject: Hello\r\n World\r\nReferences: <r1@x>\r\n <r2@x>\r\n\r\nbody'
  const p = parse(raw)
  assert.equal(p.headers.get('subject'), 'Hello World')
  assert.match(p.headers.get('references'), /<r1@x>/)
  assert.match(p.headers.get('references'), /<r2@x>/)
})
test('线程 root 取最早消息（非时序输入）', () => {
  const parent = M()
  const reply = M({ uid: 2, messageId: '<m2@x>', inReplyTo: '<m1@x>', from: { address: 'me@x.com', name: 'Me' }, to: [{ address: 'peer@x.com', name: '' }], subject: 'Re: Hi', date: 2000, flags: ['\\Seen'] })
  const { threads } = buildThreads([reply, parent], 'a1', 'me@x.com')
  assert.equal(threads.length, 1)
  assert.equal(threads[0].id, 'a1:<m1@x>')
  assert.equal(threads[0].messages[0].ts, 1000)
  // 主题回退合并同样不依赖输入顺序：晚信在前、早信在后
  const later = M({ uid: 2, messageId: '<m2@x>', subject: 'Re: 周末徒步', date: 2000 })
  const earlier = M({ subject: '周末徒步', date: 1000 })
  const r2 = buildThreads([later, earlier], 'a1', 'me@x.com')
  assert.equal(r2.threads.length, 1)
  assert.equal(r2.threads[0].id, 'a1:<m1@x>')
  assert.equal(r2.threads[0].messages[0].ts, 1000)
})
// 回归（Task 7 浏览器实测暴露）：真实服务商中文邮件几乎必带 RFC 2047 encoded-word 头
// 与 base64/QP 正文；不解码则气泡显示原始编码串
test('RFC 2047 头解码：B/Q 编码、相邻词空白忽略、发件人名', () => {
  const raw = 'Subject: =?UTF-8?B?57Sn5oCl6YCa55+l?=\r\nFrom: =?UTF-8?Q?=E5=BC=A0=E4=B8=89?= <z@x.com>\r\n\r\nx'
  const p = parse(raw)
  assert.equal(p.headers.get('subject'), '紧急通知')
  assert.equal(p.headers.get('from'), '张三 <z@x.com>')
  const split = 'Subject: =?UTF-8?B?57Sn5oCl?=\r\n =?UTF-8?B?6YCa55+l?=\r\n\r\nx'
  assert.equal(parse(split).headers.get('subject'), '紧急通知')
})
test('正文 CTE 解码：base64 / quoted-printable / charset', () => {
  const b64 = 'Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from('你好，世界').toString('base64') + '\r\n'
  assert.equal(parse(b64).text, '你好，世界')
  const qp = 'Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n=E4=BD=A0=E5=A5=BD=\r\nsoft\r\n'
  assert.equal(parse(qp).text, '你好soft')
  const gbk = 'Content-Type: text/plain; charset=gbk\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from([0xc4, 0xe3, 0xba, 0xc3]).toString('base64')
  assert.equal(parse(gbk).text, '你好')
})
test('multipart 内 base64 正文与编码附件名', () => {
  const raw = 'Content-Type: multipart/mixed; boundary="BB"\r\n\r\n--BB\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from('正文').toString('base64') + '\r\n--BB\r\nContent-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="=?UTF-8?B?5oql5ZGKLnBkZg==?="\r\n\r\n' + Buffer.from('PDFBYTES').toString('base64') + '\r\n--BB--\r\n'
  const p = parse(raw)
  assert.equal(p.text, '正文')
  assert.deepEqual(p.attachments, [{ name: '报告.pdf', size: 8 }])
})
// 附件下载按 IMAP section 号寻址，编号只能来自服务商的 BODYSTRUCTURE：嵌套 multipart 也要走进去，
// 具名文本段仍算正文不算附件（与旧解析同口径）
test('attachmentsOf 从 BODYSTRUCTURE 取 part（含嵌套），具名文本段不算附件', () => {
  const st = {
    type: 'multipart/mixed',
    childNodes: [
      { part: '1', type: 'text/plain' },
      { part: '2', type: 'multipart/alternative', childNodes: [{ part: '2.1', type: 'text/plain' }, { part: '2.2', type: 'text/html' }] },
      { part: '3', type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: 'a.pdf' }, size: 412 },
      { part: '4', type: 'image/png', parameters: { name: 'logo.png' } },
      { part: '5', type: 'text/plain', parameters: { name: 'note.txt' } },
    ],
  }
  assert.deepEqual(attachmentsOf(st), [
    { part: '3', name: 'a.pdf', type: 'application/pdf', size: 412 },
    { part: '4', name: 'logo.png', type: 'image/png', size: 0 },
  ])
  assert.deepEqual(attachmentsOf(undefined), [])
  // 整封即附件（单节点非文本）没有子编号，正文段按 IMAP 惯例是 TEXT
  assert.deepEqual(attachmentsOf({ type: 'application/pdf', disposition: 'attachment', dispositionParameters: { filename: 'x.pdf' }, size: 2048 }),
    [{ part: 'TEXT', name: 'x.pdf', type: 'application/pdf', size: 2048 }])
})
test('mapper 下发下载三要素 uid/folder/part 并把附件体积格式化', () => {
  const { threads } = buildThreads([M({ uid: 7, folder: 'INBOX', attachments: [{ part: '2', name: 'a.pdf', type: 'application/pdf', size: 412 }, { name: 'legacy.bin', size: 3145728 }] })], 'a1', 'me@x.com')
  const m = threads[0].messages[0]
  assert.equal(m.uid, 7); assert.equal(m.folder, 'INBOX')
  assert.deepEqual(m.attachments[0], { name: 'a.pdf', size: '412 B', type: 'application/pdf', part: '2' })
  assert.deepEqual(m.attachments[1], { name: 'legacy.bin', size: '3.0 MB' }) // 无 part＝本地解析兜底：只展示不给下载入口
})
