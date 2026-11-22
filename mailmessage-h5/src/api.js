/* 后端 API 客户端：fetch 封装 + 错误归一透传 hint + SSE 退避重连 + 模式读写。
   错误形状 {code,message,hint}，code ∈ AUTH_FAILED|NETWORK|SMTP_FAILED|REAUTH_NEEDED|VALIDATION|NOT_FOUND|SERVER */

const BASE = '/api'

export async function req(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (e) {
    throw { code: 'NETWORK', message: '无法连接本地邮件服务', hint: '请确认后端服务已启动（127.0.0.1:8787）后重试' }
  }
  let data = null
  try { data = await res.json() } catch (e) { /* 非 JSON 响应 */ }
  if (!res.ok) {
    throw {
      code: (data && data.code) || 'SERVER',
      message: (data && data.message) || `请求失败（HTTP ${res.status}）`,
      hint: (data && data.hint) || '请稍后重试',
    }
  }
  return data
}

/** 附件按需取字节：服务端不落盘、按 account/folder/uid/part 现取现发。
    非 200 与 req() 同形归一（413 超限 / 404 已清理 / SYNC_OFF 未就绪都带 hint）。 */
export async function fetchAttachment({ account, folder, uid, part } = {}) {
  const q = new URLSearchParams({ account: String(account), folder: String(folder), uid: String(uid), part: String(part) })
  let res
  try {
    res = await fetch(BASE + '/attachments?' + q)
  } catch (e) {
    throw { code: 'NETWORK', message: '无法连接本地邮件服务', hint: '请确认后端服务已启动（127.0.0.1:8787）后重试' }
  }
  if (!res.ok) {
    let data = null
    try { data = await res.json() } catch (e) { /* 非 JSON 响应 */ }
    throw {
      code: (data && data.code) || 'SERVER',
      message: (data && data.message) || `附件下载失败（HTTP ${res.status}）`,
      hint: (data && data.hint) || '请稍后重试',
    }
  }
  return await res.blob()
}

/** SSE 订阅：mail-new / sync-status / reauth-needed；onerror 关闭后 1s×2 退避重连（上限 30s）。
    onOpen 在每次连接建立成功时回调——未连接期间的事件服务端不会补发，靠它对齐当前状态。返回 closeFn。 */
export function events({ onMail, onStatus, onReauth, onOpen } = {}) {
  let es = null, timer = null, delay = 1000, closed = false
  const bind = (name, fn) => es.addEventListener(name, e => { try { fn && fn(JSON.parse(e.data)) } catch (err) { /* 忽略坏 payload */ } })
  const connect = () => {
    if (closed) return
    es = new EventSource(BASE + '/events')
    bind('mail-new', onMail)
    bind('sync-status', onStatus)
    bind('reauth-needed', onReauth)
    es.onopen = () => { delay = 1000; try { onOpen && onOpen() } catch { /* 补拉失败等下一个事件 */ } }
    es.onerror = () => {
      es.close()
      if (closed) return
      timer = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    }
  }
  connect()
  return () => { closed = true; clearTimeout(timer); if (es) es.close() }
}

const MODE_KEY = 'mailmessage-mode'
export function getMode() {
  try { return localStorage.getItem(MODE_KEY) === 'live' ? 'live' : 'demo' } catch (e) { return 'demo' }
}
export function setMode(m) {
  try { localStorage.setItem(MODE_KEY, m === 'live' ? 'live' : 'demo') } catch (e) { /* 隐私模式等 */ }
}