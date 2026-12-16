import express from 'express'
import { randomBytes } from 'node:crypto'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import * as auth from './auth.mjs'
import * as vault from './vault.mjs'
import { PRESETS, assertKind, serversOf, pkce, buildAuthUrl, exchangeCode, refreshToken } from './providers.mjs'
import { buildThreads } from './mapper.mjs'
import { createWechat } from './wechat.mjs'
import { jdQuery, DEFAULT_BIZ } from './jd.mjs'
import { prepareOutboundAttachments } from './attachment.mjs'
import { fetchFeed, RssError } from './rss.mjs'
import * as feeds from './feeds.mjs'
import { weatherOf, fxRates } from './tools.mjs'

// OAuth redirect_uri 固定 8787：PORT env 可改监听端口，但服务商侧登记的回调地址不变，
// 改 PORT 后 OAuth 回调将失效（spec §2.1；入口 index.mjs 同步提示）
const REDIRECT_URI = 'http://127.0.0.1:8787/api/oauth/callback'
const STATE_TTL = 10 * 60e3 // state 内存存 10min TTL
const COOKIE = 'mailmsg_session'
const COOKIE_MAX_AGE = 30 * 86400 // 与 auth SESSION_TTL 同量级：口令一改，服务端即吊销全部会话，故可放长
// HttpOnly：页面脚本读不走；SameSite=Lax：跨站 POST 带不出 cookie（本站不做 CSRF token，靠这两条 + CORS 白名单）
const cookieHeader = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`
const cookieOf = req => {
  const out = {}
  for (const kv of String(req.headers.cookie || '').split(/;\s*/).filter(Boolean)) {
    const i = kv.indexOf('=')
    if (i > 0) out[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1))
  }
  return out[COOKIE] || ''
}
// 移动端壳（Capacitor，页面 http://localhost）无 cookie 语义：用 Bearer 头或 SSE 的 ?token= 传会话。
// 两者都复用同一套 auth.verify（只认 token 散列），与 cookie 会话完全等价、可一起吊销。
const bearerOf = req => /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1] || ''
const tokenOf = req => bearerOf(req) || String(req.query.token || '')

const HINTS = {
  AUTH_FAILED: '请确认已开通 IMAP/SMTP 并使用授权码（非登录密码）；Gmail 需应用专用密码或 OAuth',
  NETWORK: '检查网络后重试；国内连接 Gmail 可能需要代理',
  SMTP_FAILED: '发送失败，草稿已保留，可重试',
  REAUTH_NEEDED: '授权已过期，请在绑定页重新授权',
  NOT_FOUND: '账户不存在或已解绑，请重新绑定',
  ATTACHMENT_TOO_LARGE: '附件过大，请在邮箱网页端下载',
  ATTACHMENT_FAILED: '附件下载失败，请确认邮箱同步在线后重试',
  SYNC_OFF: '邮件同步未就绪，请稍候或在「我 → 绑定邮箱」重连',
  MESSAGE_NOT_FOUND: '这封信不在该邮箱已同步的文件夹里，请在邮箱网页端查看',
  // ④-B 删除：服务商侧的拒绝各有不同出路，不能都推给「稍后重试」
  COPY_FAILED: '邮箱服务商没有接受这次搬移，请查看已完成部分后重试或在网页端操作',
  ACCOUNT_MISMATCH: '邮件引用已过期或不属于当前账户，请刷新回收站后重试',
  NOT_DELETED: '这封邮件没有被标记删除，无需恢复',
  PURGE_UNSUPPORTED: '该服务商不支持按单封彻底清除，请在邮箱网页端的回收站里清空',
  NOT_LOOPBACK: '绑定邮箱请在运行本服务的电脑上打开 http://127.0.0.1:8787 完成；局域网里的手机只用来看信与回信',
  AUTH_REQUIRED: '请输入远程访问口令登录（口令在电脑上的「我 → 设置 → 远程访问」里设置）',
  AUTH_NOT_CONFIGURED: '远程访问尚未开放：请先在电脑上的「我 → 设置 → 远程访问」里设置口令',
  AUTH_LOCKED: '口令尝试过多，请一分钟后再试',
  // 注意与服务商侧的 AUTH_FAILED（授权码不对，400）区分：LOGIN_FAILED 是「本站门禁没过」，
  // 两者混用会让 401 抢掉既有 IMAP 鉴权失败的 400 契约
  LOGIN_FAILED: '口令不正确',
  RSS_FAILED: '无法抓取该订阅源，请稍后重试或在网页端确认地址可访问',
  NETWORK: '无法连接该订阅源：网络超时或被拒（部分境外源需本机可直连，客户端已自动使用系统代理）',
  HTML: '该地址返回的是网页而不是订阅源，请填写 feed 地址（通常以 /feed 或 .xml 结尾）',
  PARSE: '该地址不是有效的 RSS/Atom 订阅源，请填写 feed 地址（通常以 /feed 或 .xml 结尾）',
  HTTP: '订阅源返回了异常状态码，请确认地址可公开访问',
  TOOLS_NET: '暂时连不上天气/汇率服务，请稍后重试',
  TOOLS_HTTP: '天气/汇率服务返回了异常状态码，请稍后重试',
  TOOLS_PARSE: '天气/汇率服务返回了无法识别的数据，请稍后重试',
  AI_NET: '连不上模型接口，请检查网络后重试',
  AI_HTTP: '模型接口拒绝了这次请求，请核对密钥与模型 ID',
  AI_TIMEOUT: '模型接口超时，请稍后重试',
}
// brief Step 3 错误归一 helper；VALIDATION 的 hint 按 message（brief HINTS 表：VALIDATION→按 message）
// 未归一（无 code）的意外错误只回固定文本：底层 message 可能带绝对路径或库内部信息，不进响应
// e.hint 优先：同一错误码在不同监听端口下要给出能真正打开的地址
const fail = (res, e, st = 400) => res.status(st).json({ code: e.code || 'SERVER', message: e.code ? e.message : '服务内部错误，请稍后重试', hint: e.hint || (e.code === 'VALIDATION' ? e.message : HINTS[e.code] || '请稍后重试') })
const statusFor = e => e.code === 'NOT_FOUND' || e.code === 'THREAD_NOT_FOUND' || e.code === 'MESSAGE_NOT_FOUND' ? 404 : e.code === 'ATTACHMENT_TOO_LARGE' ? 413 : e.code === 'CONFLICT' ? 409
  : e.code === 'AUTH_REQUIRED' || e.code === 'LOGIN_FAILED' ? 401
  : e.code === 'AUTH_LOCKED' ? 429
  : e.code === 'NOT_LOOPBACK' || e.code === 'AUTH_NOT_CONFIGURED' ? 403 : (!e.code || e.code === 'SERVER') ? 500 : 400
const intParam = (v, d, min, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : d }
/** 请求是否到达本机回环地址：IPv4 127/8、IPv6 ::1、以及双栈下的 IPv4-mapped ::ffff:127.x
    地址取不到（undefined）按「非本机」处理——凭据红线宁可拒绝也不放行未知来源 */
export const isLoopbackAddr = addr => /^(127\.|::1$|::ffff:127\.)/.test(String(addr || ''))
const err = (code, message, hint) => Object.assign(new Error(message), { code, ...(hint ? { hint } : {}) })
// express4 不自动捕获 async 异常：统一包一层走错误归一
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => fail(res, e, statusFor(e)))

// 绑定/OAuth 试连：IMAP login+logout 成功才通过；错误归一 AUTH_FAILED / NETWORK（10s 连接超时）
// imapCfg 由调用方解析（预置或 custom 记录），不再按 provider 反查
async function trialConnect(imapCfg, auth) {
  const client = new ImapFlow({ ...imapCfg, auth, connectionTimeout: 10_000, logger: false })
  client.on('error', () => {})
  try { await client.connect() }
  catch (e) {
    try { client.close() } catch { /* 已断开 */ }
    throw err(e.authenticationFailed || /auth/i.test(e.message || '') ? 'AUTH_FAILED' : 'NETWORK', e.message)
  }
  try { await client.logout() } catch { try { client.close() } catch { /* 已断开 */ } }
}

// isLoopback 可注入仅供测试（真机联调时监听会放开到局域网，见 index.mjs 的 MAILMSG_BIND）
export function createApp({ engine, wx = createWechat(), isLoopback = req => isLoopbackAddr(req.socket && req.socket.localAddress) }) {
  const app = express()
  const states = new Map() // oauth state → {provider,clientId,email,verifier,expiresAt}
  // CORS：仅放行 loopback / localhost http 源（PC 同源免跨域；手机壳页面源为 http://localhost），其余源不设 ACAO
  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  // 发附件走 JSON base64（不引 multipart 依赖）：express 默认 100kb 会在进 handler 前枪毙整个请求，
  // 用户只能看到没有中文提示的裸 413。真正的把关在 handler 里（prepareOutboundAttachments，默认单封 10MiB
  // = base64 约 13.4MiB），这里的上限只需高过它；改 MAILMSG_MAX_SEND_BYTES 时要同步改 MAILMSG_MAX_SEND_BODY。
  app.use(express.json({ limit: process.env.MAILMSG_MAX_SEND_BODY || '25mb' }))
  // 凭据红线：绑定类接口只认从 loopback 进来的请求。放开局域网监听（MAILMSG_BIND）是为了让手机
  // 看信/回信，授权码与 OAuth 发起仍不得经局域网明文 HTTP 上本机；拒绝在试连与落库之前
  // 提示里的端口取实际监听端口：改过 PORT 的人还按 8787 打开会连到别的程序（本机确实撞过端口）
  const requireLoopback = (req, res, next) => isLoopback(req) ? next()
    : fail(res, Object.assign(err('NOT_LOOPBACK', '绑定邮箱只能在运行本服务的电脑上发起'),
      { hint: `绑定邮箱请在运行本服务的电脑上打开 http://127.0.0.1:${req.socket.localPort || 8787} 完成；局域网里的手机只用来看信与回信` }), 403)

  // 远程访问门禁：本机 loopback 免登录（那本来就是「坐在这台电脑前」），其余来源必须先登录。
  // 未设口令 = 远程通道关闭（fail closed）：MAILMSG_BIND 只让网络可达，不等于把邮件内容交出去。
  // health / status / login 三个入口在门禁之外——前端要先能问到「要不要登录、能不能登录」。
  // 只管 /api：静态外壳（index.html 与构建产物）里没有任何凭据，拦掉它等于让远程设备连口令输入框都打不开。
  const openDoors = new Set(['/api/health', '/api/auth/status', '/api/auth/login'])
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) return next()
    if (isLoopback(req)) return next()
    if (openDoors.has(req.path)) return next()
    if (auth.verify(cookieOf(req))) return next()
    const tok = tokenOf(req)
    if (tok && auth.verify(tok)) return next()
    const e = auth.isConfigured() ? err('AUTH_REQUIRED', '请先登录远程访问口令')
      : err('AUTH_NOT_CONFIGURED', '远程访问未开放：尚未设置访问口令')
    return fail(res, e, statusFor(e))
  })

