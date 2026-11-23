import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyRecipients } from './reply.js'

// 回复的收件人必须只看「被回复的那一封信」的头，而不是整条会话的成员：
// 微信式会话把 to∪cc 并成群成员，但真实邮件里回信对象是这封信的发件人，回复全部才扩到这封信的其他收件人
test('回复（非全部）：收件人=原信发件人，抄送为空', () => {
  const last = { from: 'ann@corp.com', to: ['me@x.com', 'bob@corp.com'], cc: ['carol@corp.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', false), { to: ['ann@corp.com'], cc: [] })
})

test('回复（非全部）：收到自己发出的信（群发副本）→ 回给这封信的主收件人，而非自己', () => {
  const last = { from: 'me@x.com', to: ['ann@corp.com', 'bob@corp.com'], cc: ['carol@corp.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', false), { to: ['ann@corp.com'], cc: [] })
})

// 回复全部：发件人 + 原收件人进 To，原抄送保持抄送语义进 Cc
test('回复全部：发件人与原收件人进 To，原抄送进 Cc', () => {
  const last = { from: 'ann@corp.com', to: ['me@x.com', 'bob@corp.com'], cc: ['carol@corp.com', 'dan@corp.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', true), {
    to: ['ann@corp.com', 'bob@corp.com'],
    cc: ['carol@corp.com', 'dan@corp.com'],
  })
})

test('回复全部：自己发出的信 → 收件人/抄送各自归位（把自己剔掉，别发给自己）', () => {
  const last = { from: 'me@x.com', to: ['ann@corp.com', 'bob@corp.com'], cc: ['carol@corp.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', true), {
    to: ['ann@corp.com', 'bob@corp.com'],
    cc: ['carol@corp.com'],
  })
})

test('地址大小写归一并去重（To 与 Cc 之间也不重复出现）', () => {
  const last = { from: 'Ann@Corp.com', to: ['ME@x.com', 'bob@corp.com', 'Bob@corp.com'], cc: ['ANN@corp.com'] }
  const r = replyRecipients(last, 'me@x.com', true)
  assert.deepEqual(r.to, ['ann@corp.com', 'bob@corp.com'])
  assert.deepEqual(r.cc, []) // ann 已在 To，不再重复进 Cc
})

test('无抄送时 cc 恒为空数组（不是 undefined，后端按数组处理）', () => {
  const last = { from: 'ann@corp.com', to: ['me@x.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', true), { to: ['ann@corp.com'], cc: [] })
})

test('头信息缺发件人时退回会话成员表（去掉自己）：保证绝不发空收件人', () => {
  const last = { from: '', to: [], cc: [] }
  const members = ['ann@corp.com', 'me@x.com', 'bob@corp.com']
  assert.deepEqual(replyRecipients(last, 'me@x.com', true, members), { to: ['ann@corp.com', 'bob@corp.com'], cc: [] })
})

test('退回成员表也只回发件人视角：非全部时取成员表首个收件人', () => {
  const last = { from: '', to: [], cc: [] }
  const members = ['ann@corp.com', 'bob@corp.com']
  assert.deepEqual(replyRecipients(last, 'me@x.com', false, members), { to: ['ann@corp.com'], cc: [] })
})

// 缺陷：客户端把「自己发的信」统一记成 from:'me'（live 乐观追加的气泡、以及已发送回显都走这个约定），
// 只比 own 邮箱会认不出是自己 → 把字面量 'me' 当地址交给 SMTP，服务商回 No recipients defined
test('from 为客户端自发约定 me 时按自己发出的信处理（不得把 me 当地址发出去）', () => {
  const last = { from: 'me', to: ['ann@corp.com', 'bob@corp.com'], cc: ['carol@corp.com'] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', false), { to: ['ann@corp.com'], cc: [] })
  assert.deepEqual(replyRecipients(last, 'me@x.com', true), { to: ['ann@corp.com', 'bob@corp.com'], cc: ['carol@corp.com'] })
})

test('成员表兜底同样剔掉 me 占位（自发约定不是地址）', () => {
  const last = { from: '', to: [], cc: [] }
  assert.deepEqual(replyRecipients(last, 'me@x.com', true, ['me', 'ann@corp.com']), { to: ['ann@corp.com'], cc: [] })
})
