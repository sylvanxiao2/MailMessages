import { createHash, randomBytes } from 'node:crypto'

// 微信 JS-SDK 开放标签（wx-open-launch-weapp）签名：access_token → jsapi_ticket → sha1。
// 凭据只从环境变量读（MAILMSG_WX_APPID / MAILMSG_WX_APPSECRET）；响应与错误信息都不含 secret 与 ticket。
const API = 'https://api.weixin.qq.com/cgi-bin'
const err = (code, message) => Object.assign(new Error(message), { code })
const parseOrigin = value => {
  try {
    const url = new URL(String(value || ''))
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.origin : null
  } catch { return null }
}

export function createWechat({
  fetchImpl = fetch,
  now = () => Date.now(),
  appId = process.env.MAILMSG_WX_APPID || '',
  secret = process.env.MAILMSG_WX_APPSECRET || '',
  allowedOrigins = (process.env.MAILMSG_WX_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
} = {}) {
  const parsedOrigins = allowedOrigins.map(parseOrigin)
  const validOrigins = parsedOrigins.filter(Boolean)
  let cache = { ticket: '', until: 0 }
  let inflight = null // 单飞：并发请求只换一次 ticket，避免触发微信凭据限频
  const configState = () => {
    if (!appId && !secret) return { ready: false, reason: 'NOT_CONFIGURED', hint: '未配置认证服务号：设置 MAILMSG_WX_APPID / MAILMSG_WX_APPSECRET 后重启服务' }
    if (!appId || !secret) return { ready: false, reason: 'INCOMPLETE_CONFIG', hint: 'MAILMSG_WX_APPID 与 MAILMSG_WX_APPSECRET 必须同时配置' }
    return null
  }
  const enabled = () => !configState()
  const getJson = async url => {
    const r = await fetchImpl(url)
    const j = await r.json().catch(() => null)
    if (!j) throw err('WX_BAD_RESPONSE', '微信接口未返回 JSON')
    if (j.errcode) throw err('WX_' + j.errcode, `微信接口错误 ${j.errcode}：${j.errmsg}`) // errmsg 由微信给出，不含凭据
    return j
  }
  const ticketOf = () => {
    if (cache.ticket && cache.until > now()) return Promise.resolve(cache.ticket)
    if (!inflight) inflight = (async () => {
      const t = (await getJson(`${API}/token?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}`)).access_token
      if (!t) throw err('WX_NO_TOKEN', '未取得 access_token')
      const j = await getJson(`${API}/get_jsapi_ticket?access_token=${encodeURIComponent(t)}`)
      cache = { ticket: j.ticket, until: now() + Math.max(0, (j.expires_in || 7200) - 300) * 1000 } // 提前 5min 过期
      return j.ticket
    })().finally(() => { inflight = null })
    return inflight
  }
  // 签名串必须是字母序的 key=value 拼接，url 为不含 # 的当前页面地址（微信官方约定）
  const sign = async url => {
    if (!/^https?:\/\/[^\s#]+/i.test(String(url || ''))) throw err('VALIDATION', 'url 必须是不含 # 的 http(s) 页面地址')
    const jsapi_ticket = await ticketOf()
    const noncestr = randomBytes(8).toString('hex')
    const timestamp = Math.floor(now() / 1000)
    const raw = `jsapi_ticket=${jsapi_ticket}&noncestr=${noncestr}&timestamp=${timestamp}&url=${url}`
    return { nonceStr: noncestr, timestamp, signature: createHash('sha1').update(raw).digest('hex') }
  }
  const preflight = () => {
    const state = configState()
    const base = {
      configured: !!(appId && secret),
      allowlistConfigured: allowedOrigins.length > 0,
      allowedOriginCount: allowedOrigins.length,
    }
    if (state) return { ...base, ...state }
    if (!allowedOrigins.length) return { ...base, ready: false, reason: 'ALLOWLIST_NOT_CONFIGURED', hint: '公网部署前必须设置 MAILMSG_WX_ALLOWED_ORIGINS' }
    if (parsedOrigins.some(origin => !origin)) return { ...base, ready: false, reason: 'INVALID_ALLOWED_ORIGINS', hint: 'MAILMSG_WX_ALLOWED_ORIGINS 只能包含 http(s) 来源，例如 https://h5.example.com' }
    return { ...base, ready: true }
  }
  const configFor = async url => {
    const state = configState()
    if (state) return state
    let page
    try {
      page = new URL(url)
      if (!/^https?:$/.test(page.protocol) || page.username || page.password) throw new Error('invalid')
    } catch {
      return { ready: false, reason: 'VALIDATION', hint: 'url 必须是不含账号信息的 http(s) 页面地址' }
    }
    if (allowedOrigins.length && parsedOrigins.some(origin => !origin)) {
      return { ready: false, reason: 'INVALID_ALLOWED_ORIGINS', hint: 'MAILMSG_WX_ALLOWED_ORIGINS 只能包含 http(s) 来源，例如 https://h5.example.com' }
    }
    if (validOrigins.length && !validOrigins.includes(page.origin)) {
      return { ready: false, reason: 'ORIGIN_NOT_ALLOWED', hint: '当前页面来源未配置在 MAILMSG_WX_ALLOWED_ORIGINS 白名单中' }
    }
    try { return { ready: true, appId, ...(await sign(url)) } }
    catch (e) {
      const known = e.code === 'VALIDATION' || String(e.code || '').startsWith('WX_')
      return { ready: false, reason: e.code || 'SERVER', hint: known ? e.message : '签名服务暂时不可达，请检查到 api.weixin.qq.com 的网络' }
    }
  }
  return { enabled, sign, configFor, preflight }
}