// 登录状态：给前端决定「直接进 / 出登录页 / 提示先在电脑上设口令」；只回布尔与计数，不回任何口令或 token 痕迹。
// 手机壳跨源不带 cookie（Authorization: Bearer 走同一会话表），所以 cookie 与 Bearer 都要认，
// 否则远程设备拿着合法 token 也会被自己的门禁页拦在门外
app.get('/api/auth/status', (req, res) => {
  const signedIn = Boolean(auth.verify(cookieOf(req)) || auth.verify(tokenOf(req)))
  res.json({
    local: isLoopback(req),
    configured: auth.isConfigured(),
    signedIn,
    sessions: isLoopback(req) ? auth.sessions().length : 0,
  })
})

  app.post('/api/auth/login', wrap(async (req, res) => {
    if (!auth.isConfigured()) throw err('AUTH_NOT_CONFIGURED', '远程访问未开放：尚未设置访问口令')
    if (!auth.allowAttempt()) throw err('AUTH_LOCKED', '口令尝试过多')
    const { password } = req.body || {}
    if (typeof password !== 'string' || !password) throw err('VALIDATION', '缺少 password')
    if (!auth.verifyPassword(password)) { // 比对本身是 scrypt（几十毫秒），爆破只能拖慢这台机器
      if (auth.lockedOut()) throw err('AUTH_LOCKED', '口令尝试过多')
      throw err('LOGIN_FAILED', '口令不正确')
    }
    const s = auth.issue()
    res.setHeader('Set-Cookie', cookieHeader(encodeURIComponent(s.token), COOKIE_MAX_AGE))
    // token 同时进响应体：cookie 供 PC 浏览器沿用，移动端壳改走 Authorization 头（见上方 tokenOf）
    res.json({ ok: true, expiresAt: s.expiresAt, token: s.token })
  }))

  // 登出走门禁：只有已登录的会话能吊销自己（未登录时它本来就是 401，不额外开口子）
  app.post('/api/auth/logout', wrap(async (req, res) => {
    const sid = auth.verify(cookieOf(req))
    if (sid) { try { auth.revoke(sid) } catch { /* 并发登出：已不在表里就是达到目的 */ } }
    res.setHeader('Set-Cookie', cookieHeader('', 0))
    res.json({ ok: true })
  }))

  // 口令与会话管理只认本机：远程设备能读信，不能改门禁本身（改口令会踢掉全部会话，这类动作必须坐在这台电脑前做）
  app.post('/api/auth/password', requireLoopback, wrap(async (req, res) => {
    auth.setPassword((req.body || {}).password) // 长度不合规由 auth 抛 VALIDATION
    res.json({ ok: true, configured: true })
  }))
  app.delete('/api/auth/password', requireLoopback, wrap(async (req, res) => {
    auth.clearPassword()
    res.json({ ok: true, configured: false })
  }))
  app.get('/api/auth/sessions', requireLoopback, wrap(async (req, res) => res.json(auth.sessions())))
  app.delete('/api/auth/sessions/:id', requireLoopback, wrap(async (req, res) => {
    auth.revoke(req.params.id)
    res.json({ ok: true })
  }))

  // mock 标志仅供绑定页决定是否展示 Mock 预设；不暴露任何凭据信息
  app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'live', version: '0.1.0', mock: process.env.MAILMSG_MOCK === '1' }))

  // 列表：vault.list() 白名单形状 + 运行状态，无任何凭据字段
  app.get('/api/accounts', (req, res) => res.json(vault.list().map(r => ({ ...r, status: engine.status(r.id), error: engine.errorOf(r.id) }))))

  app.post('/api/accounts', requireLoopback, wrap(async (req, res) => {
    const { provider, email, kind, secret } = req.body || {}
    if (!provider || !email || !kind || !secret) throw err('VALIDATION', '缺少必填字段：provider/email/kind/secret')
    if (kind === 'oauth2') throw err('VALIDATION', 'oauth2 请通过 /api/oauth/start 授权绑定')
    // 同一邮箱只允许一条账户记录：按 email 归一判重（大小写不敏感），重复直接拒绑
    if (vault.list().some(r => String(r.email).toLowerCase() === String(email).toLowerCase())) {
      throw err('CONFLICT', '该邮箱已绑定，无需重复绑定；如需重绑请先在账户列表解绑')
    }
    assertKind(provider, kind) // mock 门禁在调用时读 MAILMSG_MOCK；custom 仅允许授权码
    // custom（其他邮箱）需携带 IMAP/SMTP 配置并校验（拒内网，与 AI/RSS 同口径防 SSRF）
    let servers = null
    if (provider === 'custom') servers = normalizeServers(req.body)
    await trialConnect(servers ? servers.imap : serversOf({ provider }).imap, { user: email, pass: secret }) // 先试连成功才落库
    const label = String(req.body.label || '').trim().slice(0, 40)
    const rec = vault.add({ provider, email, kind, secret, ...(servers ? { servers, label: label || null } : {}) })
    await engine.start(rec.id)
    // 凭据红线：vault.add 返回含密文的全量记录，响应只出 list 白名单形状，绝不直出 rec
    res.status(201).json({ id: rec.id, provider: rec.provider, email: rec.email, kind: rec.kind, createdAt: rec.createdAt, label: rec.label || null })
  }))

  app.delete('/api/accounts/:id', wrap(async (req, res) => {
    const { id } = req.params
    if (!vault.list().some(r => r.id === id)) throw err('NOT_FOUND', '账户不存在或已解绑')
    engine.forget(id) // 停引擎并删除该账户水位（state.json 不留解绑账户数据）
    vault.remove(id) // 解绑即删密文记录，无回收站
    res.json({ ok: true })
  }))

  app.post('/api/oauth/start', requireLoopback, wrap(async (req, res) => {
    // email 随 start 收集并存入 state：exchangeCode 不返回邮箱，而试连/落库需要 user
    const { provider, clientId, email } = req.body || {}
    if (!provider || !clientId || !email) throw err('VALIDATION', '缺少必填字段：provider/clientId/email')
    if (!PRESETS[provider]?.oauth) throw err('VALIDATION', '该服务商不支持 OAuth')
    for (const [k, v] of states) if (v.expiresAt < Date.now()) states.delete(k) // 惰性清理过期 state（无定时器）
    const { verifier, challenge } = pkce()
    const state = randomBytes(16).toString('hex')
    states.set(state, { provider, clientId, email, verifier, expiresAt: Date.now() + STATE_TTL })
    res.json({ url: buildAuthUrl(provider, clientId, state, challenge, REDIRECT_URI), state })
  }))

  app.get('/api/oauth/callback', wrap(async (req, res) => {
    const { state, code, error } = req.query
    const s = states.get(state)
    states.delete(state) // 一次性消费
    if (!s || s.expiresAt < Date.now()) throw err('VALIDATION', 'OAuth state 无效或已过期，请重新发起授权')
    if (error || !code) throw err('VALIDATION', '授权被拒绝或缺少 code，请重新发起授权')
    const tok = await exchangeCode(s.provider, s.clientId, code, s.verifier, REDIRECT_URI)
    // 同一邮箱判重：重复授权不再落第二条（浏览器跳转无 toast 通道，静默回首页）
    if (vault.list().some(r => String(r.email).toLowerCase() === String(s.email).toLowerCase())) {
      res.redirect(302, '/#/?entered=1&tab=me'); return
    }
    await trialConnect(serversOf({ provider: s.provider }).imap, { user: s.email, accessToken: tok.access }) // XOAUTH2 试连成功才落库
    const rec = vault.add({ provider: s.provider, email: s.email, kind: 'oauth2', clientId: s.clientId, oauth: { access: tok.access, refresh: tok.refresh, expiresAt: tok.expiresAt } })
    await engine.start(rec.id)
    res.redirect(302, '/#/?entered=1&tab=me')
  }))

  // 服务端内部取全量记录（含 custom 的 servers 明文配置）；对外响应仍只走 vault.list 白名单
  const accountOr404 = id => {
    const rec = vault.full(id)
    if (!rec) throw err('NOT_FOUND', '账户不存在或已解绑')
    return rec
  }
  // thread.id = `${account}:${rootMessageId}`；express 已对 :id 解码一次（id 含 ':' 与 '<>'）
  const threadOr404 = id => {
    const i = id.indexOf(':')
    if (i < 0) throw err('NOT_FOUND', '线程不存在或已被清理')
    const rec = accountOr404(id.slice(0, i))
    const th = buildThreads(engine.rawOf(rec.id), rec.id, rec.email).threads.find(x => x.id === id)
    if (!th) throw err('NOT_FOUND', '线程不存在或已被清理')
    return { rec, th }
  }

  app.get('/api/threads', wrap(async (req, res) => {
    const rec = accountOr404(req.query.account)
    const out = buildThreads(engine.rawOf(rec.id), rec.id, rec.email) // {threads, contacts}
    // 会话分页：游标用上一页最后一条的线程 id（mapper 已按「最后一封时间」倒序，游标即时间序的稳定切片）。
    // 不带 limit 时整量返回——老客户端与 e2e 的契约不变，前端从「加载更多」这一版起才带参
    const limit = intParam(req.query.limit, 0, 0, 200)
    const before = String(req.query.before || '')
    let list = out.threads
    if (before) { const i = list.findIndex(t => t.id === before); list = i < 0 ? [] : list.slice(i + 1) }
    const hasMore = limit > 0 && list.length > limit
    const threads = limit > 0 ? list.slice(0, limit) : list
    res.json({ threads, contacts: out.contacts, hasMore, ...(hasMore ? { nextCursor: threads[threads.length - 1].id } : {}) })
  }))

  // 服务端搜索：先问服务商（覆盖整个邮箱，含 30 天同步窗口之外的信），服务商答不了才回落缓存。
  // source 如实回给前端：cache 意味着「只搜了最近 30 天」，不能让人以为邮箱里真没有
  app.get('/api/search', wrap(async (req, res) => {
    const q = String(req.query.q || '').trim()
    if (!q) throw err('VALIDATION', '请输入搜索关键词')
    const account = String(req.query.account || '')
    const limit = intParam(req.query.limit, 20, 1, 50)
    const offset = intParam(req.query.offset, 0, 0, 5000)
    // 不带 account = 当前范围是「全部邮箱」：逐账号搜再按时间合并
    const ids = account ? [accountOr404(account).id] : vault.list().map(r => r.id)
    const parts = (await Promise.all(ids.map(id => engine.searchMessages(id, { q, limit: offset + limit, offset: 0 })))).filter(p => !p.code)
    if (account && !parts.length) throw err('SYNC_OFF', '该邮箱当前未同步')
    const merged = parts.flatMap(p => p.hits).sort((a, b) => b.ts - a.ts).slice(offset, offset + limit)
    const sources = new Set(parts.map(p => p.source))
    res.json({
      q, hits: merged,
      total: parts.reduce((n, p) => n + p.total, 0),
      hasMore: offset + limit < parts.reduce((n, p) => n + p.total, 0),
      source: sources.size > 1 ? 'mixed' : [...sources][0] || 'cache',
    })
  }))

  // 搜到的信不在本机缓存（窗口外/尚未同步）时按 UID 取回那一封，顺带把整条会话带回可直接打开
  app.get('/api/messages/open', wrap(async (req, res) => {
    const rec = accountOr404(req.query.account)
    const uid = Number(req.query.uid)
    if (!Number.isInteger(uid) || uid < 1) throw err('VALIDATION', '邮件编号无效')
    const out = await engine.pullOne(rec.id, { folder: String(req.query.folder || ''), uid })
    if (out.code) throw err(out.code === 'SYNC_OFF' ? 'SYNC_OFF' : out.code === 'REAUTH_NEEDED' ? 'REAUTH_NEEDED' : 'MESSAGE_NOT_FOUND', out.error || '邮件取回失败')
    res.json({ thread: out.thread })
  }))

  /* ---------- ④-B 删除落到服务商：会话里的「删除」不是本机隐藏，而是搬进邮箱自己的回收站 ----------
     refs 是服务端给出的 {folder,uid} 引用（撤销要用删除回给的 moved，搬完 UID 会变）。
     缺字段是调用方的错 → 400；账户不存在/已停同步 → 404；服务商侧拒绝 → 带原因的 4xx，绝不静默 */
  const accountFromBody = body => {
    const account = String((body && body.account) || '')
    if (!account) throw err('VALIDATION', '请指定邮箱账户')
    return accountOr404(account).id
  }
  const refsFromBody = v => {
    if (!Array.isArray(v)) throw err('VALIDATION', '邮件引用格式不正确')
    if (v.length > 200) throw err('VALIDATION', '单次最多操作 200 封邮件，请分批处理')
    const refs = v.map(r => ({
      account: String((r && r.account) || ''), folder: String((r && r.folder) || ''), uid: Number(r && r.uid),
      ...(r && r.sourceFolder ? { sourceFolder: String(r.sourceFolder) } : {}),
    }))
    if (refs.some(r => !r.folder || !Number.isInteger(r.uid) || r.uid < 1)) throw err('VALIDATION', '邮件引用不完整（需要所在文件夹与邮件编号）')
    if (!refs.length) throw err('VALIDATION', '请先选择要操作的邮件')
    return refs
  }
  // 引擎把服务商侧的失败折成返回值（不抛错）：ACCOUNT_NOT_FOUND 归到 404，REFS_MISSING 归到参数错
  const orFail = out => {
    if (!out || !out.code) return
    const code = out.code === 'ACCOUNT_NOT_FOUND' ? 'NOT_FOUND' : out.code === 'REFS_MISSING' ? 'VALIDATION' : out.code
    throw err(code, out.error || '邮件服务未完成该操作')
  }
  app.post('/api/messages/delete', wrap(async (req, res) => {
    const out = await engine.deleteMessages(accountFromBody(req.body), refsFromBody(req.body && req.body.refs))
    orFail(out)
    res.json(out) // {mode:'trash'|'soft', deleted, moved} —— moved 就是撤销要用的引用
  }))
  app.post('/api/messages/restore', wrap(async (req, res) => {
    const out = await engine.restoreMessages(accountFromBody(req.body), refsFromBody(req.body && req.body.refs))
    orFail(out)
    res.json(out)
  }))
  app.post('/api/messages/purge', wrap(async (req, res) => {
    const out = await engine.purgeMessages(accountFromBody(req.body), refsFromBody(req.body && req.body.refs))
    orFail(out)
    res.json(out)
  }))
  // 回收站清单：服务商回收站 + 只打了删除标记的原件，同一封只算一条；folder=null 表示这家没有回收站
  app.get('/api/trash', wrap(async (req, res) => {
    const out = await engine.trashList(accountOr404(req.query.account).id)
    orFail(out)
    res.json(out)
  }))

  app.get('/api/threads/:id', wrap(async (req, res) => {
    const { th } = threadOr404(req.params.id)
    res.json({ thread: th }) // 会话不在第一页时，前端按 id 单取（搜索结果与「加载更多」都靠它打开）
  }))

  app.get('/api/threads/:id/messages', wrap(async (req, res) => {
    const { th } = threadOr404(req.params.id)
    res.json({ messages: th.messages })
  }))

  app.post('/api/threads/:id/read', wrap(async (req, res) => {
    const { rec, th } = threadOr404(req.params.id)
    // markRead 对非运行账户抛 TypeError：前置守卫 → 404（offline/reauth 均不可 STORE）
    const st = engine.status(rec.id)
    if (st !== 'ready' && st !== 'syncing') throw err('NOT_FOUND', '账户未在同步运行，无法标记已读')
    await engine.markRead(rec.id, th.messages.map(m => m.id))
    res.json({ ok: true })
  }))

  app.post('/api/send', wrap(async (req, res) => {
    const { account, to, cc, subject, body, inReplyTo, references, attachments } = req.body || {}
    const rec = accountOr404(account)
    if (!Array.isArray(to) || !to.length || to.some(x => typeof x !== 'string' || !x.trim())) throw err('VALIDATION', '收件人不能为空')
    // 发附件：先校验体积/数量/文件名再凭 SMTP 发信——超限的信注定被服务商退回，不该拿真连接去试（字节只过内存，不落盘不进日志）
    const att = prepareOutboundAttachments(attachments)
    if (!att.ok) throw err(att.code, att.message, att.hint)
    let auth
    if (rec.kind === 'oauth2') {
      // 同 sync.authFor 模式：临期先刷新；refresh 失效抛 REAUTH_NEEDED 原样透出
      let o = vault.getOAuth(rec.id)
      if (o.expiresAt < Date.now() + 60e3) {
        const t = await refreshToken(rec.provider, vault.getMeta(rec.id).clientId, o.refresh)
        vault.updateOAuth(rec.id, t)
        o = { ...o, ...t }
      }
      auth = { type: 'OAuth2', user: rec.email, accessToken: o.access }
    } else {
      auth = { user: rec.email, pass: vault.getSecret(rec.id) }
    }
    // smtp 参数：预置走 PRESETS，custom 用记录里的明文配置；默认 TLS 校验，绝不 rejectUnauthorized:false
    const transport = nodemailer.createTransport({ ...serversOf(rec).smtp, auth })
    try {
      const info = await transport.sendMail({
        from: rec.email, to, cc: cc || [], subject: subject || '', text: body || '',
        ...(inReplyTo ? { inReplyTo } : {}), ...(references ? { references } : {}), // 回复链透传
        ...(att.attachments.length ? { attachments: att.attachments } : {}), // 无附件时不注入空字段：纯文本信的 MIME 与旧实现一致
      })
      res.json({ messageId: info.messageId })
      engine.syncSent?.(rec.id) // 补拉已发送，新会话立刻在服务端有回显（不阻塞响应，失败只记 sentError）
    } catch {
      // 不透出底层错误文本（服务商回显可能含敏感信息）；凭据不进响应与日志
      throw err('SMTP_FAILED', 'SMTP 发送失败')
    } finally { transport.close() }
  }))

  // 附件按需下载：附件正文不进 state、不落盘，只在请求时按 account/folder/uid/part 从服务商取那一段字节。
  // part 号来自服务端 BODYSTRUCTURE（见 mime.attachmentsOf），uid/folder 由 /api/threads 一并下发
  app.get('/api/attachments', wrap(async (req, res) => {
    const { account, folder, uid, part } = req.query
    const rec = accountOr404(account)
    if (!folder || !/^\d{1,10}$/.test(String(uid)) || !/^(?:\d+(?:\.\d+)*|TEXT|text)$/.test(String(part))) throw err('VALIDATION', '附件参数不完整或格式不正确')
    const f = await engine.attachmentOf(rec.id, { folder: String(folder), uid: Number(uid), part: String(part) })
    if (f.code === 'TOO_LARGE') throw err('ATTACHMENT_TOO_LARGE', `附件超过 ${Math.max(1, Math.round((f.max || 0) / 1048576))}MB 上限`)
    if (f.code === 'NOT_FOUND') throw err('NOT_FOUND', '附件不存在或已被清理')
    if (f.code === 'SYNC_OFF') throw err('SYNC_OFF', '邮件同步未就绪，请稍候重试')
    if (f.code === 'REAUTH_NEEDED') throw err('REAUTH_NEEDED', '授权已过期') // 不回显服务商原文
    if (f.code) throw err('ATTACHMENT_FAILED', '附件下载失败')
    const name = String(f.name || 'attachment')
    // 下载头：attachment + nosniff 防浏览器把邮件附件（HTML/脚本）就地渲染；中文名走 RFC 5987 filename*
    res.setHeader('Content-Type', f.type || 'application/octet-stream')
    res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\x21-\x7e]/g, '_').replace(/["\\]/g, '\'')}"; filename*=UTF-8''${encodeURIComponent(name)}`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.end(f.bytes)
  }))

  // SSE：订阅 engine 事件，res close 即退订；payload 仅账户 id/状态，无凭据字段
  app.get('/api/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders() // 立即发响应头（不发初始注释 chunk，首个 data chunk 即业务事件）
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    const onChanged = account => send('mail-new', { account })
    const onStatus = (account, status) => send('sync-status', { account, status })
    const onReauth = account => send('reauth-needed', { account })
    engine.on('changed', onChanged)
    engine.on('status', onStatus)
    engine.on('reauth', onReauth)
    req.on('close', () => {
      engine.off('changed', onChanged)
      engine.off('status', onStatus)
      engine.off('reauth', onReauth)
    })
  })

  // 微信开放标签跳转小程序所需的 JS-SDK 签名：只回传 appId/timestamp/nonceStr/signature，
  // 服务号 appsecret 与 jsapi_ticket 永不出现在响应里；未配置凭据时 ready:false + 可行动 hint
  app.get('/api/wechat/config', wrap(async (req, res) => res.json(await wx.configFor(String(req.query.url || '')))))

  // RSS 订阅：抓取与解析全在本机服务内完成（浏览器不直连目标站点）。写操作只认 loopback，读操作走通用门禁
  app.get('/api/feeds', wrap(async (req, res) => {
    const subs = feeds.list().map(s => ({ ...s, articles: feeds.articlesOf(s.id) }))
    res.json({ feeds: subs })
  }))
  // 订阅：先抓一次再落库，抓不到就不留半条记录；重复源按地址归一拒订
  app.post('/api/feeds', requireLoopback, wrap(async (req, res) => {
    const url = String((req.body && req.body.url) || '').trim()
    if (!/^https?:\/\/.+\..+/.test(url)) throw err('VALIDATION', '请输入有效的订阅地址')
    if (feeds.list().some(s => s.url.replace(/\/$/, '') === url.replace(/\/$/, ''))) throw err('CONFLICT', '这个源已经订阅过了')
    const sub = feeds.add({ url, name: String((req.body && req.body.name) || '').trim() || undefined, account: String((req.body && req.body.account) || '') })
    const r = await feeds.sync(sub, fetchFeed)
    if (r.error) { feeds.remove(sub.id); throw new RssError(r.error, r.code) }
    res.json({ feed: { ...feeds.get(sub.id), articles: feeds.articlesOf(sub.id) }, added: r.added })
  }))
  app.delete('/api/feeds/:id', requireLoopback, wrap(async (req, res) => {
    const sub = feeds.get(req.params.id)
    if (!sub) throw err('NOT_FOUND', '订阅源不存在')
    feeds.remove(sub.id)
    res.json({ ok: true })
  }))
  // 手动刷新：单源即时抓取（后台每 30min 也会轮询一次全部源）
  app.post('/api/feeds/:id/sync', requireLoopback, wrap(async (req, res) => {
    const sub = feeds.get(req.params.id)
    if (!sub) throw err('NOT_FOUND', '订阅源不存在')
    const r = await feeds.sync(sub, fetchFeed)
    res.json({ added: r.added, error: r.error || '', lastSync: (feeds.get(sub.id) || {}).lastSync || 0 })
  }))
  // 阅读即已读：与「打开会话清未读」同口径
  app.post('/api/feeds/:id/read', wrap(async (req, res) => {
    const sub = feeds.get(req.params.id)
    if (!sub) throw err('NOT_FOUND', '订阅源不存在')
    feeds.markRead(sub.id, String((req.body && req.body.aid) || ''))
    res.json({ ok: true })
  }))

  // 发现页小工具（今日天气 / 汇率换算）：与 RSS 同构——外部接口只由本机服务代理访问。
  // city 走 geocoding 模糊匹配，故只做长度限制（注入由 encodeURIComponent 负责）
  app.get('/api/tools/weather', wrap(async (req, res) => {
    const city = String(req.query.city || '').trim().slice(0, 40)
    if (!city) throw err('VALIDATION', '请填写城市名')
    res.json(await weatherOf(city))
  }))
  app.get('/api/tools/fx', wrap(async (req, res) => res.json(await fxRates())))

// AI（速览 / 写信助手）：与 RSS、小工具同构——模型接口只由本机服务代理访问，浏览器不直连。
// 浏览器直连 Agnes 这类无 CORS 头的端点必挂（实测 Failed to fetch），移动端 WebView 更严格。
// endpoint 限 https 且拒绝内网地址：本机服务可被局域网口令访问，不能变成 SSRF 跳板。
const AI_TIMEOUT = 60_000
const isPrivateHost = host => {
  const h = String(host || '').toLowerCase()
  if (!h || h.includes(':')) return true // 空主机 / IPv6（含 ::1、IPv4-mapped）一律拒
  if (h === 'localhost' || h.endsWith('.localhost')) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(h)) return false // 域名：DNS 解析在本机，公网域名不拦
  const p = h.split('.').map(Number)
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || p[0] === 169 && p[1] === 254
    || p[0] === 172 && p[1] >= 16 && p[1] <= 31 || p[0] === 192 && p[1] === 168
}
// custom（其他邮箱）提交上来的 IMAP/SMTP 配置清洗与校验：仅公网主机、端口 1-65535、secure 布尔
const normEndpoint = (x, what) => {
  const host = String((x && x.host) || '').trim().toLowerCase().replace(/\.$/, '')
  const port = Number.parseInt((x && x.port) || '', 10)
  if (!host || host.length > 200 || !/^[a-z0-9.-]+$/.test(host)) throw err('VALIDATION', `服务器地址格式不正确（${what}）`)
  if (isPrivateHost(host)) throw err('VALIDATION', `服务器地址不能是内网/回环地址（${what}）`)
  if (!(port >= 1 && port <= 65535)) throw err('VALIDATION', `端口必须是 1-65535（${what}）`)
  return { host, port, secure: !!x?.secure }
}
const normalizeServers = body => ({ imap: normEndpoint(body && body.imap, 'IMAP'), smtp: normEndpoint(body && body.smtp, 'SMTP') })
app.post('/api/ai/chat', wrap(async (req, res) => {
  const b = req.body || {}
  const endpoint = String(b.endpoint || '').trim().slice(0, 300)
  let host = ''
  try { const u = new URL(endpoint); if (u.protocol !== 'https:') throw new Error('non-https'); host = u.hostname } catch { throw err('VALIDATION', '接口地址必须是 https:// 开头的外网地址') }
  if (isPrivateHost(host)) throw err('VALIDATION', '接口地址不能是内网/回环地址')
  const apiKey = String(b.apiKey || '').trim()
  if (!apiKey) throw err('VALIDATION', '缺少密钥')
  const messages = Array.isArray(b.messages) ? b.messages.slice(0, 20)
    .filter(m => m && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user', content: String(m.content).slice(0, 8000) })) : []
  if (!messages.length) throw err('VALIDATION', '消息内容为空')
  let resp
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: String(b.model || 'deepseek-chat').slice(0, 80), stream: false, messages }),
      signal: AbortSignal.timeout(AI_TIMEOUT),
    })
  } catch (e) { throw err(e.name === 'TimeoutError' ? 'AI_TIMEOUT' : 'AI_NET', e.message) }
  const data = await resp.json().catch(() => ({}))
  if (!resp.ok) throw err('AI_HTTP', (data && data.error && data.error.message) || `模型接口返回 ${resp.status}`)
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content
  if (!text) throw err('AI_HTTP', '模型接口没有返回内容')
  res.json({ text: String(text) })
}))

  // 京粉（京东联盟）商品查询：密钥只在 loopback 请求体里过手，服务端签名转发 api.jd.com，不落盘不写日志。
  // method 固定 jd.union.open.goods.query；biz 允许前端传关键词/分页（白名单字段），默认销量降序前 20。
  app.post('/api/jd/query', requireLoopback, wrap(async (req, res) => {
    const b = req.body || {}
    const appKey = String(b.appKey || '').trim()
    const secretKey = String(b.secretKey || '').trim()
    if (!appKey || !secretKey) throw err('VALIDATION', '请先填写京粉的 appkey 与 secretkey')
    const siteId = String(b.siteId || '').trim()
    const bizIn = (b.biz && typeof b.biz === 'object') ? b.biz : {}
    const num = (v, d, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : d }
    const biz = {
      ...DEFAULT_BIZ,
      pageIndex: num(bizIn.pageIndex, DEFAULT_BIZ.pageIndex, 1, 99),
      pageSize: num(bizIn.pageSize, DEFAULT_BIZ.pageSize, 1, 50),
      ...(typeof bizIn.keywords === 'string' && bizIn.keywords.trim() ? { keywords: bizIn.keywords.trim().slice(0, 40) } : {}),
    }
    let j
    try { j = await jdQuery({ appKey, secretKey, siteId, biz }) }
      catch (e) { throw err('NETWORK', '京粉接口调用失败：' + e.message, '若为 app_key / 签名类报错请核对凭据与权限；否则检查本机网络后重试') }
    res.json(j)
  }))

  app.use('/api', (req, res) => fail(res, err('NOT_FOUND', '接口不存在'), 404))
  // 中间件错误归一（如 JSON 解析失败）；不打印任何凭据
  app.use((e, req, res, next) => {
    if (e.type === 'entity.parse.failed') return fail(res, err('VALIDATION', '请求体不是合法 JSON'))
    fail(res, e, statusFor(e))
  })
  return app
}