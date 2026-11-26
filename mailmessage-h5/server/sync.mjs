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
const TRASH_CANDIDATES = ['Trash', '[Gmail]/Trash', '已删除', 'Deleted Messages']
// 候选顺序：SPECIAL-USE 解析出的 path / 服务端原样列名 → 预设候选名；逐个试 SELECT 取首个可用的
// （imapflow 对含空格的顶层路径会推出 "Sent Messages/Sent Messages" 这类拼接名，真实 QQ 即此形态，故不可盲信解析结果）
const resolveBox = async (client, use, candidates) => {
  const wanted = []
  if (client.capabilities.has('SPECIAL-USE') || client.capabilities.has('LIST-EXTENDED')) {
    try {
      for (const b of await client.list()) if (b.specialUse === use) wanted.push(b.path, b.pathAsListed)
    } catch { /* LIST 失败回落候选名 */ }
  }
  for (const name of [...wanted, ...candidates]) {
    if (!name) continue
    try { await client.mailboxOpen(name); return name } catch { /* 换下一个候选 */ }
  }
  return null
}
const resolveSent = client => resolveBox(client, '\\Sent', SENT_CANDIDATES)
// 回收站可缺（部分服务商不提供 SPECIAL-USE 也没有同名箱）：缺了不报错，删除退化成「只打标记」
const resolveTrash = client => resolveBox(client, '\\Trash', TRASH_CANDIDATES)
// 缺陷修正：oauth2 刷新失败的规范错误 message 为中文（无 'auth' 子串），必须按 code 识别，
// 否则 REAUTH_NEEDED/AUTH_FAILED 落退避重连反复打 token 端点，reauth 永不发出
const isAuthErr = e => e.authenticationFailed || e.code === 'REAUTH_NEEDED' || e.code === 'AUTH_FAILED' || /authenticationfailed|invalid credentials|auth/i.test(e.message || '')
// 偏差修正：imapflow 无公开的 IDLE 就绪事件；重启 IDLE 后留短暂建立窗口，
// 避免 changed/ready 刚发出时注入的 EXISTS 因服务端尚未登记 IDLE 而丢失
const reidle = async (run, client = run.client) => { Promise.resolve(client.idle()).catch(() => {}); await new Promise(r => setTimeout(r, 50)) }
// 任何跑在 INBOX 之外的活干完都必须把选中态交回 INBOX 再重启 IDLE：
// 真实服务商只对「当前选中的 mailbox」推 EXISTS，选中态停在已发送/回收站就等于从此收不到到件推送
const backToInbox = async (run, client = run.client) => {
  if (!client) return
  const lock = await client.getMailboxLock('INBOX')
  try { await client.mailboxOpen('INBOX'); await reidle(run, client) } catch { /* 连接已断：close 事件走退避重连 */ } finally { lock.release() }
}
// 失败原因需可见：真实服务商排障时「一直 offline」而无任何线索是不可接受的（凭据不会出现在这些 error 里）
const why = e => String(e?.response || e?.message || e || '').replace(/\s+/g, ' ').trim().slice(0, 200)

