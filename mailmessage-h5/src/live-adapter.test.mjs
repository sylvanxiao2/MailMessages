import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hydrate, keepLocalOnly, mergeOlderThreads, dedupeHits, threadIdOfHit, searchNote, folderLabel, refsOfThread, deleteNote } from './live-adapter.js'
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

/* ---------- ④-A 服务端搜索 + 会话分页 ---------- */
// 翻页取回的是更老的会话。整表替换会把用户已翻到的页抹掉（一有新邮件，翻出来的历史会话又不见了），
// 而重复 id 会让 React 撞 key、hydrate 的 overlay 找回第一份 → 必须按 id 去重后接在后面
test('mergeOlderThreads：更老的一页按 id 去重接在后面，已有条目以本地版为准', () => {
  const existing = [{ id: 'a1:<m1>', messages: [{ id: '<m1>' }] }, { id: 'a1:<m2>', pinned: true, messages: [] }]
  const out = mergeOlderThreads(existing, [{ id: 'a1:<m3>', messages: [{ id: '<m3>' }] }, { id: 'a1:<m1>', messages: [] }])
  assert.deepEqual(out.map(t => t.id), ['a1:<m1>', 'a1:<m2>', 'a1:<m3>'])
  assert.equal(out[1].pinned, true, '本地版（带 overlay）不被页里的裸数据覆盖')
  assert.equal(out[0].messages.length, 1)
  assert.equal(mergeOlderThreads(existing, []), existing, '没有新条目即原样返回，不制造新数组')
  assert.deepEqual(mergeOlderThreads(undefined, [{ id: 'x' }]).map(t => t.id), ['x'])
})

// 同一条会话既在「会话」段又在「邮件」段列出，用户会以为是两件事；命中去重要按 messageId
test('dedupeHits：已在本地段出现的邮件不再重复列，窗口外（本地没有）的命中保留', () => {
  const threads = [{ id: 'a1:<m1>', messages: [{ id: '<m1>' }, { id: '<m2>' }] }]
  const hits = [{ messageId: '<m1>' }, { messageId: '<m2>' }, { messageId: '<old@x>', synced: false }]
  assert.deepEqual(dedupeHits(hits, threads).map(h => h.messageId), ['<old@x>'])
  assert.deepEqual(dedupeHits(null, threads), [])
  assert.deepEqual(dedupeHits(hits, null).map(h => h.messageId), ['<m1>', '<m2>', '<old@x>'])
})

// 已同步的命中本地就有整条会话：直接开，不该再跑一趟网络（点开窗口外的信才需要 /messages/open）
test('threadIdOfHit：命中已在缓存里 → 回它所属会话 id，否则 null', () => {
  const threads = [{ id: 'a1:<m1>', messages: [{ id: '<m1>' }] }, { id: 'a1:<m9>', messages: [{ id: '<m9>' }, { id: '<old@x>' }] }]
  assert.equal(threadIdOfHit(threads, { messageId: '<old@x>' }), 'a1:<m9>')
  assert.equal(threadIdOfHit(threads, { messageId: '<nope>' }), null)
  assert.equal(threadIdOfHit([], { messageId: '<m1>' }), null)
})

// 回落缓存搜时必须说清「只搜了最近 30 天」——否则用户以为邮箱里真没有这封信
test('searchNote / folderLabel：来源与文件夹如实说明，不替服务商编造', () => {
  assert.match(searchNote('imap'), /全部/)
  assert.match(searchNote('cache'), /30 天/)
  assert.match(searchNote('mixed'), /30 天/)
  assert.equal(searchNote(''), '')
  assert.equal(folderLabel('INBOX'), '收件箱')
  assert.equal(folderLabel('Sent Messages'), 'Sent Messages', '各服务商叫法不同，原样显示别猜')
  assert.equal(folderLabel(''), '')
})


// ④-B：删除要落到服务商，但会话里混着「本地乐观自发」（还没有 uid）与草稿 —— 那些服务端根本没有，
// 拿它们去发 UID 会误删别的信；同一封在 INBOX/Sent 各有一条，也要按 folder:uid 去重
test('refsOfThread：只取服务端真实存在的信，按 folder:uid 去重', () => {
  const t = {
    messages: [
      { id: '<m1>', uid: 1, folder: 'INBOX' },
      { id: '<m2>', uid: 2, folder: 'INBOX' },
      { id: '<m2b>', uid: 2, folder: 'INBOX' },
      { id: '<s1>', uid: 1, folder: '已发送' },
      { id: '<local>', from: 'me' },              // 本地乐观自发：服务端还没有
      { id: '<draft>' },                           // 草稿
      null,
    ],
  }
  assert.deepEqual(refsOfThread(t), [{ folder: 'INBOX', uid: 1 }, { folder: 'INBOX', uid: 2 }, { folder: '已发送', uid: 1 }])
  assert.deepEqual(refsOfThread({ messages: [] }), [])
  assert.deepEqual(refsOfThread(null), [], '会话不存在也不炸')
})

test('refsOfThread：去重消息的副本引用也参与删除', () => {
  const t = { messages: [{ id: '<m1>', uid: 1, folder: 'INBOX', copies: [{ folder: '已发送', uid: 1 }] }] }
  assert.deepEqual(refsOfThread(t), [{ folder: 'INBOX', uid: 1 }, { folder: '已发送', uid: 1 }])
})

// 服务商没有独立回收站时，我们只打标记不真删：文案必须说清「还能在网页端找回」，不能假称已进回收站
test('deleteNote：搬进回收站与只打标记，说法不同', () => {
  assert.match(deleteNote({ mode: 'trash' }), /回收站/)
  assert.match(deleteNote({ mode: 'soft' }), /网页端/)
  assert.equal(deleteNote({}), '', '失败路径由调用方按错误码提示，这里不编文案')
})
