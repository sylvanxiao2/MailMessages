import { convert } from 'html-to-text'
export const normSubject = s => String(s || '').replace(/^(re|fwd|fw|答复|转发)\s*[:：]\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase()
const addr = a => (a || []).map(x => x.address.toLowerCase())
export function buildThreads(rawMsgs, account, ownEmail) {
  const own = ownEmail.toLowerCase()
  const parent = new Map(), byId = new Map()
  const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x }
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
  for (const m of rawMsgs) { byId.set(m.messageId, m); parent.set(m.messageId, m.messageId) }
  for (const m of rawMsgs) {
    const up = m.inReplyTo || (m.references || []).slice(-1)[0]
    if (up && byId.has(up)) union(m.messageId, up)
  }
  const subjRoot = new Map()
  for (const m of rawMsgs) {
    if (m.inReplyTo || (m.references || []).length) continue
    const k = normSubject(m.subject)
    if (subjRoot.has(k)) union(m.messageId, subjRoot.get(k)); else subjRoot.set(k, m.messageId)
  }
  const groups = new Map()
  for (const m of rawMsgs) {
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
    const list = [...parts]
    threads.push({
      id: `${account}:${msgs[0].messageId}`, account,
      type: list.length === 1 ? 'single' : 'group',
      ...(list.length === 1 ? { peer: list[0] } : { members: list, name: normSubject(msgs[0].subject) || '群聊' }),
      unread: msgs.filter(m => !m.flags.includes('\\Seen')).length,
      messages: msgs.map(m => ({ id: m.messageId, from: m.from.address.toLowerCase(), fromName: m.from.name, to: addr(m.to), cc: addr(m.cc), subject: m.subject, body: m.text != null ? m.text : (m.html ? convert(m.html, { wordwrap: false }) : ''), ts: m.date, attachments: m.attachments || [] })),
    })
  }
  threads.sort((a, b) => (b.messages.at(-1)?.ts || 0) - (a.messages.at(-1)?.ts || 0))
  return { threads, contacts: [...contacts.values()] }
}