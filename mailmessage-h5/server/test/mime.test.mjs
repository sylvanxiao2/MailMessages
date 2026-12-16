import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse, header } from '../mime.mjs'

// 真实样本来自 QQ 邮箱（网关改写过的投递）：
// - uid 1081：整封 LF-only；From/Subject 为裸 GBK 字节、text/html; charset="gb2312"; CTE=7bit
// - uid 1053：同一封信里 X-QQ-* 行走 CRLF、From/Subject 行走 LF（行尾混用）
// 旧实现全程按 \r\n 切分，这两类信头体全丢（发件人空白、正文空白、列表摘要只剩乱码）
const GBK_HEX = 'ccdab1b6c6f3d2b5d3cacfe4'
const gbkBytes = () => Buffer.from(GBK_HEX, 'hex')
const gbkText = () => new TextDecoder('gb18030').decode(gbkBytes())

const lfMail = (nameBytes, subjBytes, bodyBytes) => Buffer.concat([
  Buffer.from('From: "', 'latin1'), nameBytes, Buffer.from('" <weixinteam@qq.com>\n', 'latin1'),
  Buffer.from('Subject: ', 'latin1'), subjBytes, Buffer.from('\n'),
  Buffer.from('MIME-Version: 1.0\nContent-Type: text/html; charset="gb2312"\nContent-Transfer-Encoding: 7bit\n\n', 'latin1'),
  Buffer.concat([Buffer.from('<html><body>', 'latin1'), bodyBytes, Buffer.from('</body></html>', 'latin1')]),
])

test('LF-only 邮件（GBK 头 + gb2312 正文）：头/正文完整解出', () => {
  const p = parse(lfMail(gbkBytes(), gbkBytes(), gbkBytes()))
  assert.equal(p.headers.get('from'), `"${gbkText()}" <weixinteam@qq.com>`)
  assert.equal(p.headers.get('subject'), gbkText())
  assert.ok(p.html && p.html.includes(gbkText()), 'gb2312 7bit 正文应按 charset 解码')
})

test('CRLF/LF 混用邮件（QQ 网关形态）：From/Subject 不丢', () => {
  const raw = Buffer.concat([
    Buffer.from('X-QQ-ACTION: no-bounce\r\nX-QQ-mid: bgapi2t1\r\n', 'latin1'),
    Buffer.from('From: "', 'latin1'), gbkBytes(), Buffer.from('" <10000@qq.com>\n', 'latin1'),
    Buffer.from('Subject: ', 'latin1'), gbkBytes(), Buffer.from('\n', 'latin1'),
    Buffer.from('Content-Type: text/plain; charset="gb2312"\nContent-Transfer-Encoding: 7bit\n\n', 'latin1'),
    gbkBytes(),
  ])
  const p = parse(raw)
  assert.equal(p.headers.get('from'), `"${gbkText()}" <10000@qq.com>`)
  assert.equal(p.headers.get('subject'), gbkText())
  assert.equal(p.text, gbkText())
})

test('裸 GBK 头按 GB18030 重解，不影响地址 ASCII 部分', () => {
  const raw = Buffer.concat([
    Buffer.from('From: =?utf-8?B??= "', 'latin1'), // 前半截 encoded-word 无效则原样保留
    gbkBytes(),
    Buffer.from('" <a@b.com>\nSubject: hi\n\nx', 'latin1'),
  ])
  const p = parse(raw)
  assert.match(p.headers.get('from'), new RegExp(gbkText().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
})

test('UTF-8 原始中文头（合法 UTF-8）不误伤', () => {
  const raw = Buffer.from('From: "微信团队" <weixinteam@qq.com>\nSubject: 激活你的微信公众平台\n\n正文', 'utf8')
  const p = parse(raw)
  assert.equal(p.headers.get('from'), '"微信团队" <weixinteam@qq.com>')
  assert.equal(p.headers.get('subject'), '激活你的微信公众平台')
  assert.equal(p.text, '正文')
})

test('传统 CRLF + RFC2047 encoded-word 主题回归', () => {
  const raw = Buffer.from('From: =?utf-8?B?5byg5LiJ?= <x@y.com>\r\nSubject: =?utf-8?Q?=E4=B8=AD=E6=96=87?= Re: hi\r\n\r\ntext', 'utf8')
  const p = parse(raw)
  assert.equal(p.headers.get('from'), '张三 <x@y.com>')
  assert.equal(p.headers.get('subject'), '中文 Re: hi')
})

test('纯 LF multipart/mixed（boundary 切割与行尾无关）', () => {
  const raw = Buffer.from([
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="bnd"',
    '',
    '--bnd',
    'Content-Type: text/plain; charset="utf-8"',
    '',
    '第一段',
    '--bnd',
    'Content-Type: application/octet-stream; name="a.bin"',
    'Content-Disposition: attachment; filename="a.bin"',
    '',
    'AAEC',
    '--bnd--',
    '',
  ].join('\n'), 'utf8')
  const p = parse(raw)
  assert.equal(p.text, '第一段')
  assert.deepEqual(p.attachments.map(a => a.name), ['a.bin'])
})
