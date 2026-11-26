/* live 模式纯函数适配层：后端 {accounts,threads,contacts} → 现有 store 形状。
   自包含（不 import store.js，store 依赖 react/浏览器全局，会破坏 node:test 纯函数测试）。 */

// mirrors store.js AV_COLORS
export const AV_COLORS = ['#0A8F5B', '#4C7DFF', '#E08900', '#8B5CF6', '#0EA5A5', '#D9534F', '#2C7BE5', '#C2571B', '#5B8C2A', '#B04A98']

/**
 * hydrate(old, data) → {accounts, threads, contacts}
 * - accounts：{id,email,provider,primary:i===0,color:AV_COLORS[i%10]}
 * - threads：以服务端为准，按 thread.id 从旧 state 保留 overlay（pinned/muted/draft/draftData/draftTs）；
 *   消息 from 为绑定邮箱本人时映射为 'me'（视图零重构）；补 account 字段。
 * - contacts：按 address 合并去重，已存联系人（saved:true）不被陌生人（saved:false）覆盖；
 *   归一为 store 形状（id=address，视图按 contact(id) 查找）。
 */
export function hydrate(old, data) {
  const accounts = (data.accounts || []).map((a, i) => ({ id: a.id, email: a.email, provider: a.provider, primary: i === 0, color: AV_COLORS[i % 10] }))
  const own = new Set(accounts.map(a => String(a.email || '').toLowerCase()))
  const prevThreads = new Map((old.threads || []).map(t => [t.id, t]))
  const threads = (data.threads || []).map(t => {
    const p = prevThreads.get(t.id) || {}
    const account = t.account || String(t.id).slice(0, String(t.id).indexOf(':'))
    const messages = (t.messages || []).map(m => ({ ...m, account, from: m.from && own.has(String(m.from).toLowerCase()) ? 'me' : m.from }))
    // 乐观已发未回显保留：后端增量仅 INBOX，Sent 副本回显滞后；
    // 本地追加的 me 消息按 messageId 去重保留，服务端回显到达后以服务端版本为准
    const ids = new Set(messages.map(m => m.id))
    const pending = (p.messages || []).filter(m => m.from === 'me' && !ids.has(m.id))
    const out = {
      ...t,
      account,
      pinned: !!p.pinned,
      muted: !!p.muted,
      unread: t.unread || 0,
      draft: p.draft || '',
      messages: [...messages, ...pending],
    }
    if (p.draftData) out.draftData = p.draftData
    if (p.draftTs) out.draftTs = p.draftTs
    return out
  })
  const byAddr = new Map()
  for (const c of old.contacts || []) {
    const a = String(c.address || c.email || '').toLowerCase()
    if (a) byAddr.set(a, c)
  }
  for (const c of data.contacts || []) {
    const a = String(c.address || c.email || '').toLowerCase()
    if (!a) continue
    const p = byAddr.get(a)
    if (p && p.saved && !c.saved) continue // 已存联系人不被陌生人覆盖
    byAddr.set(a, { ...p, ...c })
  }
  const acctOfAddr = a => {
    const t = threads.find(x => x.type === 'single' ? x.peer === a : (x.members || []).includes(a))
    return t ? t.account : (accounts[0] ? accounts[0].id : undefined)
  }
  const contacts = [...byAddr.entries()].map(([a, c], i) => ({
    tag: '', star: false, note: '', ...c,
    id: a, address: a, email: c.email || a,
    name: c.name || a.split('@')[0],
    color: c.color || AV_COLORS[i % 10],
    saved: !!c.saved,
    account: accounts.some(x => x.id === c.account) ? c.account : acctOfAddr(a),
  }))
  return { accounts, threads, contacts }
}

