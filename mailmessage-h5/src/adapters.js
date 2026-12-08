// 三方接入抽象层：发现页「广告 / 游戏 / 小程序」三类内容的 provider 契约与素材映射。
// 默认全部走本地 provider（零网络、demo 视觉逐字不变）；拿到联盟/平台账号后只改配置与 provider，视图不动。
// 契约：provider = { id, label, list(ctx) }，ctx = { state, remote }——本地读 state，远端读已映射的 remote 数组。
// 本模块不 import React 与 store，纯函数可被 node --test 直接单测。

// 合规：广告素材无论来自本地还是联盟，渲染层都必须带此标识，不允许被素材字段覆盖
export const AD_TAG = '广告'

/* ---------- 广告 ---------- */
export const localAds = {
  id: 'local', label: '本地赞助商邮件',
  list: ctx => ctx.scoped,
  dismiss: () => {},
  report: () => {},
}
// cfg = { pid, url, reportUrl, label }：联盟开通代码位后给的三个值；上报走 no-cors GET，失败静默（广告不得影响读信）
export const remoteAds = cfg => ({
  id: 'remote', label: cfg.label || '第三方广告',
  list: ctx => ctx.remote,
  dismiss: ad => report('dislike', ad, cfg),
  report: (event, ad) => report(event, ad, cfg),
})
export function report(event, ad, cfg) {
  const url = cfg && cfg.reportUrl
  if (!url || !ad || !ad.pid) return
  const q = '?e=' + encodeURIComponent(event) + '&pid=' + encodeURIComponent(ad.pid)
  try { fetch(url + q, { mode: 'no-cors' }).catch(() => {}) } catch { /* 断网或被拦截都不影响阅读 */ }
}
// 联盟素材 → 视图模型。缺必要字段即丢弃该条（宁可不展示，也不渲染半截广告）
export function mapRemoteAd(raw) {
  if (!raw || !raw.title || !raw.desc) return null
  return {
    id: 'r-' + (raw.pid || raw.id || raw.title), pid: raw.pid || '', account: null,
    brand: raw.brand || raw.source || '', title: String(raw.title), desc: String(raw.desc),
    cta: raw.cta || raw.button || '查看详情', detail: raw.detail || String(raw.desc),
    grad: raw.color ? `linear-gradient(135deg,${raw.color},var(--primary-deep))` : 'var(--grad-ads)',
    landing: raw.landing || raw.clickUrl || '',
  }
}

/* ---------- 京粉（京东联盟） ---------- */
// jd.union.open.goods.query 商品对象字段做宽容提取；缺标题的条目丢弃。
// 佣金比例可能是小数（0.05）或百分比（5），统一换算成一位小数的百分比数值。
export function mapJdGoods(raw) {
  if (!raw || typeof raw !== 'object') return null
  const s = (...keys) => { for (const k of keys) { const v = raw[k]; if (v != null && String(v).trim()) return String(v).trim() } return '' }
  const title = s('goodsName', 'skuName', 'name', 'goods_name')
  if (!title) return null
  const ci = raw.commissionInfo && typeof raw.commissionInfo === 'object' ? raw.commissionInfo : {}
  const ratioKey = Object.keys(ci).find(k => /ratio|rate/i.test(k))
  const shareRaw = s('shareRatio', 'commissionRate', 'rate') || (ratioKey ? String(ci[ratioKey]) : '')
  const shareNum = Number(shareRaw)
  const share = shareRaw !== '' && Number.isFinite(shareNum) ? Math.round((shareNum <= 1 ? shareNum * 100 : shareNum) * 10) / 10 : ''
  const price = s('price', 'jdPrice', 'zkPrice', 'lowestPrice', 'discountPrice')
  const shop = s('shopName', 'vendorName', 'brandName')
  const desc = [shop, share !== '' ? `佣金 ${share}%` : '', price ? `¥${price}` : ''].filter(Boolean).join(' · ') || title
  return {
    id: 'jd-' + (s('skuId', 'goodsId', 'id', 'wid') || title), pid: '', account: null,
    brand: shop || '京东', title, desc, cta: '去看看 →', detail: desc,
    grad: 'linear-gradient(135deg,#C0272D,#E86A6A)',
    landing: s('materialUrl', 'clickURL', 'promotionUrl', 'couponUrl', 'link'),
  }
}
// 网关响应拆包：result(JSON 字符串，已在服务端解出 resultJson) → data.list / list / result.list
export function extractJdList(j) {
  if (!j || typeof j !== 'object') return []
  const r = j.resultJson && typeof j.resultJson === 'object' ? j.resultJson : j
  for (const path of [r?.data?.list, r?.list, r?.result?.list]) if (Array.isArray(path)) return path
  return []
}

