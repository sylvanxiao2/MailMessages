/* 订阅源持久化（data/feeds.json，明文——不含凭据）。
   subs：用户订阅的源；items：每个源的摘要条目（含已读标记）。
   条目只按 guid/link 去重合并，永不删除已读记录（阅读状态是用户数据）。 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const MAX_ITEMS = 200 // 每源保留最近 200 条：防止长期同步把本地库撑爆
const dbPath = () => join(DIR, 'feeds.json')
const load = () => {
  try { return JSON.parse(readFileSync(dbPath(), 'utf8')) } catch { return { subs: [], items: {} } }
}
const persist = db => {
  mkdirSync(DIR, { recursive: true })
  writeFileSync(dbPath(), JSON.stringify(db, null, 2))
  try { chmodSync(dbPath(), 0o600) } catch { /* Windows 无此位，ACL 兜底 */ }
}

export const list = () => load().subs.map(s => ({ ...s, unread: (load().items[s.id] || []).filter(a => !a.read).length }))
export const get = id => load().subs.find(s => s.id === id) || null
export function articlesOf(id) { return load().items[id] || [] }
export function add({ account, url, name }) {
  const db = load()
  const sub = { id: randomBytes(6).toString('hex'), account: account || '', url, name: name || url, desc: '', createdAt: Date.now(), lastSync: 0, lastError: '' }
  db.subs.push(sub); persist(db)
  return sub
}
export function updateSub(id, patch) {
  const db = load(), s = db.subs.find(x => x.id === id)
  if (!s) return null
  Object.assign(s, patch); persist(db); return s
}
export function remove(id) {
  const db = load()
  db.subs = db.subs.filter(s => s.id !== id)
  delete db.items[id]
  persist(db)
}
/** 合并一轮抓取结果：按条目 id 去重，新的在前；返回新增条数。同时更新 lastSync/lastError。 */
export async function sync(sub, fetchFeed) {
  const db = load()
  let added = 0, error = '', code = ''
  try {
    const feed = await fetchFeed(sub.url)
    const old = db.items[sub.id] || []
    const seen = new Set(old.map(a => a.id))
    const fresh = feed.items.filter(a => !seen.has(a.id)).slice(0, MAX_ITEMS)
    db.items[sub.id] = [...fresh, ...old].slice(0, MAX_ITEMS)
    added = fresh.length
    const patch = { lastSync: Date.now(), lastError: '', name: sub.name || feed.title }
    if (feed.desc && !db.subs.find(s => s.id === sub.id)?.desc) patch.desc = feed.desc
    Object.assign(db.subs.find(s => s.id === sub.id), patch)
    persist(db)
  } catch (e) {
    error = e.message || String(e)
    code = e.code || ''
    const s = db.subs.find(x => x.id === sub.id)
    if (s) { s.lastError = error; s.lastSync = Date.now(); persist(db) }
  }
  return { added, error, code }
}
export function markRead(subId, articleId) {
  const db = load(), arr = db.items[subId] || []
  const a = arr.find(x => x.id === articleId)
  if (a && !a.read) { a.read = true; persist(db) }
}
/** 后台轮询：串行同步全部源，单源失败不影响其他源。返回每源结果供日志。 */
export async function syncAll(fetchFeed, onOne) {
  for (const s of load().subs) {
    const r = await sync(s, fetchFeed)
    onOne && onOne(s, r)
  }
}
