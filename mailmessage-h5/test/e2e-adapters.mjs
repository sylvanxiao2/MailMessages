// 三方接入抽象层端到端：后端（serves dist）+ 本地「联盟」素材站 + headless Chrome（CDP via node 内置 WebSocket）。
// 断言两件事：① demo 三页在接入层改造后逐字不变且零远端请求；② 切到第三方 provider 后
// 坏素材逐条丢弃、落地页/内嵌游戏/微信开放标签各自的可用性与降级路径成立。
// 运行：cd mailmessage-h5 && npm run build && node test/e2e-adapters.mjs
import { spawn } from 'node:child_process'
import http from 'node:http'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const SERVER = join(ROOT, 'server')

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

/* ---------- 假联盟素材站（ACAO:*，真实联盟也这么发） ---------- */
const feeds = {
  ads: [
    { pid: 'p1', title: '联盟投放 · 邮票周边', desc: '点击领取限定邮票', brand: '联盟A', landing: 'https://landing.example/p1' },
    { desc: '缺标题的坏素材应被丢弃' },
    { pid: 'p2', title: '联盟投放 · 第二坑位', desc: '第二条描述' },
  ],
  games: [
    { id: 'puzzle', title: '第三方拼图库', url: 'https://game.example/puzzle/index.html', desc: '内嵌 H5 游戏' },
    { id: 'insecure', title: 'http 游戏应被丢弃', url: 'http://game.example/insecure' },
  ],
  minis: [
    { appId: 'wx0000000000000001', title: '小程序甲', desc: '跳正式小程序', page: 'pages/home/home' },
    { appId: 'wx0000000000000002', title: '小程序乙' },
  ],
}
const reports = []
let feedSrv, backend, chrome, ws, msgId = 0
const pending = new Map()
const ports = { backend: await freePort(), feed: await freePort(), imap: await freePort(), smtp: await freePort(), cdp: await freePort() }
const FEED = `http://127.0.0.1:${ports.feed}`
const ORIGIN = `http://127.0.0.1:${ports.backend}`
const dataDir = mkdtempSync(join(tmpdir(), 'e2e-adv-'))
const profile = mkdtempSync(join(tmpdir(), 'e2e-chrome-adv-'))

async function cleanup() {
  try { ws?.close() } catch {}
  try { chrome?.kill() } catch {}
  try { backend?.kill() } catch {}
  await new Promise(r => feedSrv?.close(r))
  await sleep(200)
  for (const d of [profile, dataDir]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
}
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }))
  setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error(`CDP ${method} 超时`)) } }, 30000)
})
const evalJs = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('page eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
  return r.result?.value
}
const waitFor = async (expr, ms, label) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (await evalJs(expr)) return true; await sleep(250) }
  throw new Error(`waitFor 超时(${ms}ms): ${label}`)
}
const waitForReport = async (predicate, ms = 6000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (predicate(reports)) return true; await sleep(250) }
  throw new Error(`waitForReport 超时(${ms}ms): ${JSON.stringify(reports)}`)
}
let navN = 0
const goto = async hash => { await send('Page.navigate', { url: `${ORIGIN}/?v=${++navN}${hash}` }) }
const remoteCfg = JSON.stringify({
  ads: { provider: 'remote', url: `${FEED}/ads.json`, pid: 'demo-slot', reportUrl: `${FEED}/report.gif`, label: '联盟A' },
  games: { provider: 'remote', url: `${FEED}/games.json`, label: '游戏盒子' },
  minis: { provider: 'remote', url: `${FEED}/minis.json`, jsConfigUrl: `${FEED}/wxconfig`, label: '小程序平台' },
})

