import { convert } from 'html-to-text'
export const normSubject = s => String(s || '').replace(/^(re|fwd|fw|答复|转发)\s*[:：]\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase()
const addr = a => (a || []).map(x => x.address.toLowerCase())
// 附件体积给人看的单位（demo 种子用 '236 KB' 这类字符串，live 侧同样口径格式化，视图无需分支）
export const fmtSize = b => {
  const n = Number(b)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`
}
// uid/folder/part 是下载寻址三要素（GET /api/attachments），part 缺失即本地解析出来的历史条目：只展示不下载
const att = list => (list || []).map(a => ({ name: a.name, size: typeof a.size === 'number' ? fmtSize(a.size) : String(a.size || ''), ...(a.type ? { type: a.type } : {}), ...(a.part ? { part: a.part } : {}) }))
export function buildThreads(rawMsgs, account, ownEmail) {
  const own = ownEmail.toLowerCase()
  const parent = new Map(), byId = new Map()
  const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x }
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
  for (const m of rawMsgs) {
    const prev = byId.get(m.messageId)
    if (!prev || (prev.folder !== 'INBOX' && m.folder === 'INBOX')) byId.set(m.messageId, m)
  }
  const uniqueMsgs = [...byId.values()]
  for (const m of uniqueMsgs) parent.set(m.messageId, m.messageId)
  for (const m of uniqueMsgs) {
    const up = m.inReplyTo || (m.references || []).slice(-1)[0]
    if (up && byId.has(up)) union(m.messageId, up)
  }
  // 无引用链的邮件再按「会话键」合并：主题首个【】/[] 前缀相同即同类通知（如【腾讯云】系列），
  // 避免同一发件人的逐条通知各占一行；无方括号前缀时退回完整归一化主题（原行为）。
  const subjKey = s => {
    const ns = normSubject(s)
    if (!ns) return ''
    const pref = (String(s || '').match(/^\s*([【\[][^】\]]{1,20}[】\]])/) || [])[1]
    return (pref ? pref : ns).toLowerCase()
  }
  const subjRoot = new Map()
  for (const m of uniqueMsgs) {
    if (m.inReplyTo || (m.references || []).length) continue
    const k = subjKey(m.subject)
    if (!k) continue
    if (subjRoot.has(k)) union(m.messageId, subjRoot.get(k)); else subjRoot.set(k, m.messageId)
  }
  const groups = new Map()
  for (const m of uniqueMsgs) {
    const r = find(m.messageId)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r).push(m)
  }
  const threads = [], contacts = new Map()
  for (const msgs of groups.values()) {
    msgs.sort((a, b) => a.date - b.date)
    const parts = new Set()
    for (const m of msgs) for (const a of [...addr(m.from ? [m.from] : []), ...addr(m.to), ...addr(m.cc)]) if (a !== own) parts.add(a)
    for (const m of msgs) if (m.from && m.from.address.toLowerCase() !== own && !contacts.has(m.from.address)) contacts.set(m.from.address, { address: m.from.address, name: m.from.name || m.from.address.split('@')[0], saved: false })
    const list = parts.size ? [...parts] : [own]
    threads.push({
      id: `${account}:${msgs[0].messageId}`, account,
      type: list.length === 1 ? 'single' : 'group',
      ...(list.length === 1 ? { peer: list[0] } : { members: list, name: normSubject(msgs[0].subject) || '群聊' }),
      unread: msgs.filter(m => !m.flags.includes('\\Seen')).length,
      messages: msgs.map(m => {
        const copies = rawMsgs.filter(x => x.messageId === m.messageId && (x.folder !== m.folder || x.uid !== m.uid)).map(x => ({ folder: x.folder, uid: x.uid }))
        return { id: m.messageId, from: m.from.address.toLowerCase(), fromName: m.from.name, to: addr(m.to), cc: addr(m.cc), subject: m.subject, body: m.text != null ? m.text : (m.html ? convert(m.html, { wordwrap: false }) : ''), ts: m.date, uid: m.uid, folder: m.folder, attachments: att(m.attachments), ...(copies.length ? { copies } : {}) }
      }),
    })
  }
  threads.sort((a, b) => (b.messages.at(-1)?.ts || 0) - (a.messages.at(-1)?.ts || 0))
  return { threads, contacts: [...contacts.values()] }
}