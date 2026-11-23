import { EventEmitter } from 'node:events'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import * as vault from './vault.mjs'
import { PRESETS, refreshToken } from './providers.mjs'
import { parse, attachmentsOf } from './mime.mjs'
import { buildThreads } from './mapper.mjs'
import { cacheSearch, hitOf, terms } from './search.mjs'

const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const loadState = () => existsSync(join(DIR, 'state.json')) ? JSON.parse(readFileSync(join(DIR, 'state.json'), 'utf8')) : {}
const saveState = s => { mkdirSync(DIR, { recursive: true }); writeFileSync(join(DIR, 'state.json'), JSON.stringify(s, null, 2)) }
export const parseAddrList = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^(?:"?([^"<]*)"?\s*)?<([^>]+)>$/)
  return m ? { address: m[2].trim().toLowerCase(), name: (m[1] || '').trim() } : { address: s.toLowerCase(), name: '' }
})
// 信头 Map → 与同步缓存同形的记录。首拉（整封）与搜索命中（只有信头）共用这一份字段口径，免得两边漂移
const recordOf = (folder, uid, flags, headers, { host = folder, ...rest } = {}) => ({
  folder, uid,
  messageId: headers.get('message-id') || `<uid${uid}@${host}>`,
  from: parseAddrList(headers.get('from'))[0] || { address: '', name: '' },
  to: parseAddrList(headers.get('to')), cc: parseAddrList(headers.get('cc')),
  subject: headers.get('subject') || '', date: Date.parse(headers.get('date') || '') || Date.now(),
  flags: [...flags],
  references: (headers.get('references') || '').match(/<[^>]+>/g) || [],
  inReplyTo: (headers.get('in-reply-to') || '').match(/<[^>]+>/)?.[0] || '',
  ...rest,
})
// 缺陷修正：已发送文件夹名各服务商不同（163=已发送、QQ=Sent Messages、Gmail=[Gmail]/Sent Mail），
// 硬编码 'Sent' 在真实 163 上 SELECT 直接 NO → 首拉抛错 → 引擎永久停在 offline、发送被禁用。
const SENT_CANDIDATES = ['Sent', 'Sent Messages', '已发送', '[Gmail]/Sent Mail']
// 候选顺序：SPECIAL-USE 解析出的 path / 服务端原样列名 → 预设候选名；逐个试 SELECT 取首个可用的
// （imapflow 对含空格的顶层路径会推出 "Sent Messages/Sent Messages" 这类拼接名，真实 QQ 即此形态，故不可盲信解析结果）
const resolveSent = async client => {
  const wanted = []
  if (client.capabilities.has('SPECIAL-USE') || client.capabilities.has('LIST-EXTENDED')) {
    try {
      for (const b of await client.list()) if (b.specialUse === '\\Sent') wanted.push(b.path, b.pathAsListed)
    } catch { /* LIST 失败回落候选名 */ }
  }
  for (const name of [...wanted, ...SENT_CANDIDATES]) {
    if (!name) continue
    try { await client.mailboxOpen(name); return name } catch { /* 换下一个候选 */ }
  }
  return null
}
// 缺陷修正：oauth2 刷新失败的规范错误 message 为中文（无 'auth' 子串），必须按 code 识别，
// 否则 REAUTH_NEEDED/AUTH_FAILED 落退避重连反复打 token 端点，reauth 永不发出
const isAuthErr = e => e.authenticationFailed || e.code === 'REAUTH_NEEDED' || e.code === 'AUTH_FAILED' || /authenticationfailed|invalid credentials|auth/i.test(e.message || '')
// 偏差修正：imapflow 无公开的 IDLE 就绪事件；重启 IDLE 后留短暂建立窗口，
// 避免 changed/ready 刚发出时注入的 EXISTS 因服务端尚未登记 IDLE 而丢失
const reidle = async run => { Promise.resolve(run.client.idle()).catch(() => {}); await new Promise(r => setTimeout(r, 50)) }
// 失败原因需可见：真实服务商排障时「一直 offline」而无任何线索是不可接受的（凭据不会出现在这些 error 里）
const why = e => String(e?.response || e?.message || e || '').replace(/\s+/g, ' ').trim().slice(0, 200)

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
  // fresh=true（connect/重连首拉）：raw 仅内存态，进程重启/重连后必须按窗口全量重建该文件夹，
  // 否则水位挡住重拉、历史会话全丢；水位仅用于 IDLE 增量（exists）
  // uids：只拉指定 UID（搜索命中点开时用），这类信本就在 30 天窗口之外，不得再按窗口过滤
  const pull = async (run, rec, folder, fresh = false, uids = null) => {
    const lock = await run.client.getMailboxLock(folder)
    try {
      // 偏差修正：getMailboxLock 同路径走快路径不重 SELECT，UIDVALIDITY 变更必须强制重 SELECT 才可见
      const mb = await run.client.mailboxOpen(folder)
      const uidValidity = Number(mb.uidValidity) // 偏差修正：imapflow 返回 BigInt，JSON.stringify 无法序列化
      const w = ((state[rec.id] ||= {})[folder] ||= { uidValidity, lastUid: 0 })
      if (w.uidValidity !== uidValidity) { w.uidValidity = uidValidity; w.lastUid = 0; run.raw = run.raw.filter(m => m.folder !== folder) }
      if (fresh) run.raw = run.raw.filter(m => m.folder !== folder)
      const initial = fresh || w.lastUid === 0 // 缺陷修正：必须在重置分支之后取值，否则 UIDVALIDITY 变更后的全量重拉绕过 30 天窗口
      const cutoff = Date.now() - 30 * 864e5
      const range = uids ? uids.join(',') : (!fresh && w.lastUid ? `${w.lastUid + 1}:*` : '1:*')
      const seenUid = new Set(uids || [])
      // 缺陷修正：水位是 UID，区间必须走 UID FETCH（第三参 {uid:true}）；
      // 第二参是查询字段（uid:true 仅表示响应含 UID）。按 seq 解释时 EXPUNGE 后 seq≠uid → 漏拉/重拉
      for await (const m of run.client.fetch(range, { uid: true, flags: true, source: true, bodyStructure: true }, { uid: true })) {
        if (!fresh && !seenUid.has(m.uid) && m.uid <= w.lastUid) continue
        const p = parse(m.source)
        const h = p.headers
        const date = Date.parse(h.get('date') || '') || Date.now()
        w.lastUid = Math.max(w.lastUid, m.uid)
        if (initial && !uids && date < cutoff) continue
        // 附件以服务商的 BODYSTRUCTURE 为准（part 号是按需下载的唯一寻址依据）；
        // 个别服务端不返结构时退回本地解析的元数据（无 part，只能展示不能下载）
        run.raw.push(recordOf(folder, m.uid, m.flags, h, {
          host: rec.id, date,
          text: p.text, html: p.html,
          attachments: m.bodyStructure ? attachmentsOf(m.bodyStructure) : p.attachments,
        }))
      }
      const inFolder = run.raw.filter(m => m.folder === folder)
      if (inFolder.length > 200) {
        const drop = new Set(inFolder.slice(0, inFolder.length - 200).map(m => m.messageId))
        run.raw = run.raw.filter(m => !drop.has(m.messageId))
      }
      saveState(state)
    } finally { lock.release() }
  }
  const scheduleReconnect = (rec, run, e) => {
    if (run.stopped) return
    clearTimeout(run.timer) // 偏差修正：连接失败时 close 事件与 connect catch 先后各调一次，清旧定时器防重复重连
    if (e) run.error = why(e)
    run.status = 'offline'; eng.emit('status', rec.id, 'offline')
    run.delay = Math.min((run.delay || 1000) * 2, 60000)
    run.timer = setTimeout(async () => {
      try { await connect(rec, run); run.delay = 1000 }
      catch (err) { if (isAuthErr(err)) { run.status = 'reauth'; run.error = why(err); eng.emit('status', rec.id, 'reauth'); eng.emit('reauth', rec.id) } else scheduleReconnect(rec, run, err) }
    }, run.delay)
  }
  // 缺陷修正：失败路径主动处置连接（logout 优先，异常时强关），避免泄漏 socket 滞留
  const dispose = async client => { try { await client.logout() } catch { try { client.close() } catch { /* 已断开 */ } } }
  const connect = async (rec, run) => {
    const client = run.client = new ImapFlow({ ...PRESETS[rec.provider].imap, auth: await authFor(rec), logger: false })
    client.on('error', () => {})
    // 缺陷修正：close 校验 client 身份——泄漏/过期连接的迟到 close 不得为当前健康 run 触发重连（churn）
    client.on('close', () => { if (!run.stopped && run.client === client) scheduleReconnect(rec, run) })
    await client.connect()
    run.status = 'syncing'; eng.emit('status', rec.id, 'syncing')
    try {
      await pull(run, rec, 'INBOX', true) // INBOX 拉不动是硬故障：抛错走退避重连
      run.sent = await resolveSent(client)
      // 缺陷修正：已发送只是副本来源，SELECT/拉取失败不得连带推翻收信连接（旧实现整箱文件夹串行失败即抛）
      if (run.sent) { try { await pull(run, rec, run.sent, true) } catch (e) { run.sentError = why(e) } }
    } catch (e) {
      run.error = why(e)
      await dispose(client) // 缺陷修正：pull 失败不伴随 close，不处置则 run.client 被重连替换后旧 socket 泄漏
      throw e
    }
    await run.client.mailboxOpen('INBOX') // 缺陷修正：resolveSent 的探测会把选中态留在已发送；真实服务商仅对选中 mailbox 推送 EXISTS，IDLE 必须落在 INBOX
    client.on('exists', async () => {
      if (run.client !== client) return // 过期连接的推送不参与当前 run
      try { await pull(run, rec, 'INBOX'); await reidle(run); eng.emit('changed', rec.id) }
      catch (e) { // 缺陷修正：pull 失败未必有 close 跟随，吞错会 IDLE 死掉而状态滞留 ready；走 connect 失败同款恢复路径
        await dispose(client)
        if (isAuthErr(e)) { run.status = 'reauth'; run.error = why(e); eng.emit('status', rec.id, 'reauth'); eng.emit('reauth', rec.id) }
        else scheduleReconnect(rec, run, e)
      }
    })
    await reidle(run) // 偏差修正：IDLE 建立后再发 ready/changed（原 brief 在 idle() 前 emit，注入竞态丢 EXISTS）
    run.error = ''; run.status = 'ready'; eng.emit('status', rec.id, 'ready')
    eng.emit('changed', rec.id)
  }
  const start = async accountId => {
    const rec = { ...vault.list().find(r => r.id === accountId), ...vault.getMeta(accountId) }
    const run = { raw: [], status: 'syncing', stopped: false, delay: 1000, error: '', rec }
    runs.set(accountId, run)
    try { await connect(rec, run) }
    catch (e) { if (isAuthErr(e)) { run.status = 'reauth'; run.error = why(e); eng.emit('status', accountId, 'reauth'); eng.emit('reauth', accountId) } else scheduleReconnect(rec, run, e) }
  }
  const stop = accountId => {
    const run = runs.get(accountId)
    if (!run) return
    run.stopped = true; clearTimeout(run.timer)
    run.client?.logout().catch(() => {})
    runs.delete(accountId)
  }
  // 解绑清理：stop 保留水位（供重启/重连复用），forget 才删 state.json 条目，不留孤儿数据
  const forget = accountId => {
    stop(accountId)
    if (state[accountId]) { delete state[accountId]; saveState(state) }
  }
  const markRead = async (accountId, messageIds) => {
    const run = runs.get(accountId)
    if (!run) return // 账户已停同步（解绑/重连窗口）：无连接可写标记，本地缓存也随 run 一起消失
    const uids = run.raw.filter(m => m.folder === 'INBOX' && messageIds.includes(m.messageId) && !m.flags.includes('\\Seen')).map(m => m.uid)
    if (!uids.length) return
    const lock = await run.client.getMailboxLock('INBOX')
    try { await run.client.messageFlagsAdd({ uid: uids.join(',') }, ['\\Seen']) } finally { lock.release() }
    for (const m of run.raw) if (uids.includes(m.uid)) m.flags.push('\\Seen')
    await reidle(run) // 偏差修正：STORE 打断 IDLE，恢复并待建立后再通知，继续接收 EXISTS 推送
    eng.emit('changed', accountId)
  }
  // 发信后补拉已发送：Sent 仅在建立连接时全量拉一次，不补拉则新发出的会话在服务端无回显（刷新即消失、重连前一直看不见）
  const syncSent = async accountId => {
    const run = runs.get(accountId)
    if (!run || run.stopped || !run.client || !run.sent) return
    try {
      await pull(run, run.rec, run.sent)
      await run.client.mailboxOpen('INBOX') // 同 IDLE 落回 INBOX 的教训：选中态留在 Sent 就收不到 EXISTS 推送
      await reidle(run)
      eng.emit('changed', accountId)
    } catch (e) { run.sentError = why(e) } // 补拉失败不影响已发出的信，下次重连全量重建
  }
  // 附件按需下载：不整封重传，只取该 part 的字节（imapflow 会解码 base64/QP 并在超限时停止拉取）
  const attachmentOf = async (accountId, { folder, uid, part }) => {
    const run = runs.get(accountId)
    if (!run || run.stopped || !run.client) return { code: 'SYNC_OFF' }
    // 只允许取本引擎已同步过的文件夹：既挡住任意 mailbox 名探测，也保证 uid 属于该账户自己的邮箱
    if (!run.raw.some(m => m.folder === folder)) return { code: 'NOT_FOUND' }
    const maxBytes = Number(process.env.MAILMSG_MAX_ATT_BYTES) || 10 * 1024 * 1024
    const job = async () => {
      const lock = await run.client.getMailboxLock(folder)
      try {
        const st = await run.client.fetchOne(uid, { uid: true, bodyStructure: true }, { uid: true })
        const a = attachmentsOf(st && st.bodyStructure).find(x => x.part === part)
        if (!a) return { code: 'NOT_FOUND' } // 正文段/不存在的编号都不是附件，不代取字节
        const { content } = await run.client.download(uid, part, { uid: true, maxBytes: maxBytes + 1 })
        if (!content) return { code: 'NOT_FOUND' }
        const chunks = []
        let total = 0
        for await (const c of content) { chunks.push(c); total += c.length }
        if (total > maxBytes) return { code: 'TOO_LARGE', max: maxBytes }
        return { bytes: Buffer.concat(chunks), name: a.name, type: a.type, size: total }
      } finally { lock.release() }
    }
    let out
    try { out = await job() }
    catch (e) { out = { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) } }
    try {
      await run.client.mailboxOpen('INBOX') // 同 syncSent：选中态留在别的 mailbox 就收不到 INBOX 的 EXISTS 推送
      await reidle(run)
    } catch { /* 连接已断：close 事件会走退避重连 */ }
    return out
  }
  // ④-A 服务端搜索：先问服务商（IMAP SEARCH 覆盖整个邮箱，不受 30 天/200 封的同步窗口限制），
  // 服务商答不了（无 SEARCH 能力、非 ASCII 被拒、连接不在线）才回落到已同步缓存
  const SEARCH_UIDS_MAX = Number(process.env.MAILMSG_SEARCH_UIDS) || 300
  const imapSearch = async (run, q) => {
    const targets = []
    let truncated = false
    for (const folder of ['INBOX', run.sent].filter((v, i, a) => v && a.indexOf(v) === i)) {
      const lock = await run.client.getMailboxLock(folder)
      try {
        const uids = await run.client.search({ text: q }, { uid: true })
        // 缺陷防线：imapflow 把命令失败折成 false 而不抛错——false 必须当「搜不了」，
        // 否则回落都不发生，用户看到的是「邮箱里没有」这种错答
        if (!Array.isArray(uids)) throw new Error('SEARCH unavailable')
        if (uids.length > SEARCH_UIDS_MAX) truncated = true
        for (const uid of uids.slice(-SEARCH_UIDS_MAX)) targets.push({ folder, uid }) // UID 随时间递增，截断保最新
      } finally { lock.release() }
    }
    const byFolder = new Map()
    for (const { folder, uid } of targets) { if (!byFolder.has(folder)) byFolder.set(folder, []); byFolder.get(folder).push(uid) }
    const recs = []
    for (const [folder, uids] of byFolder) {
      const lock = await run.client.getMailboxLock(folder)
      try {
        // 命中只回信头：为一条摘要把整封重传不划算。已在同步缓存里的顺带补上正文与附件（摘要做得出来）
        for await (const m of run.client.fetch(uids.join(','), { uid: true, flags: true, headers: true }, { uid: true })) {
          if (!m.headers) continue
          const cached = run.raw.find(x => x.folder === folder && x.uid === m.uid)
          recs.push(recordOf(folder, m.uid, m.flags || [], parse(m.headers).headers, cached
            ? { text: cached.text, html: cached.html, attachments: cached.attachments, synced: true }
            : { synced: false }))
        }
      } finally { lock.release() }
    }
    return { recs, truncated }
  }
  const searchMessages = async (accountId, { q, limit = 20, offset = 0 } = {}) => {
    const run = runs.get(accountId)
    if (!run) return { code: 'ACCOUNT_NOT_FOUND' }
    const ts = terms(q)
    if (!ts.length) return { code: 'QUERY_MISSING' }
    let out = null
    if (run.client && !run.stopped && run.status === 'ready') {
      try { out = await imapSearch(run, q) } catch (e) { run.searchError = why(e); out = null }
      // 同 syncSent/attachmentOf 的教训：搜索期间选中态停在别的 mailbox，之后 IDLE 就收不到 INBOX 的 EXISTS 推送
      try { await run.client.mailboxOpen('INBOX'); await reidle(run) } catch { /* 连接已断：close 事件走退避重连 */ }
    }
    if (!out) {
      const r = cacheSearch(run.raw, accountId, q, { limit, offset })
      return { account: accountId, source: 'cache', total: r.total, hasMore: offset + limit < r.total, hits: r.hits }
    }
    const hits = out.recs.map(m => hitOf(m, accountId, ts)).sort((a, b) => b.ts - a.ts)
    return { account: accountId, source: 'imap', total: hits.length, hasMore: offset + limit < hits.length || out.truncated, hits: hits.slice(offset, offset + limit) }
  }
  // 搜索命中点开：窗口外的信本地没有，按 UID 把那一封补进缓存，再回它所在的完整会话（可继续回信）
  const pullOne = async (accountId, { folder, uid }) => {
    const run = runs.get(accountId)
    if (!run || run.stopped || !run.client) return { code: 'SYNC_OFF' }
    // 与附件同口径：只允许本引擎同步过的文件夹，既挡任意 mailbox 探测，也保证 UID 属于该账户自己的邮箱
    if (folder !== 'INBOX' && folder !== run.sent) return { code: 'NOT_FOUND' }
    try {
      await pull(run, run.rec, folder, false, [Number(uid)])
      const raw = run.raw.find(m => m.folder === folder && m.uid === Number(uid))
      if (!raw) return { code: 'NOT_FOUND' }
      const { threads } = buildThreads(run.raw, accountId, String(run.rec.email || '').toLowerCase())
      const thread = threads.find(t => t.messages.some(msg => msg.uid === raw.uid && msg.folder === raw.folder))
      return thread ? { thread } : { code: 'NOT_FOUND' }
    } catch (e) {
      return { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) }
    } finally {
      try { await run.client.mailboxOpen('INBOX'); await reidle(run) } catch { /* 连接已断：close 事件走退避重连 */ }
    }
  }
  return Object.assign(eng, { start, stop, forget, markRead, syncSent, attachmentOf, searchMessages, pullOne, rawOf: id => runs.get(id)?.raw || [], status: id => runs.get(id)?.status || 'offline', errorOf: id => runs.get(id)?.error || runs.get(id)?.sentError || '' })
}