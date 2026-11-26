// 服务端搜索的纯函数层：命中判定、片段裁剪、命中记录成形。
// 不碰 IMAP——同一套口径既服务已同步缓存，也服务服务商 SEARCH 回来的信头记录
export const TERMS_MAX = 8 // 再多词只是把信挤掉，不是把结果变准
export const SNIPPET_LEN = 90

export const terms = q => String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, TERMS_MAX)

// 搜索域：主题、正文、收发件人（名与地址）、附件文件名。服务商的 TEXT 还含其它信头，
// 缓存这一侧只能比这些——所以缓存搜的结果不会多于 IMAP 搜，只会不超出已同步范围
export const haystack = m => [
  m.subject, m.text || '',
  m.from && m.from.address, m.from && m.from.name,
  ...(m.to || []).map(a => a && a.address), ...(m.to || []).map(a => a && a.name),
  ...(m.cc || []).map(a => a && a.address),
  ...(m.attachments || []).map(a => a && a.name),
].filter(Boolean).join('\n').toLowerCase()

export const matches = (m, ts) => ts.length > 0 && ts.every(t => haystack(m).includes(t))

export function snippet(m, ts) {
  const body = String(m.text || '').replace(/\s+/g, ' ').trim()
  if (!body) return ''
  const low = body.toLowerCase()
  const at = ts.map(t => low.indexOf(t)).filter(i => i >= 0).sort((a, b) => a - b)[0]
  if (at === undefined) return body.slice(0, SNIPPET_LEN) + (body.length > SNIPPET_LEN ? '…' : '')
  const from = Math.max(0, at - 24)
  return (from > 0 ? '…' : '') + body.slice(from, from + SNIPPET_LEN) + (from + SNIPPET_LEN < body.length ? '…' : '')
}

const addrs = list => (list || []).map(a => ({ address: String((a && a.address) || '').toLowerCase(), name: (a && a.name) || '' }))

// IMAP 命中只取了信头（不为了摘要把整封重传），因此 text 为空 → snippet 为空，前端按「仅信头」呈现
export const hitOf = (m, account, ts = terms(m.subject)) => ({
  messageId: m.messageId, uid: m.uid, folder: m.folder, account,
  from: String((m.from && m.from.address) || '').toLowerCase(), fromName: (m.from && m.from.name) || '',
  to: addrs(m.to), cc: addrs(m.cc),
  subject: m.subject || '', ts: Number(m.date) || 0,
  seen: (m.flags || []).includes('\\Seen'),
  hasAttachments: !!(m.attachments || []).length,
  synced: m.synced !== false, // 假即「不在最近 30 天同步范围」，点开要按 UID 回取
  snippet: snippet(m, ts),
})

export function cacheSearch(raws, account, q, { limit = 20, offset = 0 } = {}) {
  const ts = terms(q)
  const byId = new Map(), withoutId = []
  for (const m of raws || []) {
    if (!m.messageId) { withoutId.push(m); continue }
    const prev = byId.get(m.messageId)
    if (!prev || (prev.folder !== 'INBOX' && m.folder === 'INBOX')) byId.set(m.messageId, m)
  }
  const hits = [...byId.values(), ...withoutId].filter(m => matches(m, ts)).sort((a, b) => (b.date || 0) - (a.date || 0))
  return { hits: hits.slice(offset, offset + limit).map(m => hitOf(m, account, ts)), total: hits.length }
}