/* ---------- 游戏 ---------- */
export const localGames = {
  id: 'local', label: '内置小游戏',
  list: () => [
    { kind: 'local', play: 'memory', icon: 'stamp', grad: 'var(--grad-memory)', title: '邮票翻翻乐', desc: '16 张盖着邮戳的卡片，翻开找出 8 对相同的邮票。考验记忆力的时候到了。', cta: '开始游戏 →', best: 'mem' },
    { kind: 'local', play: 'reaction', icon: 'bolt', grad: 'var(--grad-reaction)', title: '眼疾手快', desc: '屏幕变绿的一瞬间立刻点击！测测你的反应速度，和邮件投递比一比谁更快。', cta: '开始挑战 →', best: 'react' },
  ],
}
// cfg = { url, label }：游戏盒子/联运平台给的 H5 游戏列表接口
export const remoteGames = cfg => ({ id: 'remote', label: cfg.label || '第三方游戏', list: ctx => ctx.remote })
// 嵌入型游戏：url 必须 https（http 在公网页面被混合内容拦截，联盟侧也普遍强制）
export function mapRemoteGame(raw) {
  if (!raw || !raw.title) return null
  const url = String(raw.url || '')
  // 页面型：游戏商店/详情页不是可运行 HTML，点卡片交给系统浏览器，不塞 iframe
  if (raw.page === true || raw.kind === 'link') {
    if (!/^https?:\/\//i.test(url)) return null
    return {
      kind: 'link', id: 'g-' + (raw.id || raw.title), url, title: String(raw.title),
      desc: raw.desc ? String(raw.desc) : '', icon: raw.icon || '',
      grad: raw.color ? `linear-gradient(135deg,${raw.color},var(--primary-deep))` : 'var(--grad-games)',
      cta: '在浏览器打开 →',
    }
  }
  if (!/^https:\/\//i.test(url)) return null
  return {
    kind: 'embed', id: 'g-' + (raw.id || raw.title), url: String(raw.url), title: String(raw.title),
    desc: raw.desc ? String(raw.desc) : '', icon: raw.icon || '',
    grad: raw.color ? `linear-gradient(135deg,${raw.color},var(--primary-deep))` : 'var(--grad-games)',
    cta: '开始游戏 →', best: 'score',
  }
}
// itch.io 官方 RSS（如 https://itch.io/games/price-free.xml、feed/new.xml）：免 key、公开
// item 字段：plainTitle（干净标题）、imageurl（封面）、link（商店页）、description(CDATA)、pubDate
export function mapItchRssFields(f) {
  f = f || {}
  const link = String(f.link || '').trim()
  const rawTitle = String(f.plainTitle || f.title || '').trim()
  // 标题常带 [DEMO] [Free] [Windows] 之类尾巴，剥掉方括号标签
  const title = rawTitle.replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
  if (!title || !/^https?:\/\//i.test(link)) return null
  const desc = String(f.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return mapRemoteGame({ id: link, title, url: link, page: true, desc, icon: String(f.imageurl || '').trim() })
}
// DOM item 包装：从 <item> 元素取文本字段（浏览器内使用；无 DOM 环境走 fields 纯函数）
export function mapItchRssItem(el) {
  if (!el || !el.querySelector) return null
  const t = n => { const e = el.querySelector(n); return e ? (e.textContent || '').trim() : '' }
  return mapItchRssFields({ plainTitle: t('plainTitle'), title: t('title'), link: t('link'), imageurl: t('imageurl'), description: t('description') })
}
// 平台侧成绩回传协议：{ source:'mailgame', game:<providerId>, score:<有限数字> }，字段不齐或非本协议消息一律忽略
export function parseGameScore(msg, gameId) {
  if (!msg || msg.source !== 'mailgame' || !Number.isFinite(+msg.score)) return null
  if (gameId && msg.game && msg.game !== gameId) return null
  return { game: msg.game || gameId, score: +msg.score }
}

/* ---------- 小程序 ---------- */
export const localMinis = {
  id: 'local', label: '内置工具',
  list: () => [
    { kind: 'internal', view: 'todo', icon: 'todo', grad: 'linear-gradient(135deg,var(--primary),var(--primary-deep))', color: 'var(--on-primary)', title: '邮件待办', desc: '把邮件变成任务 · 按邮箱' },
    { kind: 'internal', view: 'fx', icon: 'fx', grad: 'var(--grad-fx)', color: null, title: '汇率换算', desc: '海淘附件必备 · 通用' },
    { kind: 'internal', view: 'weather', icon: 'weather', grad: 'var(--grad-weather)', color: '#4A2E00', title: '今日天气', desc: '决定要不要徒步 · 通用' },
  ],
}
// cfg = { url, jsConfigUrl, label }：jsConfigUrl 由持有服务号凭据的服务签名，前端绝不含 appsecret
export const remoteMinis = cfg => ({ id: 'remote', label: cfg.label || '微信小程序', list: ctx => ctx.remote })
export function mapRemoteMini(raw) {
  if (!raw || !raw.title || !raw.appId) return null
  return {
    kind: 'weapp', id: 'w-' + raw.appId, appId: String(raw.appId), title: String(raw.title),
    desc: raw.desc ? String(raw.desc) : '', page: raw.page || '', icon: raw.icon || '',
    grad: raw.color ? `linear-gradient(135deg,${raw.color},var(--primary-deep))` : 'var(--grad-tag)', color: null,
    hint: raw.hint || '在微信中打开可直达小程序',
  }
}
// wx-open-launch-weapp 仅在微信内 + JS-SDK 签名就绪时可用；其余环境必须降级，不能留个按不动的按钮
export const isWeChat = ua => /MicroMessenger/i.test(String(ua || ''))
export const weappUsable = cfg => !!(cfg && cfg.ready && cfg.appId)
// 开放标签 path 约定：正式版要求以 .html 结尾，空值即小程序首页
export const weappPath = m => (m.page ? (/\.html$/.test(m.page) ? m.page : m.page + '.html') : '')
// 模板内容跑在独立 webview 层：CSS 变量与外部样式都不生效，只能用内联样式；
// 素材字段来自远端 JSON，进模板前必须转义（这里是 HTML 字符串拼接，不做转义即 XSS）
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
export const weappTemplate = m => {
  const css = '.mm{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;box-sizing:border-box;padding:8px;border-radius:14px;background:#fff;font-family:-apple-system,Helvetica,sans-serif;color:#202B24}'
  return `<style>${css}</style><div class="mm"><div style="font-size:14px;font-weight:600">${esc(m.title)}</div><div style="font-size:11px;color:#8A8A8E;margin-top:4px">${esc(m.desc)}</div></div>`
}