/** 服务端只在建立连接时全量拉一次「已发送」，会话期内发出的信没有服务端回显。
 *  hydrate 以服务端线程列表为准，会把本地新建的会话整条抹掉（发信给新地址 → 一次增量刷新后气泡消失）。
 *  这里把「本地已有、服务端未返回、且消息全部由我方发出」的线程接回去；服务端回显到达后按 id 自然合并。
 *  未发送的草稿同理挂在一条服务端根本不存在的线程上（一封消息都还没有），漏掉它等于写草稿时来一封信就丢草稿。 */
export function keepLocalOnly(oldThreads, nextThreads) {
  const ids = new Set(nextThreads.map(t => t.id))
  const keep = (oldThreads || []).filter(t => !ids.has(t.id) && (t.draftData || ((t.messages || []).length && t.messages.every(m => m.from === 'me'))))
  return keep.length ? [...nextThreads, ...keep] : nextThreads
}

/* ---------- ④-A 服务端搜索 + 会话分页 ---------- */
/** 翻页取回的是更老的会话：按 id 去重接在已加载列表之后。
 *  整表替换会把用户翻出来的历史页抹掉，重复 id 会撞 React key 并让 hydrate 的 overlay 找回错的那一份。 */
export function mergeOlderThreads(existing, page) {
  const ids = new Set((existing || []).map(t => t.id))
  const fresh = (page || []).filter(t => t && !ids.has(t.id))
  return fresh.length ? [...(existing || []), ...fresh] : (existing || [])
}

/** 本地会话段已列出的邮件不再重复出现在「邮件」段（窗口外的命中本地根本没有，自然保留） */
export function dedupeHits(hits, threads) {
  const seen = new Set((threads || []).flatMap(t => (t.messages || []).map(m => m.id)))
  return (hits || []).filter(h => h && !seen.has(h.messageId))
}

/** 命中已在同步缓存里 → 直接开它所属会话，不必再跑一趟 /messages/open */
export function threadIdOfHit(threads, hit) {
  if (!hit) return null
  const t = (threads || []).find(x => (x.messages || []).some(m => m.id === hit.messageId))
  return t ? t.id : null
}

/** 搜索范围如实说明：服务商答不了才回落缓存，那只能覆盖最近 30 天，不能让人以为邮箱里没有 */
export const searchNote = source => source === 'imap' ? '已搜索邮箱全部邮件（含更早的历史）'
  : source === 'cache' ? '服务端搜索不可用，仅搜了最近 30 天已同步的邮件'
    : source === 'mixed' ? '部分邮箱仅搜了最近 30 天已同步的邮件' : ''

/** 已发送文件夹名各服务商不同（Sent / Sent Messages / 已发送 / [Gmail]/Sent Mail）：只翻译 INBOX，其余原样显示 */
export const folderLabel = f => !f ? '' : String(f).toUpperCase() === 'INBOX' ? '收件箱' : String(f)

/** 会话 → 服务商侧的 {folder,uid} 引用清单（删除要用）。
 *  只取服务端真实存在的信：本地乐观自发的副本（还没有 uid）、草稿都还没有 UID，
 *  把它们报上去会误删同编号的别的信；同一封在收件箱/已发送各有一条，按 folder:uid 去重。 */
export function refsOfThread(t) {
  const out = [], seen = new Set()
  for (const m of (t && t.messages) || []) {
    for (const ref of [m, ...((m && m.copies) || [])]) {
      if (!ref || !ref.folder || !Number.isInteger(ref.uid) || ref.uid < 1) continue
      const k = ref.folder + ':' + ref.uid
      if (seen.has(k)) continue
      seen.add(k)
      out.push({ folder: ref.folder, uid: ref.uid })
    }
  }
  return out
}

/** 删除结果怎么说：搬进回收站与「只能打标记」是两回事，后者不能假称已进回收站 */
export const deleteNote = out => out && out.mode === 'trash' ? '已移入该邮箱的回收站'
  : out && out.mode === 'soft' ? '该邮箱没有独立回收站，已标记删除：仍可在邮箱网页端找回' : ''

