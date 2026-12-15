import { test } from 'node:test'
import assert from 'node:assert/strict'

const values = new Map([['mailmessage-mode', 'live']])
globalThis.localStorage = {
  getItem: k => values.has(k) ? values.get(k) : null,
  setItem: (k, v) => values.set(k, String(v)),
  removeItem: k => values.delete(k),
}
globalThis.location = { port: '8787', hash: '', origin: 'http://127.0.0.1:8787' }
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

test('RSS：推荐源全部 https 且信息完整；订阅落库名称/地址，坏地址拒绝', async () => {
  const st = S.getState(); const keep = st.feeds; st.feeds = []
  // live 模式下订阅会打服务端去真实抓取，本用例只验本地校验与落库形状
  const keepMode = globalThis.localStorage.getItem('mailmessage-mode')
  globalThis.localStorage.setItem('mailmessage-mode', 'demo')
  try {
    assert.ok(S.RSS_PRESETS.length >= 8)
    assert.ok(S.RSS_PRESETS.every(p => /^https:\/\//.test(p.url) && p.name && p.desc), '预置源必须全部 https')
    assert.equal(await S.rssAdd('ftp://x.com/a'), false)
    assert.equal(await S.rssAdd('not-a-url'), false)
    assert.ok(await S.rssAdd('https://sspai.com/feed', '少数派'))
    assert.ok(await S.rssAdd('https://example.com/my.xml'))
    const feeds = st.feeds
    assert.equal(feeds[0].name, '少数派')
    assert.equal(feeds[0].url, 'https://sspai.com/feed')
    assert.match(feeds[0].desc, /精选/)
    assert.equal(feeds[1].name, 'example.com')
  } finally {
    st.feeds = keep
    keepMode === null ? globalThis.localStorage.removeItem('mailmessage-mode') : globalThis.localStorage.setItem('mailmessage-mode', keepMode)
  }
})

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

test('回收站一次恢复逻辑邮件的全部物理副本', async () => {
  S.getState().accounts = [{ id: 'a', email: 'a@x.com', primary: true }]
  S.getState().filter = 'a'
  const item = {
    account: 'a', folder: 'Trash', uid: 2, messageId: '<copies@x>', subject: '双副本',
    refs: [
      { folder: 'Trash', uid: 1, sourceFolder: 'INBOX' },
      { folder: 'Trash', uid: 2, sourceFolder: 'Sent' },
    ],
  }
  S.ui.trash = { account: 'a', folder: 'Trash', items: [item] }
  const calls = []
  globalThis.fetch = async (url, opts) => {
    const path = String(url)
    calls.push({ path, body: opts && JSON.parse(opts.body || '{}') })
    const body = path.includes('/messages/restore') ? { restored: 2 }
      : path.includes('/trash?') ? { folder: 'Trash', items: [] }
        : path.includes('/threads?') ? { threads: [], contacts: [] } : {}
    return { ok: true, json: async () => body }
  }
  await S.restoreTrash(item)
  const restores = calls.filter(c => c.path.includes('/messages/restore'))
  assert.equal(restores.length, 1)
  assert.deepEqual(restores[0].body, {
    account: 'a',
    refs: [
      { account: 'a', folder: 'Trash', uid: 1, sourceFolder: 'INBOX' },
      { account: 'a', folder: 'Trash', uid: 2, sourceFolder: 'Sent' },
    ],
  })
})

test('回收站彻底删除只清除该逻辑邮件的全部回收站副本', async () => {
  S.getState().accounts = [{ id: 'a', email: 'a@x.com', primary: true }]
  S.getState().filter = 'a'
  const item = {
    account: 'a', folder: 'Trash', uid: 2, messageId: '<purge-copies@x>',
    refs: [
      { folder: 'INBOX', uid: 1 },
      { folder: 'Trash', uid: 1, sourceFolder: 'INBOX' },
      { folder: 'Trash', uid: 2, sourceFolder: 'Sent' },
    ],
  }
  S.ui.trash = { account: 'a', folder: 'Trash', items: [item] }
  const calls = []
  globalThis.fetch = async (url, opts) => {
    const path = String(url)
    calls.push({ path, body: opts && JSON.parse(opts.body || '{}') })
    const body = path.includes('/messages/purge') ? { purged: 2 }
      : path.includes('/trash?') ? { folder: 'Trash', items: [] }
        : path.includes('/threads?') ? { threads: [], contacts: [] } : {}
    return { ok: true, json: async () => body }
  }
  await S.purgeTrash(item)
  const purges = calls.filter(c => c.path.includes('/messages/purge'))
  assert.equal(purges.length, 1)
  assert.deepEqual(purges[0].body, {
    account: 'a',
    refs: [
      { account: 'a', folder: 'Trash', uid: 1, sourceFolder: 'INBOX' },
      { account: 'a', folder: 'Trash', uid: 2, sourceFolder: 'Sent' },
    ],
  })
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

test('稍后处理：延后隐藏、重复安排覆盖、手动恢复', () => {
  const st = S.getState()
  const t = { id: 'snooze-t1', type: 'single', peer: 'p', account: 'a', messages: [], unread: 0 }
  st.threads = [...st.threads, t]
  st.snoozed = []
  const r = S.snoozeThread(t.id, 'morning')
  assert.ok(r && r.until > Date.now(), 'snoozeThread 返回未来时间点')
  assert.ok(S.isSnoozed(t.id), '延后中')
  assert.equal(st.snoozed.length, 1)
  const firstUntil = st.snoozed[0].until
  const r2 = S.snoozeThread(t.id, 'tonight')
  assert.equal(st.snoozed.length, 1, '同一会话重复安排只覆盖，不叠加')
  assert.notEqual(st.snoozed[0].until, firstUntil, '覆盖为新档位时间')
  assert.equal(S.restoreSnoozed(t.id), true)
  assert.equal(S.restoreSnoozed(t.id), false, '重复恢复为假')
  assert.ok(!S.isSnoozed(t.id))
  st.snoozed = []
  st.threads = st.threads.filter(x => x.id !== t.id)
})

test('稍后处理：到点自动释放并返回被唤醒会话', () => {
  const st = S.getState()
  const mk = id => ({ id, type: 'single', peer: 'p' + id, account: 'a', messages: [], unread: 0 })
  const a = mk('snooze-a'), b = mk('snooze-b')
  st.threads = [...st.threads, a, b]
  st.snoozed = [
    { tid: a.id, until: Date.now() - 1000, label: '已过档', at: Date.now() },
    { tid: b.id, until: Date.now() + 60000, label: '还早', at: Date.now() },
  ]
  const woke = S.releaseDueSnoozed()
  assert.deepEqual(woke.map(t => t.id), [a.id], '只释放到点的')
  assert.deepEqual(st.snoozed.map(s => s.tid), [b.id])
  assert.ok(!S.isSnoozed(a.id) && S.isSnoozed(b.id))
  st.snoozed = []
  st.threads = st.threads.filter(x => !['snooze-a', 'snooze-b'].includes(x.id))
})

test('稍后处理：延后期间来新邮件提前恢复', () => {
  const st = S.getState()
  const mk = id => ({ id, type: 'single', peer: 'p' + id, account: 'a', messages: [], unread: 0 })
  const a = mk('snooze-c'), b = mk('snooze-d')
  st.threads = [...st.threads, a, b]
  st.snoozed = [{ tid: a.id, until: Date.now() + 60000, label: '明早 8:00', at: Date.now() }]
  S.wakeSnoozed('acct', [a, b])
  assert.deepEqual(st.snoozed.map(s => s.tid), [], '命中会话被提前移出')
  assert.ok(!S.isSnoozed(a.id) && !S.isSnoozed(b.id))
  const note = S.ui.toasts.at(-1)
  assert.match(note.msg, /提前恢复/)
  S.undoToast(note.id)
  st.snoozed = []
  st.threads = st.threads.filter(x => !['snooze-c', 'snooze-d'].includes(x.id))
})

test('每周周报：以最近一个周五 18:00 分期，跨期才重复触发', () => {
  const thu = new Date(2026, 11, 3, 17, 0).getTime() // 周四
  const fri17 = new Date(2026, 11, 4, 17, 0).getTime() // 周五 17:00
  const fri19 = new Date(2026, 11, 4, 19, 0).getTime() // 周五 19:00
  assert.equal(S.weeklyIndex(thu), S.weeklyIndex(fri17), '周五 18:00 前仍属上一期')
  assert.notEqual(S.weeklyIndex(fri17), S.weeklyIndex(fri19), '跨过周五 18:00 进入新一期')
})

test('每周周报：滚动 7 天统计收/发/欠回/附件，空窗口不发', () => {
  const st = S.getState()
  const keepThreads = st.threads, keepWk = S.ui.weeklyWeek, keepRep = st.settings.weeklyReport
  const t = { id: 'wk-t', type: 'single', peer: 'p', account: 'a', unread: 0, messages: [
    { id: 'm1', ts: Date.now() - S.DAY, from: 'other', subject: '近一天', body: 'b', attachments: [{ name: 'a.pdf' }] },
    { id: 'm2', ts: Date.now() - 2 * S.DAY, from: 'me', subject: '我发的', body: 'b', attachments: [] },
    { id: 'm3', ts: Date.now() - 10 * S.DAY, from: 'other', subject: '十天前', body: 'b', attachments: [] },
  ] }
  st.threads = [t]
  const stats = S.computeWeeklyStats()
  assert.equal(stats.received, 1, '只算 7 天内的对方来信')
  assert.equal(stats.sent, 1)
  assert.equal(stats.attachments, 1)
  assert.equal(stats.pendingReply, 1, '最后一封来自对方即视为待回')
  st.settings.weeklyReport = false
  assert.equal(S.runWeeklyReport(true), null, '开关关闭不发')
  st.settings.weeklyReport = true
  S.ui.weeklyWeek = -1
  const rep = S.runWeeklyReport()
  assert.ok(rep && rep.received === 1 && rep.sent === 1, '生成并落库')
  assert.equal(S.runWeeklyReport(), null, '同周不重复发')
  st.threads = [{ id: 'wk-e', type: 'single', peer: 'p', account: 'a', unread: 0, messages: [] }]
  S.ui.weeklyWeek = -1
  assert.equal(S.runWeeklyReport(), null, '收发全 0 的窗口不发')
  st.threads = keepThreads; S.ui.weeklyWeek = keepWk; st.settings.weeklyReport = keepRep
})

test('AI 速览：只取近 24h 对方来信并截断', () => {
  const st = S.getState()
  const keepThreads = st.threads
  const mk = (id, daysAgo, from) => ({ id, type: 'single', peer: from === 'me' ? undefined : 'p-' + id, account: 'a', unread: 1,
    messages: [{ id: 'mm-' + id, ts: Date.now() - daysAgo * S.DAY, from, subject: '主题' + id, body: '正文' + id, attachments: [] }] })
  st.threads = [mk('ai-a', 0.5, 'other'), mk('ai-b', 3, 'other'), mk('ai-c', 0.2, 'me')]
  const input = S.aiDigestInput()
  assert.equal(input.count, 1, '只要近 24h 对方来信')
  assert.match(input.text, /ai-a/)
  assert.doesNotMatch(input.text, /ai-c/, '自己发的不进摘要')
  st.threads = keepThreads
})

test('AI 速览：经本机服务代理外发并把结果写回，接口异常有错误态', async () => {
  const st = S.getState()
  const keepThreads = st.threads, keepAi = JSON.parse(JSON.stringify(st.settings.ai)), keepD = S.ui.aiDigest, keepFetch = globalThis.fetch
  st.threads = [{ id: 'ai-x', type: 'single', peer: 'p', account: 'a', unread: 1,
    messages: [{ id: 'mx', ts: Date.now() - 3600e3, from: 'other', subject: '排期', body: '请确认排期', attachments: [] }] }]
  st.settings.ai = { enabled: true, endpoint: 'https://x/chat', model: 'm1', apiKey: 'sk-test' }
  let called = null
  globalThis.fetch = async (url, opts) => {
    called = { url: String(url), headers: opts.headers, body: JSON.parse(opts.body) }
    return { ok: true, status: 200, json: async () => ({ text: '要点一\n要点二' }) }
  }
  const d1 = await S.runAiDigest()
  assert.equal(d1.error, undefined)
  assert.match(d1.body, /要点一/)
  assert.equal(called.url, '/api/ai/chat', '浏览器只打本机服务，不直连模型接口')
  assert.equal(called.body.endpoint, 'https://x/chat')
  assert.equal(called.body.apiKey, 'sk-test')
  assert.equal(called.body.model, 'm1')
  assert.equal(Array.isArray(called.body.messages), true)
  assert.ok(called.body.messages.some(m => m.role === 'user' && /排期/.test(m.content)), '来信内容进了 prompt')
  assert.equal(S.ui.aiDigest.title.includes('1 封'), true)
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ code: 'AI_HTTP', message: '余额不足', hint: '模型接口拒绝了这次请求，请核对密钥与模型 ID' }) })
  const d2 = await S.runAiDigest()
  assert.match(d2.error, /余额不足/, '接口错误进入错误态')
  st.threads = keepThreads; st.settings.ai = keepAi; S.ui.aiDigest = keepD; globalThis.fetch = keepFetch
})

