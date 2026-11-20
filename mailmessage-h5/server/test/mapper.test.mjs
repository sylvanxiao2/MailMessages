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