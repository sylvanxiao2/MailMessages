import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hydrate, keepLocalOnly } from './live-adapter.js'
test('hydrate 保留 overlay + accounts 映射 + contacts 去重', () => {
  const old = { accounts: [], threads: [{ id: 'a1:<m1@x>', pinned: true, muted: false, draftData: { subject: 'D' }, messages: [] }], contacts: [{ address: 'peer@x.com', name: '旧名', saved: true }] }
  const out = hydrate(old, { accounts: [{ id: 'a1', email: 'me@x.com', provider: 'mock' }], threads: [{ id: 'a1:<m1@x>', type: 'single', peer: 'peer@x.com', messages: [{ id: '<m1@x>' }], unread: 1 }], contacts: [{ address: 'peer@x.com', name: '新名', saved: false }, { address: 'b@x.com', name: 'B', saved: false }] })
  assert.equal(out.threads[0].pinned, true)
  assert.deepEqual(out.threads[0].draftData, { subject: 'D' })
  assert.equal(out.accounts[0].primary, true)
  assert.equal(out.contacts.find(c => c.address === 'peer@x.com').saved, true) // 已存联系人不被陌生人覆盖
  assert.equal(out.contacts.length, 2)
})
test('hydrate 保留未回显的乐观已发消息，回显后按 id 去重', () => {
  const old = { accounts: [], threads: [{ id: 'a1:<m1@x>', messages: [{ id: '<m1@x>', from: 'peer@x.com' }, { id: '<sent9@x>', from: 'me', subject: 'Re: Hi', body: '乐观追加', ts: 99 }] }], contacts: [] }
  const data = { accounts: [{ id: 'a1', email: 'me@x.com', provider: 'mock' }], threads: [{ id: 'a1:<m1@x>', type: 'single', peer: 'peer@x.com', messages: [{ id: '<m1@x>', from: 'peer@x.com' }], unread: 0 }], contacts: [] }
  const out = hydrate(old, data)
  assert.equal(out.threads[0].messages.length, 2) // 服务端未回显 Sent 副本前，乐观消息不丢
  assert.equal(out.threads[0].messages[1].id, '<sent9@x>')
  const echoed = { ...data, threads: [{ ...data.threads[0], messages: [{ id: '<m1@x>', from: 'peer@x.com' }, { id: '<sent9@x>', from: 'me@x.com', subject: 'Re: Hi', body: '乐观追加', ts: 100 }] }] }
  const out2 = hydrate(out, echoed)
  assert.equal(out2.threads[0].messages.length, 2) // 回显到达 → 按 messageId 去重，服务端版本为准
  assert.equal(out2.threads[0].messages[1].ts, 100)
})

test('keepLocalOnly：本地新发会话活过增量覆盖，回显后不重复', () => {
  const local = [
    { id: 'a1:<new1@x>', type: 'single', peer: 'newpeer@x.com', messages: [{ id: '<new1@x>', from: 'me' }] },
    { id: 'a1:<m1@x>', messages: [{ id: '<m1@x>', from: 'peer@x.com' }, { id: '<s2@x>', from: 'me' }] }, // 有来信 → 不是纯自发
    { id: 'a1:<empty@x>', messages: [] },
  ]
  const next = [{ id: 'a2:<m9@x>', messages: [{ id: '<m9@x>', from: 'peer@x.com' }] }]
  const out = keepLocalOnly(local, next)
  assert.deepEqual(out.map(t => t.id), ['a2:<m9@x>', 'a1:<new1@x>']) // 只接回纯自发且服务端未返回的线程
  const echoed = [{ id: 'a2:<m9@x>', messages: [] }, { id: 'a1:<new1@x>', messages: [{ id: '<new1@x>', from: 'me' }] }]
  assert.equal(keepLocalOnly(local, echoed), echoed) // 服务端已回显 → 原样返回，不产生重复线程
})

// 缺陷：一封还没发出的草稿挂在「还没有任何消息」的新线程上，服务端自然不返回它。
// 增量刷新按服务端列表重建 state.threads → 草稿整条消失（写草稿→返回→来一封信→草稿没了）
test('keepLocalOnly：未发送的草稿线程也不得被增量抹掉', () => {
  const local = [
    { id: 'a1:<draft1>', messages: [], draft: '主题 · 正文', draftData: { subject: '主题', body: '正文', to: ['x@y.com'] } },
    { id: 'a1:<blank>', messages: [] }, // 既无消息也无草稿：本来就该消失
  ]
  const next = [{ id: 'a2:<m9>', messages: [{ id: '<m9>', from: 'p@x' }] }]
  assert.deepEqual(keepLocalOnly(local, next).map(t => t.id), ['a2:<m9>', 'a1:<draft1>'])
  // 草稿已发出去、服务端回显到达 → 不再凭空接回
  const sent = [{ id: 'a2:<m9>', messages: [] }, { id: 'a1:<draft1>', messages: [{ id: '<m9>', from: 'me' }], draft: '', draftData: null }]
  assert.equal(keepLocalOnly(local, sent), sent)
})