test('AI 模型预设：选择即联动 endpoint/model，可反查与降级自定义', () => {
  const st = S.getState()
  const keepAi = JSON.parse(JSON.stringify(st.settings.ai))
  S.pickAiProvider('agnes')
  assert.equal(st.settings.ai.endpoint, 'https://api.agnes-ai.com/v1/chat/completions')
  assert.equal(st.settings.ai.model, 'agnes-3.0-flash')
  assert.equal(S.aiProviderKey(st.settings.ai), 'agnes')
  S.setAi({ model: 'my-model' })
  assert.equal(S.aiProviderKey(st.settings.ai), 'custom', '手改模型 ID 后按自定义处理')
  S.pickAiProvider('deepseek')
  assert.equal(st.settings.ai.model, 'deepseek-chat')
  assert.equal(S.aiProviderKey(st.settings.ai), 'deepseek')
  st.settings.ai = keepAi
})

test('写信 AI 助手：点采用才落稿，接口异常有错误态', async () => {
  const st = S.getState()
  const keepAi = JSON.parse(JSON.stringify(st.settings.ai)), keepD = S.ui.aiCompose, keepBody = S.ui.draft.body, keepFetch = globalThis.fetch
  st.settings.ai = { enabled: true, endpoint: 'https://x/chat', model: 'm1', apiKey: 'sk-test' }
  S.ui.draft.body = '原稿内容'
  let called = null
  globalThis.fetch = async (url, opts) => {
    called = { url: String(url), headers: opts.headers, body: JSON.parse(opts.body) }
    return { ok: true, status: 200, json: async () => ({ text: '润色后正文' }) }
  }
  const d1 = await S.runAiCompose('polish')
  assert.equal(d1.error, undefined)
  assert.match(d1.text, /润色后正文/)
  assert.equal(called.url, '/api/ai/chat', '浏览器只打本机服务，不直连模型接口')
  assert.equal(called.body.endpoint, 'https://x/chat')
  assert.equal(called.body.apiKey, 'sk-test')
  assert.equal(called.body.model, 'm1')
  assert.match(called.body.messages[1].content, /原稿内容/, '原稿进了 prompt')
  assert.equal(S.ui.draft.body, '原稿内容', '生成后未采用前不落稿')
  S.applyAiCompose()
  assert.equal(S.ui.draft.body, '润色后正文', '采用后覆盖正文')
  assert.equal(S.ui.aiCompose, null, '采用后清空结果卡片')
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ code: 'AI_HTTP', message: '服务异常', hint: '模型接口拒绝了这次请求，请核对密钥与模型 ID' }) })
  const d2 = await S.runAiCompose('shorten')
  assert.match(d2.error, /服务异常/, '接口错误进入错误态')
  st.settings.ai = { enabled: false, endpoint: '', model: '', apiKey: '' }
  const d3 = await S.runAiCompose('write')
  assert.match(d3.error, /未开启/, '未开启直接报错')
  st.settings.ai = keepAi; S.ui.aiCompose = keepD; S.ui.draft.body = keepBody; globalThis.fetch = keepFetch
})

