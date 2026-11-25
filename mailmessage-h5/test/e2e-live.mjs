// live 模式端到端：自起 mock IMAP/SMTP + 后端（serves dist）+ headless Chrome（CDP via node 内置 WebSocket）。
// 断言 spec §9 八条 GWT 中浏览器可验六条 + 附件按需下载 + demo 回归。退出码 0=全过，非 0=有失败（不改断言迁就实现）。
// 运行：cd mailmessage-h5 && npm run build && node test/e2e-live.mjs
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..') // mailmessage-h5
const SERVER = join(ROOT, 'server')
const { startMock } = await import(pathToFileURL(join(SERVER, 'test', 'mock-mail-server.mjs')).href)

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean)
const findChrome = () => CHROME_CANDIDATES.find(p => existsSync(p))

const freePort = () => new Promise((res, rej) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }).on('error', rej) })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const results = []
const record = (name, ok, detail) => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`) }

const chromePath = findChrome()
if (!chromePath) { console.error('找不到 Chrome/Edge，设 CHROME_PATH 后重试'); process.exit(2) }
if (!existsSync(join(ROOT, 'dist', 'index.html'))) { console.error('dist 未构建，先 npm run build'); process.exit(2) }

const ports = { backend: await freePort(), imap: await freePort(), smtp: await freePort(), cdp: await freePort() }
const dataDir = mkdtempSync(join(tmpdir(), 'e2e-live-'))
const profile = mkdtempSync(join(tmpdir(), 'e2e-chrome-'))
const ORIGIN = `http://127.0.0.1:${ports.backend}`
let mock, backend, chrome, ws, msgId = 0
const pending = new Map()
let deleteStub = null

async function cleanup() {
  try { ws?.close() } catch {}
  try { chrome?.kill() } catch {}
  try { backend?.kill() } catch {}
  try { await mock?.close() } catch {}
  await sleep(200)
  for (const d of [profile, dataDir]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
}

// ---------- CDP ----------
// 超时消息带上表达式：waitFor 每 300ms 轮询一次，只报 method 名等于没报——卡住的那条断言才是线索
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }))
  const what = String(params.expression || params.url || '').replace(/\s+/g, ' ').slice(0, 90)
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error(`CDP ${method} 超时${what ? ' — ' + what : ''}`)) } }, 30000)
})
const evalJs = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
  return r.result?.value
}
const waitFor = async (expr, ms, label) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (await evalJs(expr)) return true; await sleep(300) }
  if (process.env.E2E_VERBOSE) {
    const snap = await evalJs(`(async () => {
      let trash = null
      try {
        const accounts = await (await fetch('/api/accounts')).json()
        const id = accounts[0] && accounts[0].id
        const r = await fetch('/api/trash?account=' + id)
        trash = { status: r.status, body: await r.json() }
      } catch (e) { trash = { error: String(e) } }
      return { hash: location.hash, text: document.body.innerText.slice(0, 2500),
        rows: [...document.querySelectorAll('.acct-item .aemail')].map(x => x.textContent.trim()), trash }
    })()`)
    console.error('[waitFor] ' + label + '\n' + JSON.stringify(snap, null, 2))
  }
  throw new Error(`waitFor 超时(${ms}ms): ${label}`)
}
// 仅改 hash 属同文档导航不触发 bootFromHash；加 ?v= 查询位强制整页重载
let navN = 0
const appUrl = hash => `${ORIGIN}/?v=${++navN}${hash}`
const goto = async hash => { await send('Page.navigate', { url: appUrl(hash) }) }
// mock.sent 归测试进程所有（页内取不到）：发信类断言等的是「SMTP 真收到第 n 封」，不是等 DOM
const waitSent = async n => {
  const t0 = Date.now()
  while (mock.sent.length < n) {
    if (Date.now() - t0 > 12000) throw new Error(`waitSent 超时：期望 ${n} 封，实收 ${mock.sent.length} 封`)
    await sleep(300)
  }
}

