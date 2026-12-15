import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'delete-'))
process.env.MAILMSG_MOCK = '1'
const { startMock, mail } = await import('./mock-mail-server.mjs')
const { PRESETS } = await import('../providers.mjs')
const { createSync } = await import('../sync.mjs')
const { createApp } = await import('../api.mjs')
const vault = await import('../vault.mjs')

const withTimeout = (p, ms, label) => {
  let t
  return Promise.race([
    p,
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout(${ms}ms): ${label}`)), ms) }),
  ]).finally(() => clearTimeout(t))
}
const waitStatus = (eng, id, want, ms = 8000) => withTimeout(new Promise(res => {
  if (eng.status(id) === want) { res(); return }
  const h = (acc, s) => { if (acc === id && s === want) { eng.off('status', h); res() } }
  eng.on('status', h)
}), ms, `status ${want}`)
const nextChange = (eng, id) => withTimeout(new Promise(res => {
  const h = acc => { if (acc === id) { eng.off('changed', h); res() } }
  eng.on('changed', h)
}), 8000, 'changed')
// 一把带回收站的邮箱：INBOX 三封（其中 uid2 是自己发的）、已发送一封、回收箱空
const TRASH_BOX = { folders: ['INBOX', 'Sent', 'Trash'] }
const bootEngine = async (t, opts = TRASH_BOX) => {
  const m = await startMock(opts)
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  // 收尾连 vault 记录一起删：HTTP 绑定有同邮箱判重，残留会让后续用例 409
  t.after(() => { eng.stop(rec.id); vault.remove(rec.id) })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  return { m, rec, eng }
}
const has = (eng, id, mid) => eng.rawOf(id).some(x => x.messageId === mid)

test('删除落到回收站：COPY 进 Trash 后按 UID 精确清除，回收站列得出，IDLE 与重连都不复活', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  assert.ok(has(eng, rec.id, '<m1@x>'), '前提：uid1 已同步在册')
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete')
  assert.equal(out.mode, 'trash', '有回收站 → 先搬过去再清')
  assert.equal(out.deleted, 1)
  assert.deepEqual(out.moved, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }], 'COPYUID 映射与来源一起回给调用方，撤销时按它取回')
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [2, 3], '只清点名的那封（UID EXPUNGE），另两封不动')
  assert.equal(m.boxOf('Trash').length, 1, '信还在服务商手里，只是换了个文件夹')
  assert.ok(!has(eng, rec.id, '<m1@x>'), '缓存随之移出，会话列表不再出现')
  const tr = await withTimeout(eng.trashList(rec.id), 8000, 'trashList')
  assert.equal(tr.folder, 'Trash')
  assert.deepEqual(tr.items.map(i => i.subject), ['Hi'])
  assert.equal(tr.items[0].synced, false, '回收站的信不在同步缓存里，点开才取全文')
  // 删除是「顺路」操作：结束后必须把选中态交回 INBOX 并重启 IDLE，否则到件推送就此断掉
  const changed = nextChange(eng, rec.id)
  m.inject(mail({ subject: '删除后来信', mid: '<after@x>' }))
  await changed
  assert.ok(has(eng, rec.id, '<after@x>'), '删除之后 IDLE 仍能收新信')
  // 重连走全量重建：已删的不得被拉回缓存
  eng.stop(rec.id)
  await withTimeout(eng.start(rec.id), 8000, 'restart')
  await waitStatus(eng, rec.id, 'ready')
  assert.ok(!has(eng, rec.id, '<m1@x>'), '重连全量重建不得复活已删的信')
  assert.equal(eng.status(rec.id), 'ready')
  assert.equal(m.connectionCount(), 1, '删除路径不得泄漏连接')
  eng.stop(rec.id)
})

test('并发回收站清单与彻底删除不得串箱：清除只命中 Trash UID，完成后 INBOX IDLE 仍可用', async t => {
  let enterExpunge, releaseExpunge
  const entered = new Promise(r => { enterExpunge = r })
  const blocked = new Promise(r => { releaseExpunge = r })
  const selectedAtDelete = []
  const m = await startMock({
    ...TRASH_BOX,
    mailbox: { ...TRASH_BOX.mailbox, Trash: [{ uid: 1, flags: new Set(), raw: mail({ mid: '<trash@x>', subject: 'Trash one' }) }] },
    beforeCommand: async job => {
      if (job.cmd === 'EXPUNGE' && job.uid) {
        enterExpunge()
        await blocked
        selectedAtDelete.push(job.folder)
      }
    },
  })
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); vault.remove(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  const listing = eng.trashList(rec.id)
  const purge = eng.purgeMessages(rec.id, [{ folder: 'Trash', uid: 1 }])
  await withTimeout(entered, 8000, 'purge reached UID EXPUNGE')
  await new Promise(r => setTimeout(r, 20))
  releaseExpunge()
  const [, out] = await withTimeout(Promise.all([listing, purge]), 8000, 'concurrent trash operations')
  assert.equal(out.purged, 1)
  assert.deepEqual(selectedAtDelete, ['Trash'], '等待箱锁期间选中态不得被回切到 INBOX')
  assert.deepEqual(m.boxOf('Trash'), [], '回收站目标已清除')
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3], '同 UID 的收件箱邮件必须原样保留')
  const changed = nextChange(eng, rec.id)
  m.inject(mail({ subject: '并发删除后来信', mid: '<after-race@x>' }))
  await changed
  assert.ok(has(eng, rec.id, '<after-race@x>'), '回切与 IDLE 仍正确')
  assert.equal(m.connectionCount(), 1)
})

test('回收站清除与并发搜索不得借 mailbox 串箱，同 UID 收件箱邮件必须保留', async t => {
  let eng, search, searchStarted
  const started = new Promise(r => { searchStarted = r })
  const commands = []
  const m = await startMock({
    ...TRASH_BOX,
    mailbox: { ...TRASH_BOX.mailbox, Trash: [{ uid: 1, flags: new Set(), raw: mail({ mid: '<trash@x>', subject: 'Trash one' }) }] },
    beforeCommand: async job => {
      commands.push(job)
      if (job.cmd === 'STORE' && job.folder === 'Trash' && !search) { search = eng.searchMessages(rec.id, { q: 'Re: Hi' }); searchStarted() }
    },
  })
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  eng = createSync()
  t.after(async () => { eng.stop(rec.id); vault.remove(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  const purge = eng.purgeMessages(rec.id, [{ folder: 'Trash', uid: 1 }])
  await withTimeout(started, 8000, 'search started between STORE and EXPUNGE')
  const [out, found] = await withTimeout(Promise.all([purge, search]), 8000, 'interleaved purge and search')
  assert.equal(out.purged, 1)
  assert.equal(found && found.source, 'imap', JSON.stringify(commands))
  const expungeAt = commands.findIndex(c => c.cmd === 'EXPUNGE' && c.folder === 'Trash')
  const idleAt = commands.findIndex((c, i) => i > expungeAt && c.cmd === 'IDLE')
  const searchAt = commands.findIndex((c, i) => i > expungeAt && c.cmd === 'SEARCH')
  assert.ok(idleAt >= 0 && idleAt < searchAt, `搜索必须等清除完成并恢复 IDLE 后再开始：${JSON.stringify(commands.slice(expungeAt))}`)
  assert.deepEqual(m.boxOf('Trash'), [], '回收站目标已清除')
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3], '搜索切换选中箱后，清除不得误伤同 UID 的收件箱邮件')
  assert.deepEqual(m.boxOf('INBOX')[0].flags, [])
})

test('撤销删除：回收站副本按各自的 From 回原箱（自发回已发送），回收站不留原件', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  const del = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }, { folder: 'Sent', uid: 1 }]), 8000, 'delete')
  assert.equal(del.deleted, 2)
  assert.deepEqual(del.moved.map(r => r.folder), ['Trash', 'Trash'], '撤销要能拿服务端回给的引用（搬完之后 UID 变了）')
  assert.equal(m.boxOf('Trash').length, 2)
  assert.equal(m.boxOf('Sent').length, 0)
  const tr = await eng.trashList(rec.id)
  assert.deepEqual(tr.items.map(i => i.subject).sort(), ['Hi', 'Re: Hi'])
  const back = await withTimeout(eng.restoreMessages(rec.id, del.moved), 8000, 'restore')
  assert.equal(back.restored, 2)
  assert.equal(m.boxOf('Trash').length, 0, '回收站里的原件要清掉，不能一份信两处都在')
  // COPY 回来的信在目标箱里拿的是全新 UID（服务商不复用编号），所以只断言「回到哪个箱」，不断言 UID
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [2, 3, 4], '别人发来的回到收件箱')
  assert.deepEqual(m.boxOf('Sent').map(x => x.uid), [1], '自己发出的回到已发送')
  assert.ok(has(eng, rec.id, '<m1@x>') && has(eng, rec.id, '<s1@x>'), '两封都重回会话列表')
})

test('同一自发邮件的 INBOX/Sent 副本删除后，各自恢复原文件夹', async t => {
  const self = mail({ from: 'me@x.com', to: 'me@x.com', subject: '自发双副本', mid: '<self-copy@x>' })
  const { m, rec, eng } = await bootEngine(t, {
    ...TRASH_BOX,
    mailbox: {
      INBOX: [{ uid: 1, flags: new Set(), raw: self }],
      Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: self }],
      Trash: [],
    },
  })
  t.after(() => m.close())
  const del = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }, { folder: 'Sent', uid: 1 }]), 8000, 'delete self copies')
  assert.equal(del.deleted, 2)
  assert.deepEqual(del.moved.map(r => r.sourceFolder), ['INBOX', 'Sent'], '回收站引用必须记住每个副本的来源')
  const back = await withTimeout(eng.restoreMessages(rec.id, del.moved), 8000, 'restore self copies')
  assert.equal(back.restored, 2)
  assert.equal(m.boxOf('INBOX').length, 1, '收件箱副本回收件箱')
  assert.equal(m.boxOf('Sent').length, 1, '已发送副本回已发送')
  assert.equal(m.boxOf('Trash').length, 0)
  const restoredFolders = eng.rawOf(rec.id).filter(x => x.messageId === '<self-copy@x>').map(x => x.folder).sort()
  assert.deepEqual(restoredFolders, ['INBOX', 'Sent'], '恢复后缓存仍保留两个物理副本')
})

test('服务重启后回收站仍保留双副本来源，可一次恢复回各自文件夹', async t => {
  const self = mail({ from: 'me@x.com', to: 'me@x.com', subject: '重启后恢复双副本', mid: '<restart-copy@x>' })
  const { m, rec, eng } = await bootEngine(t, {
    ...TRASH_BOX,
    mailbox: {
      INBOX: [{ uid: 1, flags: new Set(), raw: self }],
      Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: self }],
      Trash: [],
    },
  })
  t.after(() => m.close())
  const del = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }, { folder: 'Sent', uid: 1 }]), 8000, 'delete before restart')
  assert.equal(del.deleted, 2)
  assert.deepEqual(m.boxOf('Trash').map(x => x.uid), [1, 2])

  eng.stop(rec.id)
  const restarted = createSync()
  t.after(() => restarted.stop(rec.id))
  await withTimeout(restarted.start(rec.id), 8000, 'start after restart')
  await waitStatus(restarted, rec.id, 'ready')

  const tr = await restarted.trashList(rec.id)
  assert.equal(tr.items.length, 1, '同一逻辑邮件只展示一项')
  assert.deepEqual(tr.items[0].refs, [
    { folder: 'Trash', uid: 1, sourceFolder: 'INBOX' },
    { folder: 'Trash', uid: 2, sourceFolder: 'Sent' },
  ], '刷新清单必须带回两个物理副本及持久化的来源')
  const back = await withTimeout(restarted.restoreMessages(rec.id, tr.items[0].refs), 8000, 'restore after restart')
  assert.equal(back.restored, 2)
  assert.equal(m.boxOf('INBOX').length, 1)
  assert.equal(m.boxOf('Sent').length, 1)
  assert.equal(m.boxOf('Trash').length, 0)
})

test('无 UIDPLUS 时双副本按来源揭标记，不得重复恢复收件箱而漏掉已发送', async t => {
  const self = mail({ from: 'me@x.com', to: 'me@x.com', subject: '软删双副本', mid: '<soft-copy@x>' })
  const { m, rec, eng } = await bootEngine(t, {
    ...TRASH_BOX,
    caps: ['IMAP4rev1', 'IDLE', 'SPECIAL-USE'],
    mailbox: {
      INBOX: [{ uid: 1, flags: new Set(), raw: self }],
      Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: self }],
      Trash: [],
    },
  })
  t.after(() => m.close())
  const del = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }, { folder: 'Sent', uid: 1 }]), 8000, 'soft delete self copies')
  assert.equal(del.deleted, 2)
  assert.ok(m.boxOf('INBOX')[0].flags.includes('\\Deleted'))
  assert.ok(m.boxOf('Sent')[0].flags.includes('\\Deleted'))
  const tr = await eng.trashList(rec.id)
  assert.equal(tr.items.length, 1)
  const back = await withTimeout(eng.restoreMessages(rec.id, tr.items[0].refs), 8000, 'restore soft self copies')
  assert.equal(back.restored, 2)
  assert.deepEqual(m.boxOf('INBOX')[0].flags, [], '收件箱副本恢复')
  assert.deepEqual(m.boxOf('Sent')[0].flags, ['\\Seen'], '已发送副本也恢复且保留已读')
  assert.equal(m.boxOf('Trash').length, 2, '无 UIDPLUS 不能物理清除多余副本')
  assert.ok(m.boxOf('Trash').every(x => x.flags.includes('\\Deleted')), '多余副本必须标记删除并保留原有其他标记')
  const cleared = await eng.trashList(rec.id)
  assert.equal(cleared.items.length, 0, '已标记的副本不得继续出现在回收站')
})

test('服务商没有回收站 → 只打 \Deleted 软删除，绝不真删；恢复即去掉标记', async t => {
  const { m, rec, eng } = await bootEngine(t, { folders: ['INBOX', 'Sent'] })
  t.after(() => m.close())
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete')
  assert.equal(out.mode, 'soft', '无回收站可搬 → 只能打标记')
  assert.equal(m.boxOf('INBOX').length, 3, '信还在服务商邮箱里，用户随时能在网页端找回')
  assert.deepEqual(m.boxOf('INBOX').find(x => x.uid === 1).flags, ['\\Deleted'], '打的正是 \Deleted')
  assert.ok(!has(eng, rec.id, '<m1@x>'), '但会话列表里不再出现')
  const tr = await withTimeout(eng.trashList(rec.id), 8000, 'trashList')
  assert.equal(tr.folder, null, '没有回收站文件夹，列表来自带标记的同步缓存')
  assert.deepEqual(tr.items.map(i => i.subject), ['Hi'])
  const back = await withTimeout(eng.restoreMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'restore')
  assert.equal(back.restored, 1)
  assert.deepEqual(m.boxOf('INBOX').find(x => x.uid === 1).flags, [])
  assert.ok(has(eng, rec.id, '<m1@x>'), '恢复后重新入列')
})

test('COPY 被服务商拒绝 → 放弃删除并回错，一封信都不许静默丢', async t => {
  const { m, rec, eng } = await bootEngine(t, { ...TRASH_BOX, copyUnsupported: true })
  t.after(() => m.close())
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete')
  assert.equal(out.code, 'COPY_FAILED', '搬不进回收站就不删（imapflow 把失败折成 false，不抛错）')
  assert.match(out.error, /./, '失败原因要带回来，否则界面只能说「不知为什么没删」')
  assert.equal(m.boxOf('INBOX').length, 3, '源箱一字未动')
  assert.ok(!m.boxOf('INBOX')[0].flags.includes('\\Deleted'), '也不得先打标记再失败')
  assert.ok(has(eng, rec.id, '<m1@x>'), '缓存照旧在册')
  assert.equal(eng.status(rec.id), 'ready', '删除失败不得把收信连接带崩')
})

test('跨文件夹删除部分完成：INBOX 已搬走而 Sent COPY 失败时返回已完成引用与失败项', async t => {
  const { m, rec, eng } = await bootEngine(t, { ...TRASH_BOX, copyFailAt: 2 })
  t.after(() => m.close())
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }, { folder: 'Sent', uid: 1 }]), 8000, 'partial delete')
  assert.equal(out.partial, true, '不能把前一个文件夹的成功谎报为原样未动')
  assert.equal(out.deleted, 1)
  assert.deepEqual(out.moved, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }], '已完成部分必须带来源并可撤销')
  assert.deepEqual(out.failed, [{ folder: 'Sent', uid: 1 }])
  assert.match(out.error, /部分完成/)
  assert.doesNotMatch(out.error, /原样未动/)
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [2, 3])
  assert.deepEqual(m.boxOf('Sent').map(x => x.uid), [1], 'COPY 失败的文件夹源件不动')
  assert.deepEqual(m.boxOf('Trash').map(x => x.uid), [1])
  const back = await withTimeout(eng.restoreMessages(rec.id, out.moved), 8000, 'undo completed part')
  assert.equal(back.restored, 1)
  assert.ok(has(eng, rec.id, '<m1@x>'), '已完成部分撤销后立即恢复')
  assert.equal(m.boxOf('Trash').length, 0)
})

test('无 COPYUID 时删除只认领 UIDNEXT 之后的新副本，不误认同名旧回收件', async t => {
  const m = await startMock({
    ...TRASH_BOX,
    omitCopyuid: true,
    mailbox: { Trash: [{ uid: 1, flags: new Set(), raw: mail({ mid: '<m1@x>', subject: 'Old copy' }) }] },
  })
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); vault.remove(rec.id); await m.close() })
  await withTimeout(eng.start(rec.id), 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete without COPYUID')
  assert.deepEqual(out.moved, [{ folder: 'Trash', uid: 2, sourceFolder: 'INBOX' }], '旧 uid1 同名副本不属于本次 COPY')
  assert.equal(out.deleted, 1)
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [2, 3])
  assert.deepEqual(m.boxOf('Trash').map(x => x.uid), [1, 2], '旧副本保留，新副本可精确恢复')
})

test('无 COPYUID 时恢复按新 UID 取回并清源；无法确认映射则保留源件', async t => {
  const { m, rec, eng } = await bootEngine(t, { ...TRASH_BOX, omitCopyuid: true })
  t.after(() => m.close())
  const del = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete')
  assert.deepEqual(del.moved, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }])
  const back = await withTimeout(eng.restoreMessages(rec.id, del.moved), 8000, 'restore without COPYUID')
  assert.equal(back.restored, 1)
  assert.deepEqual(m.boxOf('Trash'), [], '确认目标 UID 后才清回收站源件')
  assert.equal(m.boxOf('INBOX').filter(x => x.uid === 4).length, 1)
  assert.ok(has(eng, rec.id, '<m1@x>'), '恢复后立即入列，不等重连')
})

test('服务商不支持 UIDPLUS → 搬进回收站后只打标记（裸 EXPUNGE 会连坐同箱其它待删信），彻底删除回 UNSUPPORTED', async t => {
  const { m, rec, eng } = await bootEngine(t, { ...TRASH_BOX, caps: ['IMAP4rev1', 'IDLE', 'SPECIAL-USE'] })
  t.after(() => m.close())
  const out = await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]), 8000, 'delete')
  assert.equal(out.mode, 'trash', '有回收站仍然先搬')
  assert.equal(m.boxOf('Trash').length, 1)
  assert.equal(m.boxOf('INBOX').length, 3, '不能按 UID 精确清除就留着，绝不裸 EXPUNGE 连坐')
  assert.ok(m.boxOf('INBOX')[0].flags.includes('\\Deleted'))
  assert.ok(!has(eng, rec.id, '<m1@x>'), '会话列表按缓存口径不再出现')
  const tr = await withTimeout(eng.trashList(rec.id), 8000, 'trashList')
  assert.equal(tr.items.length, 1, '两处都在只算一条（按 Message-ID 归并）')
  const purge = await withTimeout(eng.purgeMessages(rec.id, [{ folder: 'Trash', uid: tr.items[0].uid }]), 8000, 'purge')
  assert.equal(purge.code, 'PURGE_UNSUPPORTED', '做不到「只删这一封」就不删，指路网页端')
  assert.equal(m.boxOf('Trash').length, 1)
})

test('回收站里的信可点开整封并回整条会话；未知文件夹与非整数 UID 不放过', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  await withTimeout(eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 3 }]), 8000, 'delete')
  const tr = await withTimeout(eng.trashList(rec.id), 8000, 'trashList')
  assert.equal(tr.items[0].subject, '周末徒步')
  const opened = await withTimeout(eng.pullOne(rec.id, { folder: tr.folder, uid: tr.items[0].uid }), 8000, 'pullOne')
  assert.ok(opened.thread, JSON.stringify(opened))
  assert.match(opened.thread.messages[0].body, /路线见附件/, '点开取到整封')
  assert.deepEqual((await eng.pullOne(rec.id, { folder: 'Nope', uid: 1 })).code, 'NOT_FOUND')
  assert.equal(eng.status(rec.id), 'ready')
})

test('syncing 与 offline 时删除、恢复、彻底删除统一拒绝，不降级软删除或继续写旧连接', async t => {
  let enterFetch, releaseFetch
  const entered = new Promise(r => { enterFetch = r })
  const blocked = new Promise(r => { releaseFetch = r })
  let firstFetch = true
  const m = await startMock({ ...TRASH_BOX, beforeCommand: async job => {
    if (firstFetch && job.cmd === 'FETCH' && job.folder === 'INBOX') { firstFetch = false; enterFetch(); await blocked }
  } })
  PRESETS.mock.imap.port = m.imapPort
  const rec = vault.add({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' })
  const eng = createSync()
  t.after(async () => { eng.stop(rec.id); vault.remove(rec.id); await m.close() })
  const starting = eng.start(rec.id)
  await withTimeout(entered, 8000, 'initial fetch')
  assert.equal(eng.status(rec.id), 'syncing')
  const duringSync = Promise.all([
    eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]),
    eng.restoreMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]),
    eng.purgeMessages(rec.id, [{ folder: 'Trash', uid: 1 }]),
  ])
  releaseFetch()
  await withTimeout(starting, 8000, 'start')
  await waitStatus(eng, rec.id, 'ready')
  assert.deepEqual((await duringSync).map(x => x.code), ['SYNC_OFF', 'SYNC_OFF', 'SYNC_OFF'])
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3])
  assert.deepEqual(m.boxOf('INBOX')[0].flags, [])
  assert.equal(m.storeLog.length, 0, '同步未完成不得发生任何 STORE/EXPUNGE')
  m.disconnect()
  await waitStatus(eng, rec.id, 'offline')
  const offline = await Promise.all([
    eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]),
    eng.restoreMessages(rec.id, [{ folder: 'INBOX', uid: 1 }]),
    eng.purgeMessages(rec.id, [{ folder: 'Trash', uid: 1 }]),
  ])
  assert.deepEqual(offline.map(x => x.code), ['SYNC_OFF', 'SYNC_OFF', 'SYNC_OFF'])
  assert.equal(m.storeLog.length, 0, '离线旧连接不得继续接收写操作')
})

test('删除/恢复/彻底删除：账户未知、连接不在线、空清单与越界文件夹的错误码齐备', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  assert.deepEqual((await eng.deleteMessages('nope', [{ folder: 'INBOX', uid: 1 }])).code, 'ACCOUNT_NOT_FOUND')
  assert.deepEqual((await eng.deleteMessages(rec.id, [])).code, 'REFS_MISSING')
  assert.deepEqual((await eng.deleteMessages(rec.id, [{ folder: 'Archive', uid: 1 }])).code, 'NOT_FOUND', '只允许本引擎同步过的文件夹')
  assert.deepEqual((await eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 999 }])).code, 'NOT_FOUND', '服务商里没有这个 UID')
  assert.deepEqual((await eng.restoreMessages(rec.id, [{ folder: 'INBOX', uid: 2 }])).code, 'NOT_DELETED', '没打标记的信不做「恢复」，也不许顺手 EXPUNGE')
  eng.stop(rec.id)
  assert.deepEqual((await eng.deleteMessages(rec.id, [{ folder: 'INBOX', uid: 1 }])).code, 'ACCOUNT_NOT_FOUND')
})

test('跨账户陈旧引用在删除、恢复与彻底删除前一律拒绝，不触碰任何邮箱', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  const stale = { account: 'another-account', folder: 'Trash', uid: 1 }
  const codes = await Promise.all([
    eng.deleteMessages(rec.id, [{ ...stale, folder: 'INBOX' }]),
    eng.restoreMessages(rec.id, [stale]),
    eng.purgeMessages(rec.id, [stale]),
  ])
  assert.deepEqual(codes.map(x => x.code), ['ACCOUNT_MISMATCH', 'ACCOUNT_MISMATCH', 'ACCOUNT_MISMATCH'])
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3])
  assert.deepEqual(m.boxOf('Trash'), [])
})

test('单次引用超过 200 封时删除、恢复与彻底删除全部拒绝，邮箱零写入', async t => {
  const { m, rec, eng } = await bootEngine(t)
  t.after(() => m.close())
  const refs = Array.from({ length: 201 }, () => ({ folder: 'INBOX', uid: 1 }))
  const codes = await Promise.all([
    eng.deleteMessages(rec.id, refs),
    eng.restoreMessages(rec.id, refs),
    eng.purgeMessages(rec.id, refs),
  ])
  assert.deepEqual(codes.map(x => x.code), ['REFS_LIMIT', 'REFS_LIMIT', 'REFS_LIMIT'])
  assert.ok(codes.every(x => /200/.test(x.error)))
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3])
  assert.deepEqual(m.boxOf('Trash'), [])
  assert.equal(m.storeLog.length, 0)
})

test('HTTP：POST /api/messages/delete + /restore + /purge + GET /api/trash 与参数校验', async t => {
  const m = await startMock(TRASH_BOX)
  PRESETS.mock.imap.port = m.imapPort
  const engine = createSync()
  const app = createApp({ engine })
  const srv = app.listen(0, '127.0.0.1')
  let id
  t.after(async () => {
    if (id) { engine.stop(id); vault.remove(id) }
    if (srv.listening) { srv.close(); srv.closeAllConnections() }
    await m.close()
  })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const J = (p, o) => fetch(base + p, { headers: { 'Content-Type': 'application/json' }, ...o }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }))
  id = (await J('/api/accounts', { method: 'POST', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })).body.id
  await waitStatus(engine, id, 'ready')

  assert.equal((await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ refs: [{ folder: 'INBOX', uid: 1 }] }) })).status, 400, '缺 account')
  assert.equal((await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: 'nope', refs: [{ folder: 'INBOX', uid: 1 }] }) })).status, 404)
  assert.equal((await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: 'x' }) })).status, 400, 'refs 必须是数组')
  assert.equal((await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: [{ folder: 'INBOX', uid: 'abc' }] }) })).status, 400, 'uid 必须整数')
  const deleteMessages = engine.deleteMessages
  let deleteCalls = 0
  engine.deleteMessages = (...args) => { deleteCalls++; return deleteMessages(...args) }
  const tooMany = await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: Array.from({ length: 201 }, () => ({ folder: 'INBOX', uid: 1 })) }) })
  assert.equal(tooMany.status, 400, '超限在 HTTP 边界拒绝，不落到邮箱操作')
  assert.equal(deleteCalls, 0, '非法数量不得进入同步引擎')
  assert.match(tooMany.body.message, /200/)
  engine.deleteMessages = deleteMessages
  assert.deepEqual(m.boxOf('INBOX').map(x => x.uid), [1, 2, 3])
  assert.equal(m.storeLog.length, 0)
  const deleted = await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: [{ folder: 'INBOX', uid: 1 }] }) })
  assert.equal(deleted.body.mode, 'trash')
  assert.deepEqual(deleted.body.moved, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }], 'HTTP 删除响应保留恢复来源')
  assert.equal(m.boxOf('Trash').length, 1)
  const tr = await J('/api/trash?account=' + id)
  assert.equal(tr.status, 200)
  assert.equal(tr.body.folder, 'Trash')
  assert.deepEqual(tr.body.items.map(i => i.subject), ['Hi'])
  assert.deepEqual(tr.body.items[0].refs, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }])
  assert.equal((await J('/api/trash?account=nope')).status, 404)
  assert.equal((await J('/api/messages/restore', { method: 'POST', body: JSON.stringify({ account: id, refs: tr.body.items[0].refs }) })).body.restored, 1, 'HTTP 恢复请求不得丢弃来源')
  assert.equal(m.boxOf('Trash').length, 0)
  assert.ok(engine.rawOf(id).some(x => x.messageId === '<m1@x>'), '恢复后 /api/threads 里又要出现')
  const del2 = await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: [{ folder: 'INBOX', uid: 3 }] }) })
  assert.equal(del2.body.mode, 'trash')
  assert.deepEqual(del2.body.moved, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }])
  const tr2 = await J('/api/trash?account=' + id)
  assert.deepEqual(tr2.body.items[0].refs, [{ folder: 'Trash', uid: 1, sourceFolder: 'INBOX' }])
  assert.equal((await J('/api/messages/purge', { method: 'POST', body: JSON.stringify({ account: id, refs: tr2.body.items[0].refs }) })).body.purged, 1)
  assert.equal(m.boxOf('Trash').length, 0, '彻底删除后回收站清空')
  assert.equal((await J('/api/messages/purge', { method: 'POST', body: JSON.stringify({ account: id, refs: [] }) })).status, 400)
  engine.stop(id)
  assert.equal((await J('/api/messages/delete', { method: 'POST', body: JSON.stringify({ account: id, refs: [{ folder: 'INBOX', uid: 1 }] }) })).status, 404, '已停同步的账户：404 而不是 500')
})