try {
  feedSrv = http.createServer((req, res) => {
    const u = new URL(req.url, FEED)
    res.setHeader('Access-Control-Allow-Origin', '*')
    if (u.pathname === '/report.gif') { reports.push(u.search); res.writeHead(200, { 'Content-Type': 'image/gif' }); return res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')) }
    if (u.pathname === '/wxconfig') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ready: false, reason: 'NOT_CONFIGURED', hint: '未配置认证服务号' })) }
    const kind = u.pathname.replace(/^\//, '').replace(/\.json$/, '')
    if (!feeds[kind]) { res.writeHead(404); return res.end('{}') }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ [kind]: feeds[kind] }))
  }).listen(ports.feed, '127.0.0.1')

  backend = spawn(process.execPath, [join(SERVER, 'index.mjs')], {
    cwd: SERVER, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MAILMSG_MOCK: '1', MAILMSG_DATA_DIR: dataDir, PORT: String(ports.backend),
      MAILMSG_MOCK_IMAP_PORT: String(ports.imap), MAILMSG_MOCK_SMTP_PORT: String(ports.smtp) },
  })
  backend.stderr.on('data', d => process.env.E2E_VERBOSE && process.stderr.write('[server!] ' + d))
  const t0 = Date.now()
  while (true) { try { if ((await fetch(`${ORIGIN}/api/health`)).ok) break } catch {} if (Date.now() - t0 > 15000) throw new Error('后端未就绪'); await sleep(200) }

  chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${ports.cdp}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=390,844', 'about:blank'], { stdio: 'ignore' })
  const target = await waitForTarget(ports.cdp)
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result) } }
  ws.onclose = () => { for (const p of pending.values()) p.rej(new Error('ws closed')); pending.clear() }
  await send('Page.enable'); await send('Runtime.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })

  /* ---------- ① demo：接入层改造后视觉/文案零变化，且零远端请求 ---------- */
  await goto('#/?entered=1&tab=discover&view=ads')
  await waitFor(`document.querySelectorAll('.ad-card').length === 3`, 12000, 'demo 广告 3 张')
  const demoAds = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    tags: [...document.querySelectorAll('.adtag')].map(x => x.textContent),
    titles: [...document.querySelectorAll('.ad-card h4')].map(x => x.textContent.trim()),
    ctas: [...document.querySelectorAll('.ad-card .mm-btn.primary')].map(x => x.tagName + ':' + x.textContent),
    remote: performance.getEntriesByType('resource').filter(r => r.name.startsWith(${JSON.stringify(FEED)})).length,
  }))()`)
  record('A1 demo 广告页逐字不变 + 零远端请求',
    demoAds.sub === '赞助商邮件 · 全部邮箱' && demoAds.tags.join() === '广告,广告,广告'
    && demoAds.titles[0].startsWith('云南高山手冲豆 · 双十一预售') && demoAds.titles[2].startsWith('西径山红叶季 · 周末徒步团')
    && demoAds.ctas.join() === 'BUTTON:立即预订,BUTTON:了解详情,BUTTON:查看行程' && demoAds.remote === 0,
    JSON.stringify(demoAds))

  await goto('#/?entered=1&tab=discover&view=games')
  await waitFor(`document.querySelectorAll('.game-card').length === 2`, 12000, 'demo 游戏 2 张')
  const demoGames = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    body: [...document.querySelectorAll('.game-card')].map(c => [c.querySelector('h4').textContent, c.querySelector('p').textContent, c.querySelector('.gplay').textContent, c.getAttribute('style')].join('|')),
    icons: [...document.querySelectorAll('.game-card svg')].length,
    hint: document.querySelector('.hint-line')?.textContent,
  }))()`)
  record('A2 demo 游戏页逐字不变（含渐变与最佳文案）',
    demoGames.sub === '全部邮箱 · 附件里的小世界'
    && demoGames.body[0] === '邮票翻翻乐|16 张盖着邮戳的卡片，翻开找出 8 对相同的邮票。考验记忆力的时候到了。|开始游戏 →|background: var(--grad-memory); margin-top: 12px;'
    && demoGames.body[1] === '眼疾手快|屏幕变绿的一瞬间立刻点击！测测你的反应速度，和邮件投递比一比谁更快。|开始挑战 →|background: var(--grad-reaction);'
    && demoGames.icons === 2,
    JSON.stringify(demoGames))

  await goto('#/?entered=1&tab=discover&view=minis')
  await waitFor(`document.querySelectorAll('.mini-item').length === 3`, 12000, 'demo 小程序 3 个')
  const demoMinis = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    body: [...document.querySelectorAll('.mini-item')].map(c => [c.querySelector('.mname').textContent, c.querySelector('.mdesc').textContent, c.querySelector('.micon').getAttribute('style')].join('|')),
    recent: document.querySelector('.sec-label')?.textContent,
  }))()`)
  record('A3 demo 小程序页逐字不变（图标内联样式一致）',
    demoMinis.sub === '用完即走 · 待办按邮箱'
    && demoMinis.body[0] === '邮件待办|把邮件变成任务 · 按邮箱|background: linear-gradient(135deg,var(--primary),var(--primary-deep)); color: var(--on-primary);'
    && demoMinis.body[1] === '汇率换算|海淘附件必备 · 通用|background: var(--grad-fx);'
    && demoMinis.body[2] === '今日天气|决定要不要徒步 · 通用|background: var(--grad-weather); color: rgb(74, 46, 0);'
    && demoMinis.recent === '最近使用',
    JSON.stringify(demoMinis))

  /* ---------- ② 切第三方 provider ---------- */
  await evalJs(`localStorage.setItem('mailmessage-h5-adapters-v1', ${JSON.stringify(remoteCfg)}); 'ok'`)
  await goto('#/?entered=1&tab=discover&view=ads')
  await waitFor(`document.querySelectorAll('.ad-card').length === 2`, 12000, '远端广告 2 张（坏素材丢弃）')
  const remoteAds = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    titles: [...document.querySelectorAll('.ad-card h4')].map(x => x.textContent.trim()),
    tags: [...document.querySelectorAll('.adtag')].map(x => x.textContent),
    links: [...document.querySelectorAll('a.ad-acts, .ad-acts a')].map(a => a.getAttribute('href') + ':' + a.getAttribute('rel') + ':' + a.target),
    srcTags: document.querySelectorAll('.ad-card .src-tag').length,
  }))()`)
  record('A4 远端广告：坏素材丢弃、落地页新窗口 noopener、无邮箱来源标签',
    remoteAds.sub === '联盟A · 2 条投放' && remoteAds.titles.join() === '联盟投放 · 邮票周边,联盟投放 · 第二坑位'
    && remoteAds.tags.join() === '广告,广告'
    && remoteAds.links[0] === 'https://landing.example/p1:noopener noreferrer:_blank' && remoteAds.srcTags === 0,
    JSON.stringify(remoteAds))
  await waitForReport(rs => rs.filter(r => r.includes('e=impression')).length === 2)
  record('A5 曝光上报（每素材一次，带代码位）',
    reports.filter(r => r.includes('e=impression')).length === 2 && reports.every(r => r.includes('pid=')),
    JSON.stringify(reports))

  await evalJs(`(() => { const btn = [...document.querySelectorAll('.ad-card button')].find(b => b.textContent === '不感兴趣'); btn.click(); return 'x' })()`)
  await waitFor(`document.querySelectorAll('.ad-card').length === 1`, 6000, '不感兴趣后仅剩 1 张')
  const dislikeOk = await evalJs(`document.body.innerText.includes('已减少此类广告')`)
  await waitForReport(rs => rs.some(r => r.includes('e=dislike')))
  record('A6 不感兴趣：卡片移除 + 负反馈上报', dislikeOk && reports.some(r => r.includes('e=dislike')), JSON.stringify(reports.slice(-2)))

  /* ---------- 游戏：嵌入 → iframe → 成绩回传 ---------- */
  await goto('#/?entered=1&tab=discover&view=games')
  await waitFor(`document.querySelectorAll('.game-card').length === 1`, 12000, '远端游戏 1 张（http 被拒）')
  const remoteGames = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    title: document.querySelector('.game-card h4').textContent,
    cta: document.querySelector('.gplay').textContent,
    icon: !!document.querySelector('.game-card svg'),
  }))()`)
  record('A7 远端游戏：仅收 https 素材，未接联盟时仍无内置卡',
    remoteGames.sub === '游戏盒子 · 1 款' && remoteGames.title === '第三方拼图库' && remoteGames.cta === '开始游戏 →',
    JSON.stringify(remoteGames))
  await evalJs(`document.querySelector('.game-card').click(); 'x'`)
  await waitFor(`!!document.querySelector('.game-frame iframe')`, 8000, 'GameFrame iframe')
  const frame = await evalJs(`(() => { const f = document.querySelector('.game-frame iframe'); return { src: f.src, sandbox: f.sandbox.value, ref: f.referrerPolicy, title: f.title } })()`)
  record('A8 内嵌游戏沙箱：https + sandbox + no-referrer',
    frame.src === 'https://game.example/puzzle/index.html' && frame.sandbox.includes('allow-scripts')
    && !frame.sandbox.includes('allow-top-navigation') && frame.ref === 'no-referrer', JSON.stringify(frame))
  await evalJs(`window.postMessage({ source: 'mailgame', game: 'g-puzzle', score: 120 }, '*'); 'x'`)
  await waitFor(`document.body.innerText.includes('新纪录已保存')`, 6000, '成绩 toast')
  await evalJs(`document.querySelector('.adm-nav-bar-back-arrow').click(); 'x'`) // 返回游戏列表
  await waitFor(`!!document.querySelector('.game-card')`, 8000, '回游戏列表')
  const bestOk = await evalJs(`document.querySelector('.gplay').textContent`)
  record('A9 成绩回传→按邮箱存最佳并回显', bestOk === '本邮箱最佳 120 分 →', bestOk)

  /* ---------- 小程序：非微信 / 微信未签名 两条降级路径 ---------- */
  await goto('#/?entered=1&tab=discover&view=minis')
  await waitFor(`document.querySelectorAll('.mini-item').length === 2`, 12000, '远端小程序 2 个')
  const notWx = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    names: [...document.querySelectorAll('.mname')].map(x => x.textContent),
    tags: document.querySelectorAll('wx-open-launch-weapp').length,
  }))()`)
  record('A10 非微信环境：不渲染开放标签（无死按钮），保留可点按入口',
    notWx.sub === '小程序平台 · 2 个' && notWx.names.join() === '小程序甲,小程序乙' && notWx.tags === 0, JSON.stringify(notWx))
  await evalJs(`document.querySelectorAll('.mini-item')[0].click(); 'x'`)
  await waitFor(`document.body.innerText.includes('在微信中打开')`, 6000, '跳转降级提示')
  record('A11 点按小程序→微信内打开引导', true)

  await send('Network.enable')
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.30(0x18001e2d) NetType/WIFI Language/zh_CN' })
  await goto('#/?entered=1&tab=discover&view=minis')
  await waitFor(`document.querySelectorAll('.mini-item').length === 2`, 12000, '微信 UA 下小程序列表')
  const inWx = await evalJs(`(() => ({
    tags: document.querySelectorAll('wx-open-launch-weapp').length,
    note: document.querySelector('.ad-note.error')?.textContent || '',
  }))()`)
  record('A12 微信内但签名未就绪→列出原因且不渲染开放标签',
    inWx.tags === 0 && inWx.note.includes('未配置认证服务号'), JSON.stringify(inWx))
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' })

  /* ---------- 后端签名接口 + 切回本地 ---------- */
  const wxApi = await evalJs(`(async () => { const r = await fetch('/api/wechat/config?url=' + encodeURIComponent(location.href.split('#')[0])); return { status: r.status, body: await r.json() } })()`)
  record('A13 后端未配置服务号→200 + ready:false + hint（无凭据字段）',
    wxApi.status === 200 && wxApi.body.ready === false && wxApi.body.reason === 'NOT_CONFIGURED' && !!wxApi.body.hint
    && !JSON.stringify(wxApi.body).includes('secret'), JSON.stringify(wxApi.body))

  await evalJs(`localStorage.removeItem('mailmessage-h5-adapters-v1'); 'ok'`)
  await goto('#/?entered=1&tab=discover&view=ads')
  await waitFor(`document.querySelectorAll('.ad-card').length === 3`, 8000, '切回本地：三封赞助商邮件回归')
  const backLocal = await evalJs(`(() => ({
    sub: document.querySelector('.nav-title small')?.textContent,
    titles: [...document.querySelectorAll('.ad-card h4')].map(x => x.textContent.trim()),
    remote: performance.getEntriesByType('resource').filter(r => r.name.startsWith(${JSON.stringify(FEED)})).length,
  }))()`)
  record('A14 切回本地 provider：本地三坑位回归且不再请求远端',
    backLocal.sub === '赞助商邮件 · 全部邮箱' && !backLocal.titles.some(t => t.includes('联盟投放'))
    && backLocal.titles.length === 3 && backLocal.remote === 0, JSON.stringify(backLocal))
  await goto('#/?entered=1&tab=discover&view=games')
  await waitFor(`document.querySelectorAll('.game-card').length === 2`, 8000, '游戏回归内置两张')
  const backGames = await evalJs(`document.querySelector('.gplay').textContent`)
  record('A15 游戏回归内置两张（含刚存的远端成绩不串号）', backGames === '开始游戏 →', backGames)
} catch (e) {
  record('e2e-adapters 执行异常', false, e.message)
} finally {
  await cleanup()
}

const failed = results.filter(r => !r.ok)
console.log(`\n==== e2e-adapters: ${results.length - failed.length}/${results.length} 通过 ====`)
process.exit(failed.length ? 1 : 0)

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
