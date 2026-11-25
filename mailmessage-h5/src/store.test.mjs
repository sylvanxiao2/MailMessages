import { test } from 'node:test'
import assert from 'node:assert/strict'

const values = new Map([['mailmessage-mode', 'live']])
globalThis.localStorage = {
  getItem: k => values.has(k) ? values.get(k) : null,
  setItem: (k, v) => values.set(k, String(v)),
  removeItem: k => values.delete(k),
}
globalThis.location = { port: '8787', hash: '' }
globalThis.window = {}
globalThis.document = { body: {}, documentElement: { dataset: {} } }
globalThis.addEventListener = () => {}
globalThis.removeEventListener = () => {}
globalThis.EventSource = class { addEventListener() {} close() {} }
const nativeSetTimeout = globalThis.setTimeout
globalThis.setTimeout = (fn, ms, ...args) => { const timer = nativeSetTimeout(fn, ms, ...args); timer.unref?.(); return timer }
globalThis.fetch = async url => ({ ok: true, json: async () => String(url).includes('/auth/status') ? { local: true, configured: false, signedIn: true } : {} })
const S = await import('./store.js')
const hit = (account, subject) => ({ account, folder: 'Trash', uid: 1, messageId: `<${account}@x>`, subject })
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

test('回收站迟到响应不得覆盖新账号清单', async () => {
  S.getState().accounts = [{ id: 'a', email: 'a@x.com', primary: true }, { id: 'b', email: 'b@x.com', primary: false }]
  S.getState().filter = 'a'
  const slow = deferred()
  const calls = []
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts })
    const account = new URL(String(url), 'http://x').searchParams.get('account')
    const body = account === 'a' ? await slow.promise : { folder: 'Trash', items: [hit('b', 'B mail')] }
    return { ok: true, json: async () => body }
  }
  const first = S.loadTrash()
  S.getState().filter = 'b'
  await S.loadTrash()
  slow.resolve({ folder: 'Trash', items: [hit('a', 'A mail')] })
  await first
  assert.equal(S.ui.trash.account, 'b')
  assert.deepEqual(S.ui.trash.items.map(x => x.subject), ['B mail'])
  assert.equal(calls.length, 2)
})

test('跨文件夹部分删除保留未完成会话并允许撤销已完成部分', async () => {
  S.getState().accounts = [{ id: 'a', email: 'a@x.com', primary: true }]
  S.getState().filter = 'a'
  const inbox = { id: '<m1@x>', uid: 1, folder: 'INBOX', account: 'a' }
  const sent = { id: '<s1@x>', uid: 1, folder: 'Sent', account: 'a' }
  const original = { id: 'a:<m1@x>', account: 'a', type: 'single', peer: 'p@x.com', messages: [inbox, sent] }
  S.getState().threads = [original]
  let restored = false
  const calls = []
  globalThis.fetch = async (url, opts) => {
    const path = String(url)
    calls.push({ path, body: opts && JSON.parse(opts.body || '{}') })
    let body
    if (path.includes('/messages/delete')) body = { mode: 'trash', deleted: 1, moved: [{ folder: 'Trash', uid: 1 }], failed: [{ folder: 'Sent', uid: 1 }], partial: true, error: '部分完成：Sent 复制失败' }
    else if (path.includes('/messages/restore')) { restored = true; body = { restored: 1 } }
    else if (path.includes('/threads?')) body = { threads: [{ ...original, messages: restored ? [inbox, sent] : [sent] }], contacts: [] }
    else body = {}
    return { ok: true, json: async () => body }
  }
  S.delThread(original.id)
  await new Promise(r => setImmediate(r))
  const note = S.ui.toasts.at(-1)
  assert.match(note.msg, /部分完成/)
  assert.equal(typeof note.undo, 'function')
  assert.ok(S.getState().threads.some(t => t.id === original.id), '未完成的 Sent 邮件所在会话不得从列表消失')
  S.undoToast(note.id)
  await new Promise(r => setImmediate(r))
  const restore = calls.find(c => c.path.includes('/messages/restore'))
  assert.deepEqual(restore.body, { account: 'a', refs: [{ account: 'a', folder: 'Trash', uid: 1 }] }, '撤销固定使用原账户与条目归属')
})