export function createSync() {
  const eng = new EventEmitter()
  const runs = new Map()
  const state = loadState()
  const originKey = (uidValidity, uid) => `${uidValidity}:${uid}`
  const rememberOrigins = (accountId, uidValidity, refs) => {
    if (!uidValidity || !refs.some(r => r.sourceFolder)) return
    const origins = ((state[accountId] ||= {}).trashOrigins ||= {})
    for (const ref of refs) if (ref.sourceFolder) origins[originKey(uidValidity, ref.uid)] = ref.sourceFolder
    saveState(state)
  }
  const originOf = (accountId, uidValidity, uid) => ((state[accountId] || {}).trashOrigins || {})[originKey(uidValidity, uid)]
  const forgetOrigins = (accountId, uidValidity, uids) => {
    const origins = ((state[accountId] || {}).trashOrigins || {})
    let changed = false
    for (const uid of uids) if (delete origins[originKey(uidValidity, uid)]) changed = true
    if (changed) saveState(state)
  }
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
    // 已删的信不进主缓存：回收站文件夹、以及服务商没有回收站时打了 \Deleted 标记的原箱副本，
    // 一律落到 run.deleted（回收站视图的数据源）。否则一次重连全量重建就把「已删」的信整条复活
    const sink = folder === run.trash ? run.deleted : run.raw
    const lock = await run.client.getMailboxLock(folder)
    try {
      // 偏差修正：getMailboxLock 同路径走快路径不重 SELECT，UIDVALIDITY 变更必须强制重 SELECT 才可见
      const mb = await run.client.mailboxOpen(folder)
      const uidValidity = Number(mb.uidValidity) // 偏差修正：imapflow 返回 BigInt，JSON.stringify 无法序列化
      const w = ((state[rec.id] ||= {})[folder] ||= { uidValidity, lastUid: 0 })
      // 原地删除：重assign 会让上方捕获的 sink 指向孤儿数组，拉回来的信就凭空消失
      const reset = () => {
        for (const arr of [run.raw, run.deleted]) for (let i = arr.length - 1; i >= 0; i--) if (arr[i].folder === folder) arr.splice(i, 1)
      }
      if (w.uidValidity !== uidValidity) { w.uidValidity = uidValidity; w.lastUid = 0; reset() }
      if (fresh) reset()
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
        const into = m.flags.has('\\Deleted') ? run.deleted : sink
        // 附件以服务商的 BODYSTRUCTURE 为准（part 号是按需下载的唯一寻址依据）；
        // 个别服务端不返结构时退回本地解析的元数据（无 part，只能展示不能下载）
        into.push(recordOf(folder, m.uid, m.flags, h, {
          host: rec.id, date,
          text: p.text, html: p.html,
          attachments: m.bodyStructure ? attachmentsOf(m.bodyStructure) : p.attachments,
        }))
      }
      const inFolder = sink.filter(m => m.folder === folder)
      if (inFolder.length > 200) {
        const drop = new Set(inFolder.slice(0, inFolder.length - 200).map(m => m.messageId))
        for (let i = sink.length - 1; i >= 0; i--) if (sink[i].folder === folder && drop.has(sink[i].messageId)) sink.splice(i, 1)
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
      // 回收站与已发送同属「顺路发现」：认不出就退化成软删除，绝不因此把收信连接打挂
      try { run.trash = await resolveTrash(client) } catch (e) { run.trashError = why(e) }
    } catch (e) {
      run.error = why(e)
      await dispose(client) // 缺陷修正：pull 失败不伴随 close，不处置则 run.client 被重连替换后旧 socket 泄漏
      throw e
    }
    await run.client.mailboxOpen('INBOX') // 缺陷修正：resolveSent/resolveTrash 的探测会把选中态留在别的 mailbox；真实服务商仅对选中 mailbox 推送 EXISTS，IDLE 必须落在 INBOX
    client.on('exists', () => {
      serialize(run, async () => {
        if (run.client !== client || run.stopped) return // 过期连接的推送不参与当前 run
        try { await pull(run, rec, 'INBOX'); await reidle(run); eng.emit('changed', rec.id) }
        catch (e) { // 缺陷修正：pull 失败未必有 close 跟随，吞错会 IDLE 死掉而状态滞留 ready；走 connect 失败同款恢复路径
          await dispose(client)
          if (isAuthErr(e)) { run.status = 'reauth'; run.error = why(e); eng.emit('status', rec.id, 'reauth'); eng.emit('reauth', rec.id) }
          else scheduleReconnect(rec, run, e)
        }
      })
    })
    await reidle(run) // 偏差修正：IDLE 建立后再发 ready/changed（原 brief 在 idle() 前 emit，注入竞态丢 EXISTS）
    run.error = ''; run.status = 'ready'; eng.emit('status', rec.id, 'ready')
    eng.emit('changed', rec.id)
  }
  const start = async accountId => {
    const rec = { ...vault.list().find(r => r.id === accountId), ...vault.getMeta(accountId) }
    const run = { raw: [], deleted: [], status: 'syncing', stopped: false, delay: 1000, error: '', rec, sent: null, trash: null }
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
      await backToInbox(run)
      eng.emit('changed', accountId)
    } catch (e) { run.sentError = why(e) } // 补拉失败不影响已发出的信，下次重连全量重建
  }
  /* ---------- ④-B 删除落到服务商：回收站 / 软删除 / 恢复 / 彻底删除 ----------
     铁律：宁可什么都不做，也不做「可能丢信」的半件事。
     · 有回收站 → 先 UID COPY 过去，再清原件；COPY 没成功就整批放弃（绝不先删后拷）。
     · 服务商不支持 UIDPLUS → 原件只打 \Deleted 标记，不发裸 EXPUNGE：
       那会连坐同箱里用户在网页端标了待删还没清除的其它信，那是真实的数据丢失。
     · 没有回收站 → 同样只打标记，信还在邮箱里，网页端随时能收回。 */
  const REF_MAX = 200
  const TRASH_FETCH_MAX = Number(process.env.MAILMSG_TRASH_MAX) || 200
  const normRefs = refs => (Array.isArray(refs) ? refs : [])
    .map(r => ({
      account: String((r && r.account) || ''), folder: String((r && r.folder) || ''), uid: Number(r && r.uid),
      ...(r && r.sourceFolder ? { sourceFolder: String(r.sourceFolder) } : {}),
    }))
    .filter(r => r.folder && Number.isInteger(r.uid) && r.uid > 0)
  const refsLimit = refs => Array.isArray(refs) && refs.length > REF_MAX
    ? { code: 'REFS_LIMIT', error: `单次最多操作 ${REF_MAX} 封邮件，请分批处理` }
    : null
  const refsOwnedBy = (accountId, refs) => !refs.some(r => r.account && r.account !== accountId)
  const mismatch = () => ({ code: 'ACCOUNT_MISMATCH', error: '邮件引用已过期或不属于当前账户，请刷新回收站后重试' })
  // 只允许动本引擎同步过的文件夹：既挡住任意 mailbox 名探测，也保证 UID 属于这个账户自己的邮箱
  const knownBox = (run, folder) => folder === 'INBOX' || (!!run.sent && folder === run.sent)
  const active = run => !!run && !run.stopped && !!run.client && run.status === 'ready'
  const uidplusOf = run => run.client.capabilities.has('UIDPLUS')
  // 只取信头：删除/恢复要靠 Message-ID 认出搬走的是哪一封，为这个重传整封不划算。
  // imapflow 的 mailbox 锁不可重入，故本函数不加锁——调用方必须先 withBox 进来（嵌套即死锁）
  const headsOf = async (client, folder, range) => {
    const out = []
    for await (const m of client.fetch(range, { uid: true, flags: true, headers: true }, { uid: true })) {
      if (m.headers) out.push(recordOf(folder, m.uid, m.flags || [], parse(m.headers).headers, { synced: false }))
    }
    return out
  }
  const withBox = async (client, folder, fn) => { const lock = await client.getMailboxLock(folder); try { return await fn() } finally { lock.release() } }
  // 没有 UIDPLUS 就做不到「只清点名的这几封」（裸 EXPUNGE 连坐全箱），退化成只打标记
  const expungeOrFlag = async (client, set, uidplus) => {
    if (uidplus && await client.messageDelete(set, { uid: true })) return
    await client.messageFlagsAdd(set, ['\\Deleted'], { uid: true })
  }
  const mailboxMetaOf = async (client, folder) => withBox(client, folder, async () => {
    const mb = await client.mailboxOpen(folder)
    return { uidNext: Number(mb.uidNext) || 0, uidValidity: Number(mb.uidValidity) || 0 }
  })
  const uidNextOf = async (client, folder) => (await mailboxMetaOf(client, folder)).uidNext
  const copiedRefs = async (client, source, dest, next, found, copied) => {
    const map = copied && copied.uidMap instanceof Map ? copied.uidMap : new Map()
    const movedTo = [], missing = [], used = new Set(), claimedBySource = new Map()
    for (const rec of found) {
      const dst = Number(map.get(rec.uid)) || 0
      if (dst >= next && dst > 0) {
        movedTo.push({ folder: dest, uid: dst, sourceFolder: source }); used.add(dst); claimedBySource.set(rec.uid, dst)
      } else missing.push(rec)
    }
    if (missing.length) {
      const candidates = (await withBox(client, dest, () => headsOf(client, dest, `${Math.max(1, next)}:*`)))
        .filter(r => r.uid >= next && !r.flags.includes('\\Deleted') && !used.has(r.uid))
      for (const rec of missing) {
        const matches = candidates.filter(r => r.messageId === rec.messageId && !used.has(r.uid))
        if (matches.length === 1 && missing.filter(r => r.messageId === rec.messageId).length === 1) {
          movedTo.push({ folder: dest, uid: matches[0].uid, sourceFolder: source }); used.add(matches[0].uid); claimedBySource.set(rec.uid, matches[0].uid)
        }
      }
      await client.mailboxOpen(source)
    }
    return { movedTo, lost: found.filter(r => !claimedBySource.has(r.uid)) }
  }
  const serialize = (run, fn) => {
    const task = (run.queue || Promise.resolve()).catch(() => {}).then(fn)
    run.queue = task
    return task
  }
  const deleteMessagesRun = async (accountId, refs, run) => {
    if (!run || run.stopped) return { code: 'ACCOUNT_NOT_FOUND' }
    if (!active(run)) return { code: 'SYNC_OFF' }
    if (refsLimit(refs)) return refsLimit(refs)
    const list = normRefs(refs)
    if (!list.length) return { code: 'REFS_MISSING' }
    if (!refsOwnedBy(accountId, list)) return mismatch()
    const byFolder = new Map()
    for (const r of list) {
      if (!knownBox(run, r.folder)) return { code: 'NOT_FOUND', error: `不支持删除「${r.folder}」里的信` }
      if (!byFolder.has(r.folder)) byFolder.set(r.folder, [])
      byFolder.get(r.folder).push(r.uid)
    }
    const uidplus = uidplusOf(run)
    const moved = [], results = []
    const pending = new Set(list.map(r => `${r.folder}:${r.uid}`))
    let taken = 0
    const partialOut = async (error, failed) => {
      await backToInbox(run)
      eng.emit('changed', accountId)
      return { mode: run.trash ? 'trash' : 'soft', deleted: taken, moved, results, partial: true, failed, error }
    }
    try {
      for (const [folder, uids] of byFolder) {
        const set = uids.join(',')
        const meta = run.trash ? await mailboxMetaOf(run.client, run.trash) : { uidNext: 0, uidValidity: 0 }
        const next = meta.uidNext
        const prepared = await withBox(run.client, folder, async () => {
          const found = await headsOf(run.client, folder, set)
          if (found.length !== uids.length) return { error: `有 ${uids.length - found.length} 封在服务商侧已不存在，未做任何改动` }
          if (!run.trash) {
            await run.client.messageFlagsAdd(set, ['\\Deleted'], { uid: true })
            return { movedTo: found.map(rec => ({ folder, uid: rec.uid })), removed: found.map(rec => ({ folder, uid: rec.uid })), soft: true }
          }
          const copied = await run.client.messageCopy(set, run.trash, { uid: true })
          if (!copied) return { code: 'COPY_FAILED', error: `复制到回收站「${run.trash}」未成功，已放弃删除` }
          return { found, copied }
        })
        if (prepared.error) {
          const failed = uids.map(uid => ({ folder, uid }))
          results.push({ folder, status: 'failed', deleted: 0, moved: [], failed })
          return taken ? partialOut(`部分完成：${prepared.error}`, failed) : { code: prepared.code || 'NOT_FOUND', error: prepared.error }
        }
        const job = prepared.soft ? prepared : { ...prepared, lost: [] }
        if (!prepared.soft) {
          const { movedTo, lost } = await copiedRefs(run.client, folder, run.trash, next, prepared.found, prepared.copied)
          job.movedTo = movedTo; job.lost = lost; job.soft = !uidplus
          job.removed = prepared.found.filter(r => !lost.some(x => x.uid === r.uid)).map(r => ({ folder, uid: r.uid }))
          rememberOrigins(accountId, meta.uidValidity, job.movedTo)
          if (job.removed.length) await withBox(run.client, folder, () => expungeOrFlag(run.client, job.removed.map(r => r.uid).join(','), uidplus))
        }
        moved.push(...job.movedTo)
        taken += job.removed.length
        for (const { uid } of job.removed) {
          const i = run.raw.findIndex(m => m.folder === folder && m.uid === uid)
          if (i < 0) continue
          const [rec] = run.raw.splice(i, 1)
          if (job.soft) run.deleted.push(rec)
        }
        for (const { uid } of job.removed) pending.delete(`${folder}:${uid}`)
        results.push({
          folder, status: job.lost.length ? 'partial' : prepared.soft ? 'soft' : 'moved',
          deleted: job.removed.length, moved: job.movedTo,
          failed: job.lost.map(r => ({ folder, uid: r.uid })),
        })
        if (job.lost.length) {
          return partialOut('部分完成：部分邮件无法确认回收站中的新位置，源件已保留，请刷新后重试', job.lost.map(r => ({ folder, uid: r.uid })))
        }
      }
      await backToInbox(run)
      eng.emit('changed', accountId)
      return { mode: run.trash ? 'trash' : 'soft', deleted: taken, moved, results }
    } catch (e) {
      if (taken) return partialOut('部分完成：邮件服务中途断开，已完成部分可撤销，其余请刷新后重试', [...pending].map(key => {
        const i = key.indexOf(':'); return { folder: key.slice(0, i), uid: Number(key.slice(i + 1)) }
      }))
      await backToInbox(run)
      return { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) }
    }
  }
  const restoreMessagesRun = async (accountId, refs, run) => {
    if (!run || run.stopped) return { code: 'ACCOUNT_NOT_FOUND' }
    if (!active(run)) return { code: 'SYNC_OFF' }
    if (refsLimit(refs)) return refsLimit(refs)
    const list = normRefs(refs)
    if (!list.length) return { code: 'REFS_MISSING' }
    if (!refsOwnedBy(accountId, list)) return mismatch()
    const own = String(run.rec.email || '').toLowerCase()
    const uidplus = uidplusOf(run)
    const unflag = new Map() // folder → uids：原件只是打了 \Deleted，揭掉标记即复原
    const addUnflag = (folder, uid) => {
      const arr = unflag.get(folder) || []
      if (!arr.includes(uid)) { arr.push(uid); unflag.set(folder, arr) }
    }
    const fromTrash = []
    for (const r of list) {
      if (run.trash && r.folder === run.trash) {
        if (r.sourceFolder && !knownBox(run, r.sourceFolder)) return { code: 'NOT_FOUND', error: `不支持恢复到「${r.sourceFolder}」` }
        fromTrash.push(r)
        continue
      }
      if (knownBox(run, r.folder) && run.deleted.some(m => m.folder === r.folder && m.uid === r.uid)) { addUnflag(r.folder, r.uid); continue }
      // 没打标记的信不做「恢复」：为它跑一遍清除等于替用户删掉没让删的信
      return { code: 'NOT_DELETED', error: `「${r.folder}」里的这封并没有被标记删除，未做任何改动` }
    }
    try {
      // 第一步只读：先定好每封回收站的信回哪个箱再动手——回收站的锁不能套原箱的锁
      const trashRead = fromTrash.length ? await withBox(run.client, run.trash, async () => {
        const mb = await run.client.mailboxOpen(run.trash)
        const uidValidity = Number(mb.uidValidity) || 0
        const recs = await headsOf(run.client, run.trash, fromTrash.map(r => r.uid).join(','))
        return { recs, uidValidity }
      }) : { recs: [], uidValidity: 0 }
      const trashRecs = trashRead.recs
      if (trashRecs.length !== fromTrash.length) return { code: 'NOT_FOUND', error: `回收站里有 ${fromTrash.length - trashRecs.length} 封已不存在，未做任何改动` }
      const groups = new Map() // 目的地 → 需 COPY 回去的回收站记录
      const leftovers = [] // 原件已靠揭标记复原，回收站里那封是多余的副本
      for (const rec of trashRecs) {
        const ref = fromTrash.find(r => r.uid === rec.uid)
        const origin = ref && ref.sourceFolder ? ref.sourceFolder : originOf(accountId, trashRead.uidValidity, rec.uid)
        // 无 UIDPLUS 的删除没真清原件：它就在原箱里躺着。揭掉标记比「再拷一份回来」诚实——后者会在收件箱留下同一封的两份
        const soft = run.deleted.find(x => x.folder !== run.trash && x.messageId === rec.messageId && (!origin || x.folder === origin))
        if (soft) { leftovers.push(rec.uid); addUnflag(soft.folder, soft.uid) }
        else {
          const dest = origin || (rec.from.address === own && run.sent ? run.sent : 'INBOX')
          if (!knownBox(run, dest)) return { code: 'NOT_FOUND', error: `不支持恢复到「${dest}」` }
          const arr = groups.get(dest) || []
          arr.push(rec)
          groups.set(dest, arr)
        }
      }
      const nexts = new Map()
      for (const dest of groups.keys()) nexts.set(dest, await uidNextOf(run.client, dest))
      for (const [folder, uids] of unflag) {
        await withBox(run.client, folder, () => run.client.messageFlagsRemove(uids.join(','), ['\\Deleted'], { uid: true }))
        for (const uid of uids) {
          const i = run.deleted.findIndex(m => m.folder === folder && m.uid === uid)
          if (i >= 0) run.raw.push(run.deleted.splice(i, 1)[0])
        }
      }
      const copied = [], failed = []
      let restored = [...unflag.values()].reduce((n, uids) => n + uids.length, 0)
      let copyError = null
      for (const [dest, arr] of groups) {
        const set = arr.map(x => x.uid).join(',')
        const res = await withBox(run.client, run.trash, () => run.client.messageCopy(set, dest, { uid: true }))
        if (!res) { copyError = `复制回「${dest}」未成功，回收站未改动`; break }
        const { movedTo, lost } = await copiedRefs(run.client, run.trash, dest, nexts.get(dest), arr, res)
        const removed = arr.filter(r => !lost.some(x => x.uid === r.uid))
        if (removed.length) await withBox(run.client, run.trash, () => expungeOrFlag(run.client, removed.map(r => r.uid).join(','), uidplus))
        const uids = movedTo.map(r => r.uid)
        if (uids.length) copied.push({ folder: dest, uids })
        restored += removed.length
        for (const rec of removed) run.deleted = run.deleted.filter(x => !(x.folder === run.trash && x.uid === rec.uid))
        forgetOrigins(accountId, trashRead.uidValidity, removed.map(r => r.uid))
        for (const rec of lost) failed.push({ folder: run.trash, uid: rec.uid })
      }
      if (!copyError && leftovers.length) {
        await withBox(run.client, run.trash, () => expungeOrFlag(run.client, leftovers.join(','), uidplus))
        for (const uid of leftovers) run.deleted = run.deleted.filter(x => !(x.folder === run.trash && x.uid === uid))
        forgetOrigins(accountId, trashRead.uidValidity, leftovers)
      }
      if (copyError) return { code: 'COPY_FAILED', error: copyError }
      for (const { folder, uids } of copied) {
        try { await pull(run, run.rec, folder, false, uids) } catch (e) { run.error = why(e) }
      }
      await backToInbox(run)
      eng.emit('changed', accountId)
      return failed.length ? {
        restored, partial: true, failed,
        error: '部分完成：部分邮件无法确认恢复后的新位置，回收站源件已保留，请刷新后重试',
      } : { restored }
    } catch (e) {
      await backToInbox(run)
      return { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) }
    }
  }
  const purgeMessagesRun = async (accountId, refs, run) => {
    if (!run || run.stopped) return { code: 'ACCOUNT_NOT_FOUND' }
    if (!active(run)) return { code: 'SYNC_OFF' }
    if (refsLimit(refs)) return refsLimit(refs)
    const list = normRefs(refs)
    if (!list.length) return { code: 'REFS_MISSING' }
    if (!refsOwnedBy(accountId, list)) return mismatch()
    if (!run.trash || list.some(r => r.folder !== run.trash)) return { code: 'NOT_FOUND', error: '只能彻底删除回收站里的信' }
    // 做不到「只删点名的这几封」就不删：裸 EXPUNGE 会连坐整个回收站
    if (!uidplusOf(run)) return { code: 'PURGE_UNSUPPORTED', error: '该服务商不支持按 UID 精确清除，请在邮箱网页端彻底删除' }
    try {
      const uids = list.map(r => r.uid), set = uids.join(',')
      let purgedValidity = 0
      const job = await withBox(run.client, run.trash, async () => {
        const mb = await run.client.mailboxOpen(run.trash)
        purgedValidity = Number(mb.uidValidity) || 0
        const found = await headsOf(run.client, run.trash, set)
        if (found.length !== uids.length) return { error: `回收站里有 ${uids.length - found.length} 封已不存在，未做任何改动` }
        if (!await run.client.messageDelete(set, { uid: true })) return { error: '彻底删除未被服务商接受', code: 'NETWORK' }
        return null
      })
      if (job) return { code: job.code || 'NOT_FOUND', error: job.error }
      run.deleted = run.deleted.filter(m => !(m.folder === run.trash && uids.includes(m.uid)))
      forgetOrigins(accountId, purgedValidity, uids)
      await backToInbox(run)
      eng.emit('changed', accountId)
      return { purged: uids.length }
    } catch (e) {
      await backToInbox(run)
      return { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) }
    }
  }
  // 回收站清单：服务商回收站里的信（现取，不进同步缓存）+ 只打了标记的原件（无回收站或无 UIDPLUS 时）
  const trashListRun = async accountId => {
    const run = runs.get(accountId)
    if (!run) return { code: 'ACCOUNT_NOT_FOUND' }
    const items = []
    let trashValidity = 0
    if (run.trash && active(run)) {
      try {
        items.push(...await withBox(run.client, run.trash, async () => {
          const mb = await run.client.mailboxOpen(run.trash)
          trashValidity = Number(mb.uidValidity) || 0
          const next = Number(mb.uidNext) || 0
          // 只取最新一段：回收站可能上万封，全量信头一样要耗掉整个连接窗口
          const range = next ? `${Math.max(1, next - TRASH_FETCH_MAX)}:*` : '1:*'
          const recs = await headsOf(run.client, run.trash, range)
          return recs.filter(x => !x.flags.includes('\\Deleted')) // 带标记的是「恢复后没能从回收站清掉的副本」，不再算待找回
        }))
        await backToInbox(run)
      } catch (e) { run.trashError = why(e) } // 列不出回收站不影响收信：错误留档，界面按「取不到」显示
    }
    const byMsg = new Map()
    for (const m of [...run.deleted, ...items]) {
      const key = m.messageId || `<uid${m.uid}@${m.folder}>`
      const group = byMsg.get(key) || { primary: m, refs: [], seen: new Set() }
      if (m.folder === run.trash || group.primary.folder !== run.trash) group.primary = m
      const refKey = `${m.folder}:${m.uid}`
      if (!group.seen.has(refKey)) {
        group.seen.add(refKey)
        const sourceFolder = m.folder === run.trash ? originOf(accountId, trashValidity, m.uid) : ''
        group.refs.push({ folder: m.folder, uid: m.uid, ...(sourceFolder ? { sourceFolder } : {}) })
      }
      byMsg.set(key, group)
    }
    const list = [...byMsg.values()].sort((a, b) => b.primary.date - a.primary.date).slice(0, TRASH_FETCH_MAX)
    return { folder: run.trash || null, items: list.map(({ primary, refs }) => ({ ...hitOf(primary, accountId, []), refs })) }
  }
  // 附件按需下载：不整封重传，只取该 part 的字节（imapflow 会解码 base64/QP 并在超限时停止拉取）
  const attachmentOf = async (accountId, { folder, uid, part }) => {
    const run = runs.get(accountId)
    if (!run || run.stopped || !run.client) return { code: 'SYNC_OFF' }
    // 只允许取本引擎已同步过的文件夹：既挡住任意 mailbox 名探测，也保证 uid 属于该账户自己的邮箱
    // run.deleted 也算：回收站/软删除的信照样能下载附件（点开过的那封就在这里）
    if (!run.raw.some(m => m.folder === folder) && !run.deleted.some(m => m.folder === folder)) return { code: 'NOT_FOUND' }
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
    await backToInbox(run) // 同 syncSent：选中态留在别的 mailbox 就收不到 INBOX 的 EXISTS 推送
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
    if (run.client && !run.stopped && run.status === 'ready' && !run.searchUnsupported) {
      try { out = await imapSearch(run, q) } catch (e) { run.searchError = why(e); out = null }
      // 同 syncSent/attachmentOf 的教训：搜索期间选中态停在别的 mailbox，之后 IDLE 就收不到 INBOX 的 EXISTS 推送
      await backToInbox(run)
    }
    if (out && out.recs.length === 0 && cacheSearch(run.raw, accountId, q).total > 0) {
      run.searchUnsupported = true
      run.searchError = 'SEARCH returned empty while synced mail matched'
    }
    if (!out || run.searchUnsupported) {
      const r = cacheSearch(run.raw, accountId, q, { limit, offset })
      return { account: accountId, source: 'cache', total: r.total, hasMore: offset + limit < r.total, hits: r.hits }
    }
    const byId = new Map(), withoutId = []
    for (const m of out.recs) {
      if (!m.messageId) { withoutId.push(m); continue }
      const prev = byId.get(m.messageId)
      if (!prev || (prev.folder !== 'INBOX' && m.folder === 'INBOX')) byId.set(m.messageId, m)
    }
    const hits = [...byId.values(), ...withoutId].map(m => hitOf(m, accountId, ts)).sort((a, b) => b.ts - a.ts)
    return { account: accountId, source: 'imap', total: hits.length, hasMore: offset + limit < hits.length || out.truncated, hits: hits.slice(offset, offset + limit) }
  }
  // 搜索命中点开：窗口外的信本地没有，按 UID 把那一封补进缓存，再回它所在的完整会话（可继续回信）
  const pullOne = async (accountId, { folder, uid }) => {
    const run = runs.get(accountId)
    if (!run || run.stopped || !run.client) return { code: 'SYNC_OFF' }
    // 与附件同口径：只允许本引擎同步过的文件夹，既挡任意 mailbox 探测，也保证 UID 属于该账户自己的邮箱
    // 回收站也放开：清单只有信头，点开才取全文（会话里的其它信仍来自同步缓存）
    if (folder !== 'INBOX' && folder !== run.sent && folder !== run.trash) return { code: 'NOT_FOUND' }
    try {
      await pull(run, run.rec, folder, false, [Number(uid)])
      // 回收站的信落在 run.deleted（不进主缓存），组会话时临时并进来，才不会「点开了却什么都没有」
      const src = folder === run.trash ? run.deleted : run.raw
      const raw = src.find(m => m.folder === folder && m.uid === Number(uid))
      if (!raw) return { code: 'NOT_FOUND' }
      const { threads } = buildThreads(src === run.raw ? run.raw : [...run.raw, raw], accountId, String(run.rec.email || '').toLowerCase())
      const thread = threads.find(t => t.messages.some(msg => msg.uid === raw.uid && msg.folder === raw.folder))
      return thread ? { thread } : { code: 'NOT_FOUND' }
    } catch (e) {
      return { code: isAuthErr(e) ? 'REAUTH_NEEDED' : 'NETWORK', error: why(e) }
    } finally {
      await backToInbox(run) // 偏差修正：收件箱之外的活干完不交回选中态，IDLE 从此收不到 EXISTS 推送
    }
  }
  return Object.assign(eng, {
    start, stop, forget,
    markRead: (accountId, messageIds) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? undefined : markRead(accountId, messageIds)) : undefined
    },
    syncSent: accountId => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? undefined : syncSent(accountId)) : undefined
    },
    attachmentOf: (accountId, ref) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : attachmentOf(accountId, ref)) : Promise.resolve({ code: 'SYNC_OFF' })
    },
    searchMessages: (accountId, opts) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : searchMessages(accountId, opts)) : Promise.resolve({ code: 'ACCOUNT_NOT_FOUND' })
    },
    pullOne: (accountId, ref) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : pullOne(accountId, ref)) : Promise.resolve({ code: 'SYNC_OFF' })
    },
    deleteMessages: (accountId, refs) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : deleteMessagesRun(accountId, refs, run)) : Promise.resolve({ code: 'ACCOUNT_NOT_FOUND' })
    },
    restoreMessages: (accountId, refs) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : restoreMessagesRun(accountId, refs, run)) : Promise.resolve({ code: 'ACCOUNT_NOT_FOUND' })
    },
    purgeMessages: (accountId, refs) => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : purgeMessagesRun(accountId, refs, run)) : Promise.resolve({ code: 'ACCOUNT_NOT_FOUND' })
    },
    trashList: accountId => {
      const run = runs.get(accountId)
      return run ? serialize(run, () => run.stopped ? { code: 'ACCOUNT_NOT_FOUND' } : trashListRun(accountId)) : Promise.resolve({ code: 'ACCOUNT_NOT_FOUND' })
    },
    rawOf: id => runs.get(id)?.raw || [], status: id => runs.get(id)?.status || 'offline', errorOf: id => runs.get(id)?.error || runs.get(id)?.sentError || '',
  })
}