try {
  // ---------- 起 mock + 后端 ----------
  // ④-B：带独立回收箱（SPECIAL-USE 报 \Trash），删除才走得到「COPY 进回收站 + UID EXPUNGE」这条真实路径
  mock = await startMock({ imapPort: ports.imap, smtpPort: ports.smtp, folders: ['INBOX', 'Sent', 'Trash'] })
  // ④-A 夹具：一封 2020 年的信。首拉按 30 天窗口过滤，IDLE 也永远不会推它（注入在连接建立之前），
  // 所以它从头到尾不在本机缓存里 —— 只有服务商侧 IMAP SEARCH 能命中它
  mock.inject(['From: Old Friend <old@x.com>', 'To: me@x.com', 'Subject: 窗口外的旧档案', 'Date: Wed, 01 Jan 2020 00:00:00 +0000',
    'Message-ID: <e2e-old@x>', 'Content-Type: text/plain', '', 'OUT-OF-WINDOW-BODY', ''].join('\r\n'))
  backend = spawn(process.execPath, [join(SERVER, 'index.mjs')], {
    cwd: SERVER, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MAILMSG_MOCK: '1', MAILMSG_DATA_DIR: dataDir, PORT: String(ports.backend),
      MAILMSG_MOCK_IMAP_PORT: String(ports.imap), MAILMSG_MOCK_SMTP_PORT: String(ports.smtp) },
  })
  backend.stdout.on('data', d => process.env.E2E_VERBOSE && process.stderr.write('[server] ' + d))
  backend.stderr.on('data', d => process.env.E2E_VERBOSE && process.stderr.write('[server!] ' + d))
  await waitForHttp(`${ORIGIN}/api/health`, 15000)

  // ---------- 起 headless Chrome ----------
  chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${ports.cdp}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' })
  const target = await waitForTarget(ports.cdp)
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result) }
    if (process.env.E2E_VERBOSE && m.method === 'Runtime.exceptionThrown') console.error('[page exception] ' + JSON.stringify(m.params.exceptionDetails))
    if (process.env.E2E_VERBOSE && m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.error('[page console] ' + m.params.type + ' ' + JSON.stringify(m.params.args.map(a => a.value || a.description)))
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params
      if (deleteStub && new URL(request.url).pathname === '/api/messages/delete') {
        const payload = deleteStub
        deleteStub = null
        send('Fetch.fulfillRequest', { requestId, responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: Buffer.from(JSON.stringify(payload)).toString('base64') }).catch(e => console.error(e))
      } else {
        send('Fetch.continueRequest', { requestId }).catch(e => console.error(e))
      }
    }
  }
  ws.onclose = () => { for (const p of pending.values()) p.rej(new Error('ws closed')); pending.clear() }
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable') // DOM：G7 用 setFileInputFiles 真实选文件
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })

  // 进 live 模式（首载 demo，置 localStorage 后 reload）
  await goto('#/?entered=1&tab=chats')
  await sleep(1500)
  await evalJs(`localStorage.setItem('mailmessage-mode','live'); localStorage.removeItem('mailmessage-h5-live-v1'); 'ok'`)

  // ---------- G1/G2：绑定 mock → hydrate → 线程数 + 群判定 ----------
  const bind = await evalJs(`(async () => {
    const r = await fetch('/api/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })
    return { status: r.status, body: await r.json() }
  })()`)
  record('G1 绑定 mock 账户 201', bind.status === 201 && !!bind.body.id, JSON.stringify(bind.body))
  await goto('#/?entered=1&tab=chats') // reload → bootLive → liveRefresh
  await waitFor(`document.querySelectorAll('.thread').length >= 2`, 12000, 'live 线程渲染')
  const threads = await evalJs(`(async () => {
    const a = await (await fetch('/api/accounts')).json()
    const t = await (await fetch('/api/threads?account=' + a[0].id)).json()
    return { count: t.threads.length, group: t.threads.find(x => x.type === 'group'), single: t.threads.find(x => x.type === 'single') }
  })()`)
  record('G1 会话列表 hydrate（2 线程）', threads.count === 2, `count=${threads.count}`)
  record('G2 群发→群聊判定（周末徒步 2 成员）',
    threads.group?.name === '周末徒步' && threads.group?.members?.length === 2 && !!threads.single,
    `group=${threads.group?.name}/${threads.group?.members?.length} single=${threads.single?.peer}`)

  // ---------- G2b：附件按需下载（浏览器侧完整链路：列表下发 part → 点开取字节） ----------
  const att = await evalJs(`(async () => {
    const a = await (await fetch('/api/accounts')).json()
    const t = await (await fetch('/api/threads?account=' + a[0].id)).json()
    const m = t.threads.flatMap(x => x.messages).find(x => (x.attachments || []).length)
    if (!m) return { missing: '线程里没有附件条目' }
    const r = await fetch('/api/attachments?account=' + a[0].id + '&folder=' + m.folder + '&uid=' + m.uid + '&part=' + m.attachments[0].part)
    return {
      name: m.attachments[0].name, size: m.attachments[0].size, part: m.attachments[0].part,
      status: r.status, bytes: (await r.arrayBuffer()).byteLength,
      type: r.headers.get('content-type'), nosniff: r.headers.get('x-content-type-options'),
      disp: r.headers.get('content-disposition'),
    }
  })()`)
  record('G2b 附件按 part 下载（200 + 300 字节 + 不内联渲染）',
    att.status === 200 && att.bytes === 300 && att.part === '2' && att.type === 'application/pdf' && att.nosniff === 'nosniff' && /^attachment;/.test(att.disp || ''),
    JSON.stringify(att))
  await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dataDir }) // headless 下载不弹询问
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.innerText.includes('周末徒步'))`, 12000, '群聊会话在列表')
  await evalJs(`(() => { const el = [...document.querySelectorAll('.thread')].find(x => x.innerText.includes('周末徒步')); el.click(); return 'opened' })()`)
  await waitFor(`!!document.querySelector('.mbubble')`, 12000, '邮件气泡渲染')
  await evalJs(`document.querySelector('.mbubble').click()`)
  await waitFor(`!!document.querySelector('.mail-detail .mattach.link')`, 8000, '附件条目可点')
  await evalJs(`document.querySelector('.mail-detail .mattach.link').click()`)
  await waitFor(`document.body.innerText.includes('已保存到下载目录')`, 10000, '附件下载提示')
  const attUi = await evalJs(`(() => ({ text: document.querySelector('.mail-detail .mattach.link')?.innerText, toast: document.body.innerText.includes('已保存到下载目录') }))()`)
  record('G2b 点开附件→取回并保存（视图可点条目 + 提示）', attUi.toast === true && /route\.pdf/.test(attUi.text || ''), `${JSON.stringify(attUi)}`)

  // ---------- G3：compose 真实输入发信 → 气泡 + 后端 SMTP 收到 ----------
  await goto('#/?entered=1&tab=chats&view=compose')
  await waitFor(`!!document.querySelector('.rcpt-input')`, 12000, 'compose 表单就绪')
  await evalJs(`(() => {
    const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const rc = document.querySelector('.rcpt-input'); setV(rc, 'newpeer@x.com')
    rc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const subj = document.querySelector('.compose-row:nth-of-type(4) input') || [...document.querySelectorAll('input')].find(i => i.placeholder?.includes('主题'))
    setV(subj, 'E2E 出站')
    const body = document.querySelector('textarea'); setV(body, 'e2e compose body')
    return { chips: document.querySelectorAll('.chip').length }
  })()`)
  await waitFor(`[...document.querySelectorAll('input')].some(i => i.value === 'E2E 出站') && document.querySelector('textarea').value.length > 0`, 6000, 'compose 输入回显')
  // 回归：收件人刚填好就来信 → 后台增量刷新（hydrate 按地址归一联系人 id）不得把 draft.to 里的 id 改成悬空引用，
  // 否则收件人退化成随机串发给 SMTP（表现为 SMTP_FAILED / 发往错误地址）
  mock.inject('From: late@x.com\r\nTo: me@x.com\r\nSubject: 刷新插队\r\nMessage-ID: <e2e-race@x>\r\n\r\nx\r\n')
  await sleep(1500) // 等 SSE mail-new → pull → hydrate 落地
  const chip = await evalJs(`(() => [...document.querySelectorAll('.chip')].map(x => x.innerText.trim()).join('|'))()`)
  await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '发送'); b.click(); return 'sent' })()`)
  await waitFor(`document.body.innerText.includes('e2e compose body')`, 10000, '发信后气泡')
  // 回归（合并前审阅发现的缺陷）：已发送仅在连接时全量拉，新发出的会话在服务端本无回显——
  // 一次 mail-new 增量刷新就会把整条会话抹掉，页面重载后彻底看不见
  await waitFor(`(async () => { const a = await (await fetch('/api/accounts')).json(); const t = await (await fetch('/api/threads?account=' + a[0].id)).json(); return t.threads.some(x => x.messages.some(m => m.subject === 'E2E 出站')) })()`, 12000, '发信后服务端已补拉已发送')
  await sleep(1200) // 等 syncSent 的 changed 事件驱动前端增量刷新
  const surviveRefresh = await evalJs(`document.body.innerText.includes('e2e compose body')`)
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.innerText.includes('E2E 出站'))`, 15000, '重载后新会话仍在列表')
  const surviveReload = await evalJs(`[...document.querySelectorAll('.thread')].some(x => x.innerText.includes('E2E 出站'))`)
  const sentOk = await evalJs(`(async () => { const s = await (await fetch('/api/accounts')).json(); return s.length > 0 })()`) // 保活 fetch 触发时序
  const smtpRecv = mock.sent.length
  const rcptOk = /newpeer/.test(chip) && /To:\s*newpeer@x\.com/i.test(mock.sent[0] || '')
  record('G3 compose 发信→气泡 + SMTP 落信 + 新会话活过增量与重载', smtpRecv === 1 && sentOk && surviveRefresh && surviveReload && rcptOk, `mock.sent=${smtpRecv} 增量后=${surviveRefresh} 重载后=${surviveReload} 收件人=chip[${chip}] 落信 To=${/To:\s*(\S+)/i.exec(mock.sent[0] || '')?.[1]}`)

  // ---------- G9：服务端搜索命中「同步窗口之外的信」→ 点开按 UID 取回整封 ----------
  // 负向对照：若搜索引擎回落了本机缓存（或压根没搜服务商），这一封根本不会出现在命中里 —— 用例即红
  const threadApi = subj => `(async () => { const a = await (await fetch('/api/accounts')).json(); const t = await (await fetch('/api/threads?account=' + a[0].id)).json();
    return t.threads.some(x => x.messages.some(m => m.subject === ${JSON.stringify(subj)})) })()`
  const oldBefore = await evalJs(threadApi('窗口外的旧档案'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('input')].some(i => (i.placeholder || '').includes('搜索'))`, 12000, '搜索框就绪')
  await evalJs(`(() => { const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    setV([...document.querySelectorAll('input')].find(i => (i.placeholder || '').includes('搜索')), '窗口外'); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.hit-row')`, 15000, '服务端搜索命中上屏')
  const hitUi = await evalJs(`(() => ({ hit: document.querySelector('.hit-row').innerText.replace(/\\s+/g, ' ').trim(), note: document.querySelector('.hit-note')?.innerText || '' }))()`)
  await evalJs(`document.querySelector('.hit-row').click()`)
  await waitFor(`document.body.innerText.includes('OUT-OF-WINDOW-BODY')`, 20000, '取回整封并上屏')
  const oldAfter = await evalJs(threadApi('窗口外的旧档案'))
  // 取回过的信已在缓存里：再搜同一个词，它归入「会话匹配」段，命中段不得把同一封信再列一遍（去重回归点）
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('input')].some(i => (i.placeholder || '').includes('搜索'))`, 12000, '搜索框就绪(二次)')
  await evalJs(`(() => { const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    setV([...document.querySelectorAll('input')].find(i => (i.placeholder || '').includes('搜索')), '窗口外'); return 'ok' })()`)
  await waitFor(`document.body.innerText.includes('命中')`, 15000, '二次搜索已返回（等结果，不等空态）')
  const again = await evalJs(`(() => ({ rows: [...document.querySelectorAll('.thread:not(.hit-row)')].filter(x => x.innerText.includes('窗口外的旧档案')).length,
    hits: document.querySelectorAll('.hit-row').length }))()`)
  record('G9 服务端搜索命中窗口外的信→点开取回整封（缓存先无后有，二次搜索去重到会话段）',
    oldBefore === false && oldAfter === true && /窗口外的旧档案/.test(hitUi.hit) && /全部邮件/.test(hitUi.note) && /单独取回/.test(hitUi.hit + hitUi.note)
    && again.rows === 1 && again.hits === 0,
    `搜索前在册=${oldBefore} 取回后在册=${oldAfter} 首搜=${JSON.stringify(hitUi)} 二次=${JSON.stringify(again)}`)

  // ---------- G4：断网 → 离线横幅 + 发送禁用 ----------
  const prevMaxUid = mock.maxUid('INBOX') // 重启前记下编号上界：同 UIDVALIDITY 下 UID 不得复用（否则 G5 注入的新邮件落在水位之下）
  await mock.close()
  await goto('#/?entered=1&tab=chats') // 回会话列表看横幅（reload 后 bootLive 拉状态=offline）
  await waitFor(`document.body.innerText.includes('与本地邮件服务断开')`, 12000, '离线横幅')
  const offlineDom = await evalJs(`(() => {
    const banner = !!document.querySelector('[role=status]')
    return { banner, text: document.body.innerText.slice(0, 400) }
  })()`)
  // 进 compose 断言发送禁用
  await goto('#/?entered=1&tab=chats&view=compose')
  await waitFor(`!!document.querySelector('.rcpt-input')`, 12000, 'compose 表单就绪(offline)')
  await evalJs(`(() => {
    const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const rc = document.querySelector('.rcpt-input'); setV(rc, 'x@y.com'); rc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const body = document.querySelector('textarea'); setV(body, 'offline try')
    return 'ok'
  })()`)
  // rcpt-input 出现早于 liveRefresh 末尾的 liveSyncUi；等 ui.sync 落定为 offline 再断言禁用
  await waitFor(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '发送'); return b && b.disabled })()`, 8000, '发送禁用(offline)')
  const sendDisabled = await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '发送'); return b.disabled })()`)
  record('G4 断网→离线横幅 + 发送禁用', offlineDom.banner && sendDisabled === true, `banner=${offlineDom.banner} disabled=${sendDisabled}`)

  // ---------- G5：服务恢复 → 退避重连 → 续拉新邮件 ----------
  mock = await startMock({ imapPort: ports.imap, smtpPort: ports.smtp, uidBase: prevMaxUid, folders: ['INBOX', 'Sent', 'Trash'] }) // 同端口重启（fixtures 复位，UID 续接不复用；回收箱必须一起续上，否则重连后引擎按「无回收站」降级成软删除）
  // 页内探测给 fetch 2s 上限：机器忙时挂住的请求会把这条 20s 预算变成一次 30s 的 CDP 超时，
  // 报错只剩「超时」二字；让每次都尽快返回，预算才真的管得住，断言（status==='ready'）分毫未放
  await waitFor(`(async () => { try { const a = await (await fetch('/api/accounts', { signal: AbortSignal.timeout(2000) })).json(); return a[0] && a[0].status === 'ready' } catch { return false } })()`, 20000, '重连恢复 ready')
  await goto('#/?entered=1&tab=chats')
  await sleep(800)
  mock.inject('From: Pusher <pusher@x.com>\r\nTo: me@x.com\r\nSubject: E2E 推送\r\nMessage-ID: <e2epush@x>\r\nDate: Fri, 20 Nov 2026 09:00:00 +0000\r\n\r\npushed via idle\r\n')
  await waitFor(`document.body.innerText.includes('E2E 推送')`, 15000, '续拉新邮件')
  record('G5 恢复→退避重连→IDLE 续拉新邮件', true, 'E2E 推送 已上屏')

  // ---------- G5b：到件通知（重载建基线静默 → 新信横幅 → 正在看的会话不打扰 → 系统通知按权限如实落位） ----------
  await goto('#/?entered=1&tab=chats') // 整页重载：首轮拉取只建基线，E2E 推送 属历史信，不该响
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 推送'))`, 15000, '基线会话就绪')
  await sleep(600) // 若首轮误报，toast 此刻应已挂在屏（存活 2.4s）
  const baselineSilent = await evalJs(`![...document.querySelectorAll('.mm-toast')].some(t => t.textContent.includes('📬'))`)
  // 横幅只活 2.4s，轮询容易擦边错过：装个观察器把每条 📬 横幅原文钉在 window.__n 上
  await evalJs(`(() => { window.__n = []; new MutationObserver(() => {
    for (const t of document.querySelectorAll('.mm-toast')) { const s = t.textContent; if (s.includes('📬') && !window.__n.includes(s)) window.__n.push(s) }
  }).observe(document.body, { childList: true, subtree: true }); return 'ok' })()`)
  mock.inject('From: Notifier <notifier@x.com>\r\nTo: me@x.com\r\nSubject: E2E 通知\r\nMessage-ID: <e2enotify@x>\r\nDate: Fri, 20 Nov 2026 09:30:00 +0000\r\n\r\nnotice body\r\n')
  await waitFor(`(window.__n || []).some(s => s.includes('E2E 通知'))`, 15000, '到件横幅')
  const notifToast = await evalJs(`window.__n.find(s => s.includes('E2E 通知'))`)
  const unreadBadge = await evalJs(`(() => { const row = [...document.querySelectorAll('.thread')].find(x => x.textContent.includes('E2E 通知')); const b = row && row.querySelector('.adm-badge'); return b ? b.textContent.trim() : null })()`)
  // 点进该会话后同会话再来信（同主题 → 服务端归入同一条会话）：正文必须上屏，但不得为正在读的会话弹横幅
  await evalJs(`(() => { const row = [...document.querySelectorAll('.thread')].find(x => x.textContent.includes('E2E 通知')); row.click(); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.msg')`, 12000, '进入会话')
  const toastsBefore = await evalJs(`(window.__n || []).length`)
  await sleep(2500) // 让上一封的拉取周期走完：两封挤进同一批时，第二条横幅根本没有机会单独出现，断言就成了空转
  mock.inject('From: Notifier <notifier@x.com>\r\nTo: me@x.com\r\nSubject: Re: E2E 通知\r\nMessage-ID: <e2einchat@x>\r\nDate: Fri, 20 Nov 2026 09:31:00 +0000\r\n\r\nINCHAT-2\r\n')
  await waitFor(`document.body.innerText.includes('INCHAT-2')`, 15000, '打开中的会话续收新信')
  await sleep(800)
  // 同会话（服务端按去掉 Re: 的主题归根）的新的一封信：正在读它就不该再弹横幅。主题带 Re: → 横幅文案与上一条可区分，
  // 观察器的按文本去重不会把它吞掉，负向对照（去掉 shouldAlert 过滤）才钉得住
  const openChatSilent = (await evalJs(`(window.__n || []).length`)) === toastsBefore
    && await evalJs(`!(window.__n || []).some(s => s.includes('Re: E2E 通知'))`)
  // 设置页 live 专属开关：未授权不得让开关呈现「已开」，且必须如实说明当前权限态
  await goto('#/?entered=1&tab=me&view=settings')
  await waitFor(`[...document.querySelectorAll('.form-row')].some(r => r.textContent.includes('系统通知'))`, 12000, '系统通知开关')
  const perm = await evalJs(`typeof Notification !== 'undefined' ? Notification.permission : 'none'`)
  const notifRow = await evalJs(`(() => { const r = [...document.querySelectorAll('.form-row')].find(x => x.textContent.includes('系统通知'));
    return { row: r.textContent.trim(), note: [...document.querySelectorAll('.gate-desc.pad')].map(x => x.textContent.trim()).join('|') } })()`)
  await evalJs(`(() => { const r = [...document.querySelectorAll('.form-row')].find(x => x.textContent.includes('系统通知')); r.click(); return 'ok' })()`)
  await sleep(700)
  const afterToggle = await evalJs(`(() => { const r = [...document.querySelectorAll('.form-row')].find(x => x.textContent.includes('系统通知'));
    const sw = r && r.querySelector('.adm-switch'); return { checked: sw ? sw.getAttribute('aria-checked') : null,
      toasts: [...document.querySelectorAll('.mm-toast')].map(t => t.textContent.trim()) } })()`)
  const permHonest = afterToggle.checked === 'true' ? perm === 'granted' : perm !== 'granted'
  record('G5b 到件通知：基线静默 + 新信横幅/未读 + 在看会话静默',
    baselineSilent && /E2E 通知/.test(notifToast || '') && unreadBadge === '1' && openChatSilent,
    `基线静默=${baselineSilent} 横幅=${JSON.stringify(notifToast)} 未读=${unreadBadge} 在看静默=${openChatSilent}`)
  record('G5b 系统通知开关按权限落位（headless 权限=' + perm + '）',
    permHonest && /不支持|拒绝|授权|通知/.test(notifRow.note),
    `note=${JSON.stringify(notifRow.note)} checked=${afterToggle.checked} toast=${JSON.stringify(afterToggle.toasts)}`)

  // ---------- G7：compose 选真实文件发附件（浏览器选文件 → 字节只在内存 → SMTP 实收 multipart） ----------
  // 回归目标有两层：附件真进了 MIME（不是字段对上就算），以及 base64 绝不进 localStorage
  // （草稿随 state 落盘，一次 10MB 附件能把整份草稿写崩）
  const FILE = Buffer.from(Array.from({ length: 700 }, (_, i) => (i * 41) % 256))
  const FILE_B64 = FILE.toString('base64')
  const filePath = join(dataDir, 'e2e-attach.bin')
  writeFileSync(filePath, FILE)
  await goto('#/?entered=1&tab=chats&view=compose')
  await waitFor(`!!document.querySelector('.rcpt-input')`, 12000, 'compose 表单就绪(附件)')
  await evalJs(`(() => {
    const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const rc = document.querySelector('.rcpt-input'); setV(rc, 'attpeer@x.com')
    rc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const subj = [...document.querySelectorAll('input')].find(i => i.placeholder?.includes('主题')); setV(subj, 'E2E 附件')
    setV(document.querySelector('textarea'), 'ATT-BODY')
    return 'ok'
  })()`)
  const fileInput = (await send('DOM.querySelector', { nodeId: (await send('DOM.getDocument')).root.nodeId, selector: 'input[type=file]' })).nodeId
  if (!fileInput) throw new Error('live compose 未渲染文件选择 input')
  await send('DOM.setFileInputFiles', { nodeId: fileInput, files: [filePath] })
  await waitFor(`!!document.querySelector('.attach-chip')`, 8000, '附件气泡出现')
  const chipText = await evalJs(`document.querySelector('.attach-chip').innerText.replace(/\\s+/g, ' ').trim()`)
  // 存草稿（返回上一级 → pop 落盘），再核对落盘内容里没有 base64
  await evalJs(`document.querySelector('.adm-nav-bar-back-arrow').click()`)
  await sleep(900)
  const persisted = await evalJs(`(() => { const s = localStorage.getItem('mailmessage-h5-live-v1') || ''; return { hasB64: s.includes(${JSON.stringify(FILE_B64)}), hasName: s.includes('e2e-attach.bin') } })()`)
  await evalJs(`(() => { const r = [...document.querySelectorAll('.thread')].find(x => x.innerText.includes('E2E 附件')); if (r) r.click(); return !!r })()`)
  await waitFor(`!!document.querySelector('.draft-bar')`, 8000, '草稿条出现')
  await evalJs(`[...document.querySelectorAll('.draft-bar button')].find(b => b.textContent.includes('继续编辑')).click()`)
  await waitFor(`!!document.querySelector('.attach-chip')`, 8000, '草稿恢复后附件气泡仍在')
  const sentBefore7 = mock.sent.length
  await evalJs(`[...document.querySelectorAll('button')].find(x => x.textContent.trim() === '发送').click()`)
  await waitSent(sentBefore7 + 1)
  const raw7 = String(mock.sent[mock.sent.length - 1])
  const bnd7 = (/boundary="?([^"\r\n;]+)"?/i.exec(raw7) || [])[1]
  const part7 = bnd7 ? raw7.split('--' + bnd7).find(p => /Content-Disposition: attachment/i.test(p)) : ''
  const attBytes7 = part7 ? Buffer.from(part7.slice(part7.indexOf('\r\n\r\n') + 4).replace(/[\s-]/g, ''), 'base64') : null
  const bubble7 = await evalJs(`document.body.innerText.includes('ATT-BODY') && !!document.querySelector('.msg.me .mattach')`)
  record('G7 选文件发附件→SMTP 实收 multipart（字节一致、不落 localStorage、气泡回显）',
    /e2e-attach\.bin/.test(chipText) && /700 B/.test(chipText) && !persisted.hasB64 && persisted.hasName
    && /^To:\s*attpeer@x\.com/im.test(raw7) && !!attBytes7 && attBytes7.equals(FILE) && bubble7,
    `chip=${JSON.stringify(chipText)} 落盘含base64=${persisted.hasB64} 落盘含文件名=${persisted.hasName} 附件字节=${attBytes7?.length} 气泡=${bubble7}`)

  // ---------- G7b：刷新丢字节 → 草稿恢复当场挑掉气泡并说明（不得静默少发附件） ----------
  await goto('#/?entered=1&tab=chats&view=compose')
  await waitFor(`!!document.querySelector('.rcpt-input')`, 12000, 'compose 表单就绪(丢字节)')
  await evalJs(`(() => {
    const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
    const rc = document.querySelector('.rcpt-input'); setV(rc, 'lostpeer@x.com')
    rc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    const subj = [...document.querySelectorAll('input')].find(i => i.placeholder?.includes('主题')); setV(subj, 'E2E 丢附件')
    setV(document.querySelector('textarea'), 'LOST-ATT')
    return 'ok'
  })()`)
  await send('DOM.setFileInputFiles', { nodeId: (await send('DOM.querySelector', { nodeId: (await send('DOM.getDocument')).root.nodeId, selector: 'input[type=file]' })).nodeId, files: [filePath] })
  await waitFor(`!!document.querySelector('.attach-chip')`, 8000, '附件气泡出现(丢字节)')
  await evalJs(`document.querySelector('.adm-nav-bar-back-arrow').click()`) // 存草稿
  await sleep(700)
  await goto('#/?entered=1&tab=chats') // 整页重载：内存字节随之消失
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.innerText.includes('E2E 丢附件'))`, 12000, '草稿会话在列表')
  await evalJs(`(() => { [...document.querySelectorAll('.thread')].find(x => x.innerText.includes('E2E 丢附件')).click(); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.draft-bar')`, 8000, '草稿条出现(丢字节)')
  await evalJs(`[...document.querySelectorAll('.draft-bar button')].find(b => b.textContent.includes('继续编辑')).click()`)
  await sleep(900)
  const lost = await evalJs(`(() => ({ chips: document.querySelectorAll('.attach-chip').length,
    warned: [...document.querySelectorAll('.mm-toast')].some(t => t.textContent.includes('附件不随草稿保留')) }))()`)
  record('G7b 刷新后附件字节失效→恢复草稿即挑掉气泡并提示', lost.chips === 0 && lost.warned, `chips=${lost.chips} 提示=${lost.warned}`)

  // ---------- G8：回复全部（收件人取自被回的信头，抄送进 Cc 而非 To） ----------
  mock.inject(['From: Group A <ga@x.com>', 'To: me@x.com, gb@x.com', 'Cc: gc@x.com', 'Subject: E2E 全员',
    'Message-ID: <e2e-all-1@x>', 'Date: Fri, 20 Nov 2026 10:00:00 +0000', 'Content-Type: text/plain', '', 'group body', ''].join('\r\n'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.innerText.includes('E2E 全员'))`, 15000, '群发信上屏')
  await evalJs(`(() => { [...document.querySelectorAll('.thread')].find(x => x.innerText.includes('E2E 全员')).click(); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.inputrow textarea')`, 8000, '回复输入区就绪')
  await waitFor(`!!document.querySelector('.ra-toggle')`, 8000, '回复全部开关出现')
  const toggle = await evalJs(`(() => { const b = document.querySelector('.ra-toggle'); return { text: b.textContent.trim(), title: b.title, on: b.classList.contains('on') } })()`)
  // 先「回复全部」：此刻最后一条还是对方发来的群发信，收件人必须按信头展开
  await evalJs(`(() => { document.querySelector('.ra-toggle').click(); return 'ok' })()`)
  const toggleOn = await evalJs(`(() => { const b = document.querySelector('.ra-toggle'); return { on: b.classList.contains('on'), pressed: b.getAttribute('aria-pressed'), title: b.title } })()`)
  await evalJs(`(() => { const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }; setV(document.querySelector('.inputrow textarea'), 'ALLREPLY-1'); return 'ok' })()`)
  const sentBefore8 = mock.sent.length
  await evalJs(`document.querySelector('.sendbtn').click()`)
  await waitSent(sentBefore8 + 1)
  const raw8 = String(mock.sent[mock.sent.length - 1])
  const allTo = (/^To:\s*(.+)$/im.exec(raw8) || [])[1]
  const allCc = (/^Cc:\s*(.+)$/im.exec(raw8) || [])[1]
  // 再「回复」：最后一条已是我方发出的信 → 只发第一个收件人，且不带动不动抄送全体
  // 第二封必须等第一封在页面上收尾（气泡上屏 = sending 已复位）：SMTP 一落信就点按钮会撞进 ui.sending 的静默 return
  await waitFor(`document.body.innerText.includes('ALLREPLY-1')`, 10000, '回复全部气泡上屏')
  await evalJs(`(() => { const setV = (el, v) => { const s = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }; setV(document.querySelector('.inputrow textarea'), 'ONLYME-2'); return 'ok' })()`)
  await evalJs(`document.querySelector('.sendbtn').click()`)
  await waitSent(sentBefore8 + 2)
  const raw8b = String(mock.sent[mock.sent.length - 1])
  const oneTo = (/^To:\s*(.+)$/im.exec(raw8b) || [])[1]
  record('G8 回复全部：To 展开原收件人、Cc 保持抄送；回复只发主收件人',
    /ga@x\.com/.test(allTo) && /gb@x\.com/.test(allTo) && !/me@x\.com/.test(allTo) && /gc@x\.com/.test(allCc || '')
    && /^\s*ga@x\.com\s*$/i.test(oneTo) && !/^Cc:/im.test(raw8b) && toggleOn.on === true && toggleOn.pressed === 'true',
    `开关=${JSON.stringify(toggle)} 全部To=${JSON.stringify(allTo)} 全部Cc=${JSON.stringify(allCc)} 单回To=${JSON.stringify(oneTo)}`)

  // ---------- G10：会话分页「加载更多」——一页 20 条，翻页补齐且不弹到件横幅 ----------
  // 负向对照：翻页若走了 liveFetchThreads 的 alertIncoming，翻出来的老邮件会被当成「刚刚到件」刷一屏 📬；
  // 若整表替换（不按 id 去重合并），已加载的第一页会被第二页抹掉 → 行数不增反降
  const bulkMail = n => ['From: Bulk <bulk@x.com>', 'To: me@x.com', `Subject: E2E 翻页 ${n}`, `Message-ID: <e2e-page-${n}@x>`,
    'Date: Sat, 21 Nov 2026 12:00:00 +0000', 'Content-Type: text/plain', '', `page body ${n}`, ''].join('\r\n')
  for (let i = 1; i <= 24; i++) mock.inject(bulkMail(i))
  await waitFor(`(async () => { try { const a = await (await fetch('/api/accounts', { signal: AbortSignal.timeout(2000) })).json();
    const t = await (await fetch('/api/threads?account=' + a[0].id, { signal: AbortSignal.timeout(2000) })).json(); return t.threads.length >= 24 } catch { return false } })()`, 40000, '服务端会话积到一页以上')
  await goto('#/?entered=1&tab=chats') // 整页重载：基线重置（这 24 封是老信，不该响）+ 首轮只取第一页
  await waitFor(`!![...document.querySelectorAll('.load-more')].find(x => x.textContent.includes('加载更多会话'))`, 20000, '「加载更多会话」出现')
  await sleep(1500) // 让注入期间的 SSE 增量刷新收尾：残留的 mail-new 会把这条用例变成掷骰子
  const before10 = await evalJs(`(() => ({ n: document.querySelectorAll('.thread').length, rows: [...document.querySelectorAll('.thread')].map(x => x.innerText.replace(/\\s+/g, ' ').trim()) }))()`)
  await evalJs(`(() => { window.__n = []; new MutationObserver(() => {
    for (const t of document.querySelectorAll('.mm-toast')) { const s = t.textContent; if (s.includes('📬') && !window.__n.includes(s)) window.__n.push(s) }
  }).observe(document.body, { childList: true, subtree: true }); return 'ok' })()`)
  await evalJs(`(() => { [...document.querySelectorAll('.load-more')].find(x => x.textContent.includes('加载更多会话')).click(); return 'ok' })()`)
  await waitFor(`!document.querySelector('.load-more')`, 20000, '翻页按钮随 hasMore 消失')
  const after10 = await evalJs(`(async () => { const rows = [...document.querySelectorAll('.thread')].map(x => x.innerText.replace(/\\s+/g, ' ').trim());
    const a = await (await fetch('/api/accounts')).json(); const t = await (await fetch('/api/threads?account=' + a[0].id)).json();
    return { n: rows.length, uniq: new Set(rows).size, total: t.threads.length, toasts: (window.__n || []).length } })()`)
  const expectAdd = Math.max(0, after10.total - 20) // 服务端超过第一页的部分，翻页后应全部补上（本地独有会话两边都算）
  record('G10 会话分页「加载更多」：补齐、不重复、不当成新信来弹横幅',
    before10.n >= 20 && after10.n - before10.n === expectAdd && after10.uniq === after10.n && after10.toasts === 0,
    `第一页=${before10.n} 翻页后=${after10.n} 服务端总数=${after10.total} 应补=${expectAdd} 去重后=${after10.uniq} 📬=${after10.toasts}`)

  // ---------- ④-B 删除三态：会话删除落到服务商、回收站页恢复、彻底删除真清除 ----------
  // 页内动作全靠文案定位（⋯ 面板 / 确认框 / 提示条撤销都是文案，不是测试专属的 data-*）
  const tapSheet = async text => {
    await waitFor(`!![...document.querySelectorAll('.adm-action-sheet-button-item')].find(a => a.textContent.trim() === ${JSON.stringify(text)})`, 8000, '操作项 ' + text)
    await evalJs(`(() => { [...document.querySelectorAll('.adm-action-sheet-button-item')].find(a => a.textContent.trim() === ${JSON.stringify(text)}).click(); return 'ok' })()`)
  }
  const tapDialog = async text => {
    await waitFor(`!![...document.querySelectorAll('.adm-dialog-button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`, 8000, '确认按钮 ' + text)
    return evalJs(`(() => { const c = document.querySelector('.adm-dialog-content'); const t = c ? c.textContent.trim() : ''
      ;[...document.querySelectorAll('.adm-dialog-button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}).click(); return t })()`)
  }
  const delThreadUI = async rowText => {
    const found = await evalJs(`(() => { const r = [...document.querySelectorAll('.thread')].find(x => x.textContent.includes(${JSON.stringify(rowText)})); if (!r) return false; r.querySelector('.more-btn').click(); return true })()`)
    if (!found) throw new Error('会话行未找到: ' + rowText)
    await tapSheet('删除会话')
    const confirmText = await tapDialog('删除')
    await waitFor(`[...document.querySelectorAll('.mm-toast')].some(t => /回收站|已删除|标记删除|删除失败|部分完成/.test(t.textContent))`, 15000, '删除结果提示')
    return { confirmText, toasts: await evalJs(`[...document.querySelectorAll('.mm-toast')].map(t => t.textContent.trim())`) }
  }
  // 服务商侧有没有这封信只看 /api/threads（引擎缓存就是它的真相），轮询到期望值为止
  const waitSrvHas = async (subject, want) => {
    try {
      await waitFor(`(async () => { try {
        const a = await (await fetch('/api/accounts', { signal: AbortSignal.timeout(3000) })).json()
        const t = await (await fetch('/api/threads?account=' + a[0].id, { signal: AbortSignal.timeout(3000) })).json()
        return t.threads.some(x => (x.messages || []).some(m => (m.subject || '').includes(${JSON.stringify(subject)}))) === ${want}
      } catch { return false } })()`, 20000, `服务商侧「${subject}」存在=${want}`)
      return true
    } catch { return false }
  }
  const mail = (from, subject, mid, body) => ['From: ' + from, 'To: me@x.com', 'Subject: ' + subject, 'Message-ID: ' + mid,
    'Date: Sat, 21 Nov 2026 18:00:00 +0000', 'Content-Type: text/plain', '', body, ''].join('\r\n')

  // G11：负向对照 —— 摘掉 deleteMessages 的 COPY（改成只打 \Deleted）→「回收站 1 封」失败；
  //      摘掉撤销回调里的 /messages/restore →「服务商侧邮件复得=false」这条超时（撤销只把行放回列表，信还在回收站）
  const inbox0 = mock.boxOf('INBOX').length
  mock.inject(mail('Del Peer <del@x.com>', 'E2E 待删除', '<e2e-del-1@x>', 'DEL-BODY-1'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 待删除'))`, 20000, '待删除会话上屏')
  const del1 = await delThreadUI('E2E 待删除')
  const afterDel = { inbox: mock.boxOf('INBOX').length, trash: mock.boxOf('Trash').length }
  const rowGone = await evalJs(`!document.body.innerText.includes('E2E 待删除')`)
  await waitSrvHas('E2E 待删除', false)
  const undoOk = await waitFor(`(() => { const t = [...document.querySelectorAll('.mm-toast')].find(x => x.textContent.includes('回收站'))
    const b = t && t.querySelector('.undo'); if (!b) return false; b.click(); return true })()`, 9000, '删除提示里的「撤销」')
  const rowBack = await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 待删除'))`, 20000, '撤销后会话回到列表')
  const srvBack = await waitSrvHas('E2E 待删除', true)
  const afterUndo = { inbox: mock.boxOf('INBOX').length, trash: mock.boxOf('Trash').length }
  record('G11 删除会话→服务商回收站（COPY + UID EXPUNGE），撤销原路搬回',
    /回收站/.test(del1.confirmText) && del1.toasts.some(t => /回收站/.test(t)) && rowGone && undoOk && rowBack && srvBack
    && afterDel.trash === 1 && afterDel.inbox === inbox0 && afterUndo.trash === 0 && afterUndo.inbox === inbox0 + 1,
    `确认=${JSON.stringify(del1.confirmText.slice(0, 24))} toast=${JSON.stringify(del1.toasts)} 删后 收件箱${afterDel.inbox}/回收站${afterDel.trash} 撤销后 收件箱${afterUndo.inbox}/回收站${afterUndo.trash} 行消失=${rowGone} 撤销=${undoOk}/${rowBack}/${srvBack}（基线收件箱=${inbox0}）`)

  mock.inject(mail('Partial Peer <partial@x.com>', 'E2E 部分失败', '<e2e-del-partial@x>', 'PARTIAL-BODY'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 部分失败'))`, 20000, '部分失败会话上屏')
  await evalJs(`(() => {
    const before = performance.getEntriesByType('resource').filter(x => x.name.includes('/api/messages/restore')).length
    window.__restoreBefore = before
    return before
  })()`)
  deleteStub = { partial: true, deleted: 0, moved: [], failed: [{ folder: 'INBOX', uid: 1 }], error: '部分完成：服务商未接受搬移' }
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/messages/delete', requestStage: 'Request' }] })
  const partialDel = await delThreadUI('E2E 部分失败')
  const partialToast = await evalJs(`(() => { const t = [...document.querySelectorAll('.mm-toast')].find(x => x.textContent.includes('部分完成')); return t ? { text: t.textContent.trim(), undo: !!t.querySelector('.undo') } : null })()`)
  if (partialToast?.undo) await evalJs(`[...document.querySelectorAll('.mm-toast')].find(x => x.textContent.includes('部分完成')).querySelector('.undo').click()`)
  await sleep(500)
  const emptyRestore = await evalJs(`performance.getEntriesByType('resource').filter(x => x.name.includes('/api/messages/restore')).length > window.__restoreBefore`)
  await send('Fetch.disable')
  const partialNoUndo = !!partialToast && /部分完成/.test(partialToast.text) && !partialToast.undo
  record('G11b 部分完成但零可撤销引用：不显示无效撤销，也不发空恢复请求',
    partialNoUndo && !emptyRestore && partialDel.toasts.some(t => /部分完成/.test(t)),
    `toast=${JSON.stringify(partialToast)} 删除提示=${JSON.stringify(partialDel.toasts)} 空恢复请求=${emptyRestore}`)
  const inboxAfterPartial = mock.boxOf('INBOX').length

  // G12：回收站页（live 独有入口）——列出、展开全文而不并回会话、恢复回原箱
  mock.inject(mail('Trash Peer <trash@x.com>', 'E2E 回收站信', '<e2e-del-2@x>', 'TRASH-BODY-2'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 回收站信'))`, 20000, '待回收会话上屏')
  await delThreadUI('E2E 回收站信')
  await goto('#/?entered=1&tab=me')
  await waitFor(`[...document.querySelectorAll('.mm-cell .ctitle')].some(x => x.textContent.trim() === '回收站')`, 15000, '「我」页回收站入口')
  await evalJs(`(() => { [...document.querySelectorAll('.mm-cell .ctitle')].find(x => x.textContent.trim() === '回收站').click(); return 'ok' })()`)
  await waitFor(`[...document.querySelectorAll('.acct-item .aemail')].some(x => x.textContent.includes('E2E 回收站信'))`, 25000, '回收站列出删除的信')
  await goto('#/?entered=1&tab=me&view=trash')
  await waitFor(`[...document.querySelectorAll('.acct-item .aemail')].some(x => x.textContent.includes('E2E 回收站信'))`, 20000, '回收站深链直达')
  const trashDeepLink = await evalJs(`location.hash.includes('view=trash') && [...document.querySelectorAll('.nav-title')].some(x => x.textContent.includes('回收站'))`)
  const trashHint = await evalJs(`(document.querySelector('.mm-hint .hint-line') || {}).textContent || ''`)
  await evalJs(`(() => { [...document.querySelectorAll('.acct-item .aemail')].find(x => x.textContent.includes('E2E 回收站信')).click(); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.trash-mail')`, 25000, '回收站里展开全文')
  const trashBody = await evalJs(`[...document.querySelectorAll('.trash-mail')].map(x => x.textContent).join('|')`)
  const stillOut = await waitSrvHas('E2E 回收站信', false) // 取全文只喂这一行，不得把已删的信写回会话
  await evalJs(`(() => { const r = [...document.querySelectorAll('.acct-item')].find(x => x.textContent.includes('E2E 回收站信'))
    ;[...r.querySelectorAll('.aacts button')].find(b => b.textContent.trim() === '恢复').click(); return 'ok' })()`)
  await waitFor(`!!document.querySelector('.mm-empty')`, 25000, '恢复后回收站空了')
  const restored = await waitSrvHas('E2E 回收站信', true)
  const afterRestore = { inbox: mock.boxOf('INBOX').length, trash: mock.boxOf('Trash').length }
  record('G12 回收站页：列出→展开全文（不并回会话）→恢复到收件箱',
    trashDeepLink && /Trash/.test(trashHint) && /TRASH-BODY-2/.test(trashBody) && stillOut && restored
    && afterRestore.trash === 0 && afterRestore.inbox === inboxAfterPartial + 1,
    `深链=${trashDeepLink} 说明=${JSON.stringify(trashHint.trim())} 全文=${/TRASH-BODY-2/.test(trashBody)} 仍在回收站不进会话=${stillOut} 恢复=${restored} 恢复后 收件箱${afterRestore.inbox}/回收站${afterRestore.trash}（部分失败前基线=${inboxAfterPartial}）`)

  // G13：彻底删除走 UID EXPUNGE —— 回收站清空且收件箱不因此多出一封（不是「恢复」穿了「清除」的马甲）
  mock.inject(mail('Purge Peer <purge@x.com>', 'E2E 待清除', '<e2e-del-3@x>', 'PURGE-BODY-3'))
  await goto('#/?entered=1&tab=chats')
  await waitFor(`[...document.querySelectorAll('.thread')].some(x => x.textContent.includes('E2E 待清除'))`, 20000, '待清除会话上屏')
  await delThreadUI('E2E 待清除')
  const inboxBeforePurge = mock.boxOf('INBOX').length
  await goto('#/?entered=1&tab=me')
  await waitFor(`[...document.querySelectorAll('.mm-cell .ctitle')].some(x => x.textContent.trim() === '回收站')`, 15000, '回收站入口(清除)')
  await evalJs(`(() => { [...document.querySelectorAll('.mm-cell .ctitle')].find(x => x.textContent.trim() === '回收站').click(); return 'ok' })()`)
  await waitFor(`[...document.querySelectorAll('.acct-item .aemail')].some(x => x.textContent.includes('E2E 待清除'))`, 25000, '回收站列出待清除')
  await evalJs(`(() => { const r = [...document.querySelectorAll('.acct-item')].find(x => x.textContent.includes('E2E 待清除'))
    ;[...r.querySelectorAll('.aacts button')].find(b => b.textContent.trim() === '彻底删除').click(); return 'ok' })()`)
  const purgeConfirm = await tapDialog('彻底删除')
  await waitFor(`[...document.querySelectorAll('.mm-toast')].some(t => t.textContent.includes('已彻底删除'))`, 20000, '彻底删除提示')
  await waitFor(`!!document.querySelector('.mm-empty')`, 25000, '彻底删除后回收站空了')
  const goneEverywhere = await waitSrvHas('E2E 待清除', false)
  const afterPurge = { inbox: mock.boxOf('INBOX').length, trash: mock.boxOf('Trash').length }
  record('G13 彻底删除：服务商侧清除，不复活到收件箱',
    /无法再恢复/.test(purgeConfirm) && goneEverywhere && afterPurge.trash === 0 && afterPurge.inbox === inboxBeforePurge,
    `确认=${JSON.stringify(purgeConfirm.slice(0, 24))} 两侧皆无=${goneEverywhere} 清除后 收件箱${afterPurge.inbox}（清除前=${inboxBeforePurge}）/回收站${afterPurge.trash}`)

  // ---------- G6：切 demo → 种子数据回归 ----------
  await evalJs(`localStorage.setItem('mailmessage-mode','demo'); 'ok'`)
  await goto('#/?entered=1&tab=chats')
  await sleep(1500)
  const demoCount = await evalJs(`document.querySelectorAll('.thread').length`)
  record('G6 切 demo→种子回归（10 会话）', demoCount === 10, `thread=${demoCount}`)

  // ---------- G14：demo 边界——回收站入口不出现，删除仍是本机移除 + 撤销（一句文案都没变） ----------
  await goto('#/?entered=1&tab=me')
  await waitFor(`[...document.querySelectorAll('.mm-cell .ctitle')].some(x => x.textContent.trim() === '绑定邮箱')`, 15000, 'demo「我」页渲染')
  const demoCells = await evalJs(`[...document.querySelectorAll('.mm-cell .ctitle')].map(x => x.textContent.trim())`)
  await goto('#/?entered=1&tab=chats')
  await waitFor(`!!document.querySelector('.thread .more-btn')`, 15000, 'demo 会话列表')
  const demoFirst = await evalJs(`(() => { const r = document.querySelector('.thread'); r.querySelector('.more-btn').click(); return r.textContent.trim().slice(0, 12) })()`)
  await tapSheet('删除会话')
  const demoConfirm = await tapDialog('删除')
  await waitFor(`[...document.querySelectorAll('.mm-toast')].some(t => t.textContent.includes('会话已删除'))`, 10000, 'demo 删除提示（原文案）')
  const demoDelCount = await evalJs(`document.querySelectorAll('.thread').length`)
  const demoUndo = await waitFor(`(() => { const t = [...document.querySelectorAll('.mm-toast')].find(x => x.textContent.includes('会话已删除'))
    const b = t && t.querySelector('.undo'); if (!b) return false; b.click(); return true })()`, 9000, 'demo 撤销')
  await waitFor(`document.querySelectorAll('.thread').length === ${demoCount}`, 10000, 'demo 撤销后会话复原')
  record('G14 demo 无回收站入口 + 删除走本机移除（文案与撤销逐字不变、不触网）',
    !demoCells.includes('回收站') && /从列表移除/.test(demoConfirm) && !/回收站/.test(demoConfirm)
    && demoDelCount === demoCount - 1 && demoUndo,
    `我页单元格=${JSON.stringify(demoCells)} 确认=${JSON.stringify(demoConfirm.slice(0, 20))} 删除后=${demoDelCount}/${demoCount} 撤销=${demoUndo} 首行=${JSON.stringify(demoFirst)}`)
} catch (e) {
  if (process.env.E2E_VERBOSE) console.error(e.stack) // 定位到行：只有 e.message 时，页内 eval 的语法错连是 G 几都分不清
  record('e2e 执行异常', false, e.message)
} finally {
  await cleanup()
}

const failed = results.filter(r => !r.ok)
console.log(`\n==== e2e-live: ${results.length - failed.length}/${results.length} 通过 ====`)
process.exit(failed.length ? 1 : 0)

// ---------- 工具：等待 http / cdp target ----------
async function waitForHttp(url, ms) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return } catch {}
    await sleep(200)
  }
  throw new Error('服务未就绪: ' + url)
}
async function waitForTarget(port) {
  const t0 = Date.now()
  while (Date.now() - t0 < 20000) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const p = list.find(t => t.type === 'page')
      if (p) return p
    } catch {}
    await sleep(300)
  }
  throw new Error('Chrome devtools target 未就绪')
}