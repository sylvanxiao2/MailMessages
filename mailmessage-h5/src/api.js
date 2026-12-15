/* 后端 API 客户端：fetch 封装 + 错误归一透传 hint + SSE 退避重连 + 模式读写。
   错误形状 {code,message,hint}，code ∈ AUTH_FAILED|NETWORK|SMTP_FAILED|REAUTH_NEEDED|VALIDATION|NOT_FOUND|SERVER
   远程门禁另有一组：AUTH_REQUIRED|AUTH_NOT_CONFIGURED|AUTH_LOCKED|LOGIN_FAILED */

import { isGateError } from './gate.js'

const DEFAULT_BASE = '/api'
// 手机端（Capacitor）连电脑本机服务：服务地址与会话 token 由「连接电脑」页写入 localStorage。
// PC / 浏览器里这两项为空，仍走同源相对路径 + cookie 会话，行为与原来完全一致。
const SVC_KEY = 'mailmessage-svc'
const TOKEN_KEY = 'mailmessage-token'
export function getSvc() {
  try { return String(localStorage.getItem(SVC_KEY) || '').replace(/\/+$/, '') } catch (e) { return '' }
}
export function setSvc(v) {
  try { v ? localStorage.setItem(SVC_KEY, String(v).replace(/\/+$/, '')) : localStorage.removeItem(SVC_KEY) } catch (e) { /* 隐私模式等 */ }
}
export function getToken() {
  try { return String(localStorage.getItem(TOKEN_KEY) || '') } catch (e) { return '' }
}
export function setToken(t) {
  try { t ? localStorage.setItem(TOKEN_KEY, String(t)) : localStorage.removeItem(TOKEN_KEY) } catch (e) { /* 隐私模式等 */ }
}
// 跨源时服务地址是主机根（如 http://192.168.40.122:8788），接口统一在 /api 下；
// 各调用点传的是 '/accounts' 这种不含 /api 的路径，所以这里补上前缀
const baseOf = () => (getSvc() ? getSvc() + '/api' : DEFAULT_BASE)
const isCross = () => /^https?:\/\//i.test(baseOf())
const authHeaders = () => { const t = getToken(); return t ? { Authorization: `Bearer ${t}` } : {} }
// 提示里的端口跟着页面来源走：默认 8787，改过 PORT 或从局域网访问时别指到一个没服务的地址
const SVC_ADDR = location.port ? '127.0.0.1:' + location.port : '127.0.0.1:8787'
const NET_ERR = () => ({ code: 'NETWORK', message: '无法连接邮件服务', hint: getSvc() ? `请确认电脑已打开邮信并允许手机连接，且手机与电脑在同一局域网（${getSvc()}）` : '请确认后端服务已启动（' + SVC_ADDR + '）后重试' })

// 会话失效不能让每个调用点各自判断 401：store 注册一个回调，请求层负责识别并上报一次
let gateHandler = null
export function onGate(cb) { gateHandler = cb }

function handle(res, data, fallback) {
  if (res.ok) return data
  const err = {
    code: (data && data.code) || 'SERVER',
    message: (data && data.message) || `${fallback}（HTTP ${res.status}）`,
    hint: (data && data.hint) || '请稍后重试',
  }
  // 登录表单自己的 LOGIN_FAILED 不走这里（那是「敲错了」而非「会话没了」），分类口径见 gate.js
  if (isGateError(err.code) && gateHandler) gateHandler(err)
  throw err
}

export async function req(path, { method = 'GET', body, signal } = {}) {
  let res
  try {
    res = await fetch(baseOf() + path, {
      method,
      // 跨源（手机连电脑）不带 cookie：会话走 Authorization 头；同源（PC）仍是 cookie
      credentials: isCross() ? 'omit' : 'same-origin',
      headers: Object.assign(body !== undefined ? { 'Content-Type': 'application/json' } : {}, authHeaders()),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch (e) {
    throw NET_ERR()
  }
  let data = null
  try { data = await res.json() } catch (e) { /* 非 JSON 响应 */ }
  return handle(res, data, '请求失败')
}

/** 附件按需取字节：服务端不落盘、按 account/folder/uid/part 现取现发。
    非 200 与 req() 同形归一（413 超限 / 404 已清理 / SYNC_OFF 未就绪都带 hint）。 */
export async function fetchAttachment({ account, folder, uid, part } = {}) {
  const q = new URLSearchParams({ account: String(account), folder: String(folder), uid: String(uid), part: String(part) })
  let res
  try {
    res = await fetch(baseOf() + '/attachments?' + q, { credentials: isCross() ? 'omit' : 'same-origin', headers: authHeaders() })
  } catch (e) {
    throw NET_ERR()
  }
  let data = null
  if (!res.ok) {
    try { data = await res.json() } catch (e) { /* 非 JSON 响应 */ }
    return handle(res, data, '附件下载失败')
  }
  return await res.blob()
}

/** SSE 订阅：mail-new / sync-status / reauth-needed；onerror 关闭后 1s×2 退避重连（上限 30s）。
    onOpen 在每次连接建立成功时回调——未连接期间的事件服务端不会补发，靠它对齐当前状态。返回 closeFn。
    onGateError 在每次断流时回调：EventSource 读不到状态码，只能靠重问一次门禁分辨「会话没了」还是「网络抖了」。 */
export function events({ onMail, onStatus, onReauth, onOpen, onGateError } = {}) {
  let es = null, timer = null, delay = 1000, closed = false, frozen = false
  const bind = (name, fn) => es.addEventListener(name, e => { try { fn && fn(JSON.parse(e.data)) } catch (err) { /* 忽略坏 payload */ } })
  const connect = () => {
    if (closed || frozen) return
    // EventSource 不能自定义头：跨源时把同一会话 token 放 query（服务端与 Bearer 走同一验证）
    const url = baseOf() + '/events' + (isCross() && getToken() ? '?token=' + encodeURIComponent(getToken()) : '')
    es = new EventSource(url)
    bind('mail-new', onMail)
    bind('sync-status', onStatus)
    bind('reauth-needed', onReauth)
    es.onopen = () => { delay = 1000; try { onOpen && onOpen() } catch { /* 补拉失败等下一个事件 */ } }
    es.onerror = () => {
      es.close()
      if (closed) return
      try { onGateError && onGateError() } catch { /* 门禁复核失败不影响重连 */ }
      timer = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    }
  }
  connect()
  /* 整页离开时若文档进了 back/forward cache（浏览器留整份页面以便回退），它那条 EventSource 还挂着：
     同源一共 6 条连接，缓存页占掉一条、里面还在收事件改状态，可见页的请求就排队到超时。
     冻结即断、恢复再连——恢复后 onOpen 的补拉顺带把缓存期间漏掉的事件对齐。 */
  const onHide = ev => {
    if (!ev.persisted || closed || frozen) return
    frozen = true; clearTimeout(timer)
    if (es) { es.close(); es = null }
  }
  const onShow = () => { if (!frozen || closed) return; frozen = false; connect() }
  addEventListener('pagehide', onHide)
  addEventListener('pageshow', onShow)
  return () => {
    closed = true; clearTimeout(timer); if (es) es.close()
    removeEventListener('pagehide', onHide); removeEventListener('pageshow', onShow)
  }
}

const MODE_KEY = 'mailmessage-mode'
export function getMode() {
  try { return localStorage.getItem(MODE_KEY) === 'live' ? 'live' : 'demo' } catch (e) { return 'demo' }
}
export function setMode(m) {
  try { localStorage.setItem(MODE_KEY, m === 'live' ? 'live' : 'demo') } catch (e) { /* 隐私模式等 */ }
}