import { createHash, randomBytes } from 'node:crypto'

// 微信 JS-SDK 开放标签（wx-open-launch-weapp）签名：access_token → jsapi_ticket → sha1。
// 凭据只从环境变量读（MAILMSG_WX_APPID / MAILMSG_WX_APPSECRET）；响应与错误信息都不含 secret 与 ticket。
const API = 'https://api.weixin.qq.com/cgi-bin'
const err = (code, message) => Object.assign(new Error(message), { code })

export function createWechat({
  fetchImpl = fetch,
  now = () => Date.now(),
  appId = process.env.MAILMSG_WX_APPID || '',
  secret = process.env.MAILMSG_WX_APPSECRET || '',
} = {}) {
  let cache = { ticket: '', until: 0 }
  let inflight = null // 单飞：并发请求只换一次 ticket，避免触发微信凭据限频
  const enabled = () => !!(appId && secret)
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
  const configFor = async url => {
    if (!enabled()) return { ready: false, reason: 'NOT_CONFIGURED', hint: '未配置认证服务号：设置 MAILMSG_WX_APPID / MAILMSG_WX_APPSECRET 后重启服务' }
    try { return { ready: true, appId, ...(await sign(url)) } }
    catch (e) {
      const known = e.code === 'VALIDATION' || String(e.code || '').startsWith('WX_')
      return { ready: false, reason: e.code || 'SERVER', hint: known ? e.message : '签名服务暂时不可达，请检查到 api.weixin.qq.com 的网络' }
    }
  }
  return { enabled, sign, configFor }
}
