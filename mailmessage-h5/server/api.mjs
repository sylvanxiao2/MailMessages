import express from 'express'
import { randomBytes } from 'node:crypto'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import * as vault from './vault.mjs'
import { PRESETS, assertKind, pkce, buildAuthUrl, exchangeCode, refreshToken } from './providers.mjs'
import { buildThreads } from './mapper.mjs'
import { createWechat } from './wechat.mjs'

// OAuth redirect_uri 固定 8787：PORT env 可改监听端口，但服务商侧登记的回调地址不变，
// 改 PORT 后 OAuth 回调将失效（spec §2.1；入口 index.mjs 同步提示）
const REDIRECT_URI = 'http://127.0.0.1:8787/api/oauth/callback'
const STATE_TTL = 10 * 60e3 // state 内存存 10min TTL

const HINTS = {
  AUTH_FAILED: '请确认已开通 IMAP/SMTP 并使用授权码（非登录密码）；Gmail 需应用专用密码或 OAuth',
  NETWORK: '检查网络后重试；国内连接 Gmail 可能需要代理',
  SMTP_FAILED: '发送失败，草稿已保留，可重试',
  REAUTH_NEEDED: '授权已过期，请在绑定页重新授权',
  NOT_FOUND: '账户不存在或已解绑，请重新绑定',
  ATTACHMENT_TOO_LARGE: '附件过大，请在邮箱网页端下载',
  ATTACHMENT_FAILED: '附件下载失败，请确认邮箱同步在线后重试',
  SYNC_OFF: '邮件同步未就绪，请稍候或在「我 → 绑定邮箱」重连',
  NOT_LOOPBACK: '绑定邮箱请在运行本服务的电脑上打开 http://127.0.0.1:8787 完成；局域网里的手机只用来看信与回信',
}
// brief Step 3 错误归一 helper；VALIDATION 的 hint 按 message（brief HINTS 表：VALIDATION→按 message）
// 未归一（无 code）的意外错误只回固定文本：底层 message 可能带绝对路径或库内部信息，不进响应
const fail = (res, e, st = 400) => res.status(st).json({ code: e.code || 'SERVER', message: e.code ? e.message : '服务内部错误，请稍后重试', hint: e.code === 'VALIDATION' ? e.message : HINTS[e.code] || '请稍后重试' })
const statusFor = e => e.code === 'NOT_FOUND' ? 404 : e.code === 'ATTACHMENT_TOO_LARGE' ? 413
  : e.code === 'NOT_LOOPBACK' ? 403 : (!e.code || e.code === 'SERVER') ? 500 : 400
/** 请求是否到达本机回环地址：IPv4 127/8、IPv6 ::1、以及双栈下的 IPv4-mapped ::ffff:127.x
    地址取不到（undefined）按「非本机」处理——凭据红线宁可拒绝也不放行未知来源 */
export const isLoopbackAddr = addr => /^(127\.|::1$|::ffff:127\.)/.test(String(addr || ''))
const err = (code, message) => Object.assign(new Error(message), { code })
// express4 不自动捕获 async 异常：统一包一层走错误归一
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(e => fail(res, e, statusFor(e)))

// 绑定/OAuth 试连：IMAP login+logout 成功才通过；错误归一 AUTH_FAILED / NETWORK（10s 连接超时）
async function trialConnect(provider, auth) {
  const client = new ImapFlow({ ...PRESETS[provider].imap, auth, connectionTimeout: 10_000, logger: false })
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
  // CORS：仅放行 loopback http 源（spec §2），其余源不设 ACAO
  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  app.use(express.json())
  // 凭据红线：绑定类接口只认从 loopback 进来的请求。放开局域网监听（MAILMSG_BIND）是为了让手机
  // 看信/回信，授权码与 OAuth 发起仍不得经局域网明文 HTTP 上本机；拒绝在试连与落库之前
  const requireLoopback = (req, res, next) => isLoopback(req) ? next()
    : fail(res, err('NOT_LOOPBACK', '绑定邮箱只能在运行本服务的电脑上发起'), 403)

  // mock 标志仅供绑定页决定是否展示 Mock 预设；不暴露任何凭据信息
  app.get('/api/health', (req, res) => res.json({ ok: true, mode: 'live', version: '0.1.0', mock: process.env.MAILMSG_MOCK === '1' }))

  // 列表：vault.list() 白名单形状 + 运行状态，无任何凭据字段
  app.get('/api/accounts', (req, res) => res.json(vault.list().map(r => ({ ...r, status: engine.status(r.id), error: engine.errorOf(r.id) }))))

  app.post('/api/accounts', requireLoopback, wrap(async (req, res) => {
    const { provider, email, kind, secret } = req.body || {}
    if (!provider || !email || !kind || !secret) throw err('VALIDATION', '缺少必填字段：provider/email/kind/secret')
    if (kind === 'oauth2') throw err('VALIDATION', 'oauth2 请通过 /api/oauth/start 授权绑定')
    assertKind(provider, kind) // mock 门禁在调用时读 MAILMSG_MOCK
    await trialConnect(provider, { user: email, pass: secret }) // 先试连成功才落库
    const rec = vault.add({ provider, email, kind, secret })
    await engine.start(rec.id)
    // 凭据红线：vault.add 返回含密文的全量记录，响应只出 list 白名单形状，绝不直出 rec
    res.status(201).json({ id: rec.id, provider: rec.provider, email: rec.email, kind: rec.kind, createdAt: rec.createdAt })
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
    await trialConnect(s.provider, { user: s.email, accessToken: tok.access }) // XOAUTH2 试连成功才落库
    const rec = vault.add({ provider: s.provider, email: s.email, kind: 'oauth2', clientId: s.clientId, oauth: { access: tok.access, refresh: tok.refresh, expiresAt: tok.expiresAt } })
    await engine.start(rec.id)
    res.redirect(302, '/#/?entered=1&tab=me')
  }))

  const accountOr404 = id => {
    const rec = vault.list().find(r => r.id === id)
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
    res.json(buildThreads(engine.rawOf(rec.id), rec.id, rec.email)) // {threads, contacts}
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
    const { account, to, cc, subject, body, inReplyTo, references } = req.body || {}
    const rec = accountOr404(account)
    if (!Array.isArray(to) || !to.length || to.some(x => typeof x !== 'string' || !x.trim())) throw err('VALIDATION', '收件人不能为空')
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
    // preset smtp：qq/163 465 secure、outlook 587 STARTTLS；默认 TLS 校验，绝不 rejectUnauthorized:false
    const transport = nodemailer.createTransport({ ...PRESETS[rec.provider].smtp, auth })
    try {
      const info = await transport.sendMail({
        from: rec.email, to, cc: cc || [], subject: subject || '', text: body || '',
        ...(inReplyTo ? { inReplyTo } : {}), ...(references ? { references } : {}), // 回复链透传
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

  app.use('/api', (req, res) => fail(res, err('NOT_FOUND', '接口不存在'), 404))
  // 中间件错误归一（如 JSON 解析失败）；不打印任何凭据
  app.use((e, req, res, next) => {
    if (e.type === 'entity.parse.failed') return fail(res, err('VALIDATION', '请求体不是合法 JSON'))
    fail(res, e, statusFor(e))
  })
  return app
}