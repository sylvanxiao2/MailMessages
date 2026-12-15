/* RSS/Atom 订阅源抓取与解析（零依赖）。
   设计约束：只抓用户显式订阅的公开源；15s 超时、2MiB 体积上限；本机服务代理抓取，
   浏览器不直连目标站点（绕开 CORS 同时避免把阅读行为经第三方统计回浏览器指纹）。 */
const UA = 'MailMessage-Local/0.2 (+private mail client)'
const TIMEOUT = 15_000
const MAX_BYTES = 2 * 1024 * 1024

export class RssError extends Error {
  constructor(message, code) { super(message); this.code = code || 'RSS_FAILED' }
}

const decodeEntities = s => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)) } catch { return '' } })
  .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(+d) } catch { return '' } })
  .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&amp;/gi, '&')

/* 先还原实体再剥标签：不少源把 HTML 以 &lt;p&gt;&lt;a… 形式双重转义，
    先剥会留下 "<a href=…" 残骸；统一按「description 是 HTML/纯文本」口径处理 */ 
const stripHtml = s => {
  const decoded = decodeEntities(String(s || ''))
  return decoded.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}
// CDATA 剥壳；取闭开标签之间的原始文本（允许带命名空间前缀，如 content:encoded）
const tagOf = (block, name) => {
  const m = String(block).match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i'))
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : ''
}
const firstTag = (block, names) => { for (const n of names) { const v = tagOf(block, n); if (v) return v } return '' }

/** 条目归一化：title / link / guid / 摘要 / 时间戳；link 缺失的条目丢弃（没有原文的订阅毫无意义） */
function mapItem(block, atom) {
  let title = stripHtml(firstTag(block, ['title']))
  let link = atom
    ? ((String(block).matchAll(/<link[^>]+href=["']([^"']+)["']/gi)).map(m => m[1]).find(h => /^https?:\/\//i.test(h))) || ''
    : stripHtml(tagOf(block, 'link'))
  const descRaw = firstTag(block, atom ? ['summary', 'content', 'description'] : ['description', 'content:encoded', 'summary'])
  let summary = stripHtml(descRaw)
  const guid = stripHtml(firstTag(block, atom ? ['id'] : ['guid'])) || link
  const dateStr = firstTag(block, atom ? ['published', 'updated'] : ['pubDate', 'dc:date'])
  const ts = Date.parse(dateStr) || 0
  if (!title && summary) title = summary.slice(0, 60)
  if (!/^https?:\/\//i.test(link)) return null // atom 里 link 可能是相对路径或缺失：宁缺毋滥
  return { id: guid, title: title || '(无标题)', link, summary: summary.slice(0, 600), ts }
}

/** 解析 XML 文本为 { title, desc, items[] }。RSS 2.0 / Atom / RDF(RSS 1.0) 通吃。 */
export function parseFeed(xml, baseUrl) {
  const src = String(xml).trim()
  if (!src) throw new RssError('订阅源内容为空')
  const isAtom = /<feed[\s>]/i.test(src) && !/<rss[\s>]/i.test(src)
  const isRdf = /<rdf:RDF[\s>]/i.test(src)
  const channel = isAtom
    ? (src.match(/<feed[\s\S]*?<\/feed>/i) || [''])[0]
    : (src.match(/<channel[\s\S]*?<\/channel>/i) || [''])[0]
  const feedTitle = stripHtml(firstTag(channel || src, ['title'])) || (baseUrl ? new URL(baseUrl).host : '')
  const feedDesc = stripHtml(firstTag(channel || src, ['subtitle', 'description', 'tagline']))
  const blocks = isAtom ? [...src.matchAll(/<entry[\s\S]*?<\/entry>/gi)].map(m => m[0])
    : isRdf ? [...src.matchAll(/<item[\s\S]*?<\/item>/gi)].map(m => m[0]) // RDF 的 item 在 channel 外，全文扫
      : [...src.matchAll(/<item[\s\S]*?<\/item>/gi)].map(m => m[0])
  const seen = new Set(), items = []
  for (const b of blocks) {
    const it = mapItem(b, isAtom)
    if (!it || !it.id || seen.has(it.id)) continue
    seen.add(it.id); items.push(it)
  }
  if (!items.length) throw new RssError('该地址不是有效的 RSS/Atom 订阅源（未解析到任何条目）')
  items.sort((a, b) => b.ts - a.ts)
  return { title: feedTitle, desc: feedDesc, items }
}

/** 抓取远端并解析；网络层错误统一抛 RssError('NETWORK')，解析失败抛 RssError('PARSE') */
export async function fetchFeed(url) {
  let res
  try {
    res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      signal: AbortSignal.timeout(TIMEOUT),
      redirect: 'follow',
    })
  } catch (e) { throw new RssError(`无法连接该地址：${e.name === 'TimeoutError' ? '请求超时（15s）' : e.message}`, 'NETWORK') }
  if (!res.ok) throw new RssError(`该地址返回 HTTP ${res.status}，不是可读取的订阅源`, 'HTTP')
  const len = Number(res.headers.get('content-length') || 0)
  if (len > MAX_BYTES) throw new RssError('订阅源体积过大（超过 2MB），已放弃抓取')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.byteLength > MAX_BYTES) throw new RssError('订阅源体积过大（超过 2MB），已放弃抓取')
  const ct = String(res.headers.get('content-type') || '').toLowerCase()
  let text
  const charset = (ct.match(/charset=["']?([\w-]+)/i) || [])[1]
  if (charset && !/utf-?8/i.test(charset)) {
    try { text = new TextDecoder(charset.toLowerCase()).decode(buf) } catch { text = buf.toString('utf8') }
  } else text = buf.toString('utf8')
  // 声明了非 XML 类型基本就是网页而非订阅源；交给 parseFeed 再判一次条目，双保险
  if (/text\/html/i.test(ct)) throw new RssError('该地址返回的是网页而不是订阅源，请填写 feed 地址（通常以 /feed 或 .xml 结尾）', 'HTML')
  try { return parseFeed(text, url) } catch (e) { if (e instanceof RssError) throw e; throw new RssError('订阅源内容解析失败：' + e.message, 'PARSE') }
}
