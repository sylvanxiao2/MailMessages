import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import * as vault from './vault.mjs'
import { PRESETS, refreshToken } from './providers.mjs'
import { parse } from './mime.mjs'

const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const loadState = () => existsSync(join(DIR, 'state.json')) ? JSON.parse(readFileSync(join(DIR, 'state.json'), 'utf8')) : {}
const saveState = s => { mkdirSync(DIR, { recursive: true }); writeFileSync(join(DIR, 'state.json'), JSON.stringify(s, null, 2)) }
export const parseAddrList = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/)
  return m ? { address: m[2].trim().toLowerCase(), name: (m[1] || '').trim() } : { address: s.toLowerCase(), name: '' }
})
const FOLDERS = ['INBOX', 'Sent']
const isAuthErr = e => e.authenticationFailed || /authenticationfailed|invalid credentials|auth/i.test(e.message || '')
// 偏差修正：imapflow 无公开的 IDLE 就绪事件；重启 IDLE 后留短暂建立窗口，
// 避免 changed/ready 刚发出时注入的 EXISTS 因服务端尚未登记 IDLE 而丢失
const reidle = async run => { Promise.resolve(run.client.idle()).catch(() => {}); await new Promise(r => setTimeout(r, 50)) }

export function createSync() {
  const eng = new EventEmitter()
  const runs = new Map()
  const state = loadState()
  const authFor = async rec => {
    if (rec.kind !== 'oauth2') return { user: rec.email, pass: vault.getSecret(rec.id) }
    let o = vault.getOAuth(rec.id)
    if (o.expiresAt < Date.now() + 60e3) {
      const t = await refreshToken(rec.provider, vault.getMeta(rec.id).clientId, o.refresh)
      vault.updateOAuth(rec.id, t)
      o = { ...o, ...t }
    }
    return { user: rec.email, accessToken: o.access }
  }
  const pull = async (run, rec, folder) => {
    const lock = await run.client.getMailboxLock(folder)
    try {
      // 偏差修正：getMailboxLock 同路径走快路径不重 SELECT，UIDVALIDITY 变更必须强制重 SELECT 才可见
      const mb = await run.client.mailboxOpen(folder)
      const uidValidity = Number(mb.uidValidity) // 偏差修正：imapflow 返回 BigInt，JSON.stringify 无法序列化
      const w = ((state[rec.id] ||= {})[folder] ||= { uidValidity, lastUid: 0 })
      const initial = w.lastUid === 0
      if (w.uidValidity !== uidValidity) { w.uidValidity = uidValidity; w.lastUid = 0; run.raw = run.raw.filter(m => m.folder !== folder) }
      const cutoff = Date.now() - 30 * 864e5
      const range = w.lastUid ? `${w.lastUid + 1}:*` : '1:*'
      // 缺陷修正：水位是 UID，区间必须走 UID FETCH（第三参 {uid:true}）；
      // 第二参是查询字段（uid:true 仅表示响应含 UID）。按 seq 解释时 EXPUNGE 后 seq≠uid → 漏拉/重拉
      for await (const m of run.client.fetch(range, { uid: true, flags: true, source: true }, { uid: true })) {
        if (m.uid <= w.lastUid) continue
        const p = parse(m.source)
        const h = p.headers
        const date = Date.parse(h.get('date') || '') || Date.now()
        w.lastUid = Math.max(w.lastUid, m.uid)
        if (initial && date < cutoff) continue
        run.raw.push({
          folder, uid: m.uid,
          messageId: h.get('message-id') || `<uid${m.uid}@${rec.id}>`,
          from: parseAddrList(h.get('from'))[0] || { address: '', name: '' },
          to: parseAddrList(h.get('to')), cc: parseAddrList(h.get('cc')),
          subject: h.get('subject') || '', date, flags: [...m.flags],
          references: (h.get('references') || '').match(/<[^>]+>/g) || [],
          inReplyTo: (h.get('in-reply-to') || '').match(/<[^>]+>/)?.[0] || '',
          text: p.text, html: p.html, attachments: p.attachments,
        })
      }
      const inFolder = run.raw.filter(m => m.folder === folder)
      if (inFolder.length > 200) {
        const drop = new Set(inFolder.slice(0, inFolder.length - 200).map(m => m.messageId))
        run.raw = run.raw.filter(m => !drop.has(m.messageId))
      }
      saveState(state)
    } finally { lock.release() }
  }
  const scheduleReconnect = (rec, run) => {
    if (run.stopped) return
    clearTimeout(run.timer) // 偏差修正：连接失败时 close 事件与 connect catch 先后各调一次，清旧定时器防重复重连
    run.status = 'offline'; eng.emit('status', rec.id, 'offline')
    run.delay = Math.min((run.delay || 1000) * 2, 60000)
    run.timer = setTimeout(async () => {
      try { await connect(rec, run); run.delay = 1000 }
      catch (e) { if (isAuthErr(e)) { run.status = 'reauth'; eng.emit('status', rec.id, 'reauth'); eng.emit('reauth', rec.id) } else scheduleReconnect(rec, run) }
    }, run.delay)
  }
  const connect = async (rec, run) => {
    run.client = new ImapFlow({ ...PRESETS[rec.provider].imap, auth: await authFor(rec), logger: false })
    run.client.on('error', () => {})
    run.client.on('close', () => { if (!run.stopped) scheduleReconnect(rec, run) })
    await run.client.connect()
    run.status = 'syncing'; eng.emit('status', rec.id, 'syncing')
    for (const f of FOLDERS) await pull(run, rec, f)
    await run.client.mailboxOpen('INBOX') // 缺陷修正：FOLDERS 末位是 Sent；真实服务商仅对选中 mailbox 推送 EXISTS，IDLE 必须落在 INBOX
    run.client.on('exists', async () => { try { await pull(run, rec, 'INBOX'); await reidle(run); eng.emit('changed', rec.id) } catch { /* close 事件接管重连 */ } })
    await reidle(run) // 偏差修正：IDLE 建立后再发 ready/changed（原 brief 在 idle() 前 emit，注入竞态丢 EXISTS）
    run.status = 'ready'; eng.emit('status', rec.id, 'ready')
    eng.emit('changed', rec.id)
  }
  const start = async accountId => {
    const rec = { ...vault.list().find(r => r.id === accountId), ...vault.getMeta(accountId) }
    const run = { raw: [], status: 'syncing', stopped: false, delay: 1000 }
    runs.set(accountId, run)
    try { await connect(rec, run) }
    catch (e) { if (isAuthErr(e)) { run.status = 'reauth'; eng.emit('status', accountId, 'reauth'); eng.emit('reauth', accountId) } else scheduleReconnect(rec, run) }
  }
  const stop = accountId => {
    const run = runs.get(accountId)
    if (!run) return
    run.stopped = true; clearTimeout(run.timer)
    run.client?.logout().catch(() => {})
    runs.delete(accountId)
  }
  const markRead = async (accountId, messageIds) => {
    const run = runs.get(accountId)
    const uids = run.raw.filter(m => m.folder === 'INBOX' && messageIds.includes(m.messageId) && !m.flags.includes('\\Seen')).map(m => m.uid)
    if (!uids.length) return
    const lock = await run.client.getMailboxLock('INBOX')
    try { await run.client.messageFlagsAdd({ uid: uids.join(',') }, ['\\Seen']) } finally { lock.release() }
    for (const m of run.raw) if (uids.includes(m.uid)) m.flags.push('\\Seen')
    await reidle(run) // 偏差修正：STORE 打断 IDLE，恢复并待建立后再通知，继续接收 EXISTS 推送
    eng.emit('changed', accountId)
  }
  return Object.assign(eng, { start, stop, markRead, rawOf: id => runs.get(id)?.raw || [], status: id => runs.get(id)?.status || 'offline' })
}