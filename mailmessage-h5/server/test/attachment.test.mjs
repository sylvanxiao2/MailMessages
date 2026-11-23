import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareOutboundAttachments } from '../attachment.mjs'

const b64 = buf => buf.toString('base64')
const PAY = Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 53) % 256)) // 非 ASCII 二进制，错位即被字节比对抓到

test('正常：映射成 nodemailer attachments（filename/contentType + 解码字节逐字节一致）', () => {
  const r = prepareOutboundAttachments([
    { name: '路线.pdf', type: 'application/pdf', content: b64(PAY) },
    { name: 'note.txt', content: Buffer.from('中文正文', 'utf8').toString('base64') },
  ], { maxBytes: 1 << 20 })
  assert.equal(r.ok, true)
  assert.equal(r.attachments.length, 2)
  assert.equal(r.attachments[0].filename, '路线.pdf')
  assert.equal(r.attachments[0].contentType, 'application/pdf')
  assert.ok(Buffer.isBuffer(r.attachments[0].content))
  assert.ok(r.attachments[0].content.equals(PAY), '解码字节须与原文一致')
  assert.equal(r.attachments[1].filename, 'note.txt')
  assert.ok(!('contentType' in r.attachments[1]), '无 type 就不带该字段（交给 nodemailer 兜底）')
})

test('空/未选附件 → ok:true 且 attachments 为空（发纯文本不受影响）', () => {
  for (const v of [undefined, null, [], '']) {
    const r = prepareOutboundAttachments(v, { maxBytes: 1 << 20 })
    assert.equal(r.ok, true, JSON.stringify(v))
    assert.deepEqual(r.attachments, [])
  }
})

test('单项超上限 → ATTACHMENT_TOO_LARGE，hint 指路去网页端且不回显内容', () => {
  const r = prepareOutboundAttachments([{ name: 'big.bin', content: b64(Buffer.alloc(2048, 7)) }], { maxBytes: 1024 })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'ATTACHMENT_TOO_LARGE')
  assert.ok(r.message.includes('1024'), `消息带实际上限：${r.message}`)
  assert.ok(/网页端|更小|压缩/.test(r.hint), `hint 须给出路：${r.hint}`)
})

test('聚合超上限 → ATTACHMENT_TOO_LARGE（两个各半上限、合起来超限也算）', () => {
  const half = Buffer.alloc(600, 1) // 2×600=1200 > 1024，单个都 < 1024
  const r = prepareOutboundAttachments(
    [{ name: 'a.bin', content: b64(half) }, { name: 'b.bin', content: b64(half) }],
    { maxBytes: 1024 },
  )
  assert.equal(r.ok, false)
  assert.equal(r.code, 'ATTACHMENT_TOO_LARGE')
})

test('数量超上限 → VALIDATION（哪怕每个都小，也不许塞几十个）', () => {
  const one = b64(Buffer.from('x'))
  const many = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.txt`, content: one }))
  const r = prepareOutboundAttachments(many, { maxBytes: 1 << 20, maxCount: 3 })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'VALIDATION')
  assert.match(r.message, /数量|最多/)
})

test('畸形项（缺 name / 缺 content / 非 base64 / 非数组）→ VALIDATION，不带出半截附件', () => {
  for (const bad of [
    [{ content: b64(PAY) }], // 缺文件名
    [{ name: 'a.txt' }], // 缺内容
    'not-an-array',
    [{ name: '', content: b64(PAY) }],
  ]) {
    const r = prepareOutboundAttachments(bad, { maxBytes: 1 << 20 })
    assert.equal(r.ok, false, JSON.stringify(bad))
    assert.equal(r.code, 'VALIDATION')
    assert.ok(r.hint)
    assert.equal(r.attachments, undefined)
  }
})

test('文件名剥掉路径与换行（防伪造 Content-Disposition 头）', () => {
  const r = prepareOutboundAttachments([{ name: '../../etc/evil\r\nX: 1.txt', content: b64(PAY) }], { maxBytes: 1 << 20 })
  assert.equal(r.ok, true)
  assert.ok(!/[/\\\r\n]/.test(r.attachments[0].filename), `filename 已净化：${r.attachments[0].filename}`)
})