test('三方接入（游戏）：Bearer 密钥透传、JSON 列表渲染、页面型点击走浏览器', async () => {
  const keepFetch = globalThis.fetch, keepWinOpen = globalThis.window.open
  let captured = null
  globalThis.fetch = async (url, opts) => {
    captured = { url: String(url), headers: opts.headers }
    return { ok: true, text: async () => JSON.stringify({ games: [
      { id: 1, title: '连接小店', url: 'https://g.example.com/a', page: true },
      { id: 2, url: 'https://g.example.com/b' }, // 缺标题丢弃
      { title: '脏地址', url: 'not-a-url' }, // 非 http(s) 丢弃
    ] }) }
  }
  S.setAdapter('games', { provider: 'remote', url: 'https://games.example.com/list.json', mode: '', key: 'sk-private' })
  for (let i = 0; i < 100 && S.ui.remote.loading === 'games'; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(captured.url, 'https://games.example.com/list.json')
  assert.equal(captured.headers.authorization, 'Bearer sk-private')
  const list = S.gameList()
  assert.equal(list.length, 1)
  assert.equal(list[0].kind, 'link')
  const opened = []
  globalThis.window.open = u => { opened.push(String(u)); return {} }
  S.openGame(list[0])
  assert.deepEqual(opened, ['https://g.example.com/a'], '页面型交给系统浏览器')
  // 还原 provider，避免污染后续用例
  S.setAdapter('games', { provider: 'local', url: '', mode: '', key: '' })
  globalThis.fetch = keepFetch; globalThis.window.open = keepWinOpen
})

test('三方接入（广告 · 京粉）：凭据走本机端点、仅 loopback origin 可用、网关失败进错误态', async () => {
  const keepFetch = globalThis.fetch, keepOrigin = globalThis.location.origin
  let captured = null
  globalThis.fetch = async (url, opts) => {
    if (String(url) !== '/api/jd/query') throw new Error('意外请求 ' + url)
    captured = { url: String(url), method: opts.method, body: JSON.parse(opts.body) }
    return { ok: true, text: async () => JSON.stringify({ code: '0', resultJson: { data: { list: [
      { goodsName: '机械键盘', skuId: '88', shopName: '自营', commissionInfo: { shareRatio: 0.045 }, price: 299, clickURL: 'https://item.jd.com/88.html' },
      { skuId: '99', price: 1 }, // 缺标题丢弃
    ] } } }) }
  }
  S.setAdapter('ads', { provider: 'remote', mode: 'jd', key: 'appkey-1', secret: 'secret-1', pid: 'site-9' })
  for (let i = 0; i < 100 && S.ui.remote.loading === 'ads'; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(captured.method, 'POST')
  assert.deepEqual(captured.body, { appKey: 'appkey-1', secretKey: 'secret-1', siteId: 'site-9' }, '密钥只在请求体过手给本机服务')
  const list = S.adList()
  assert.equal(list.length, 1)
  assert.equal(list[0].title, '机械键盘')
  assert.equal(list[0].landing, 'https://item.jd.com/88.html')
  assert.match(list[0].desc, /佣金 4.5%/)
  // 服务端归一错误：HTTP 4xx + { error: { message } }
  globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error: { message: '京粉接口调用失败：签名错误' } }) })
  await S.loadRemote('ads')
  assert.match(S.ui.remote.error.ads, /签名错误/)
  // 公网 origin 不提供本机签名服务
  globalThis.location.origin = 'https://example.com'
  captured = null
  await S.loadRemote('ads')
  assert.match(S.ui.remote.error.ads, /电脑版/)
  assert.equal(captured, null, '非本机不得发请求')
  globalThis.location.origin = keepOrigin
  S.setAdapter('ads', { provider: 'local', mode: '', key: '', secret: '', pid: '' })
  globalThis.fetch = keepFetch
})
