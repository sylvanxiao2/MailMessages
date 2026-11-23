/* live 到件通知的决策纯函数。不碰任何浏览器全局（Notification / AudioContext 归 store 侧用），
   所以「哪些信算新、该不该吵用户」能被 node:test 钉死；demo 模式一条也不走这里。 */

export const PERM = { UNSUPPORTED: 'unsupported', DENIED: 'denied', PROMPT: 'prompt', GRANTED: 'granted' }

/** 系统通知权限四态。问不到（无 Notification 全局，如 iOS 非 HTTPS 环境）按不支持处理，
 *  宁可少弹一条，也不能在用户没授权的情况下假装已经开了。 */
export function permState({ supported, permission } = {}) {
  if (!supported) return PERM.UNSUPPORTED
  if (permission === PERM.GRANTED) return PERM.GRANTED
  if (permission === PERM.DENIED) return PERM.DENIED
  return PERM.PROMPT
}

/** 入站新信追踪器：第一次 diff 只把当前快照记成基线、什么都不返回——
 *  一打开应用就被几十封历史邮件轰炸是最容易被忽略的坑（SSE 补拉、页面重载都从这里过）。 */
export function createInboundTracker() {
  let seen = null
  return {
    get baseline() { return seen !== null },
    /** 换账号/解绑/清缓存后调用：新账号的历史信不是新信 */
    reset() { seen = null },
    diff(threads) {
      const fresh = []
      const next = seen === null ? null : seen
      for (const t of threads || []) {
        for (const m of t.messages || []) {
          if (!m || !m.id) continue
          if (next === null) { (seen = seen || new Set()).add(m.id); continue }
          if (next.has(m.id)) continue
          next.add(m.id)
          // 我方发出的（乐观气泡、已发送回显）与落在「已发送」等副本文件夹的一律静默；
          // folder 缺失按 INBOX 处理（老服务端/兜底路径不带该字段）
          const inbound = m.from !== 'me' && (!m.folder || m.folder === 'INBOX')
          if (inbound) fresh.push({ id: m.id, threadId: t.id, from: m.from, subject: m.subject || '(无主题)', folder: m.folder || 'INBOX' })
        }
      }
      if (seen === null) seen = new Set() // 首轮就是空列表：基线成立，后续增量照常判定
      return fresh
    },
  }
}

/** 新信 → 通知计划：按会话聚合（一轮里同一会话来三封只响一次），免打扰会话静默，
 *  tag 取会话 id 让浏览器替换旧通知而不是堆一串。 */
export function planOf(msgs, threads, titleOf) {
  const byId = new Map((threads || []).map(t => [t.id, t]))
  const groups = new Map()
  for (const m of msgs || []) {
    const t = byId.get(m.threadId)
    if (!t || t.muted) continue // 会话已被增量刷新摘掉 → 没有可跳转的目标；免打扰 → 不响
    const g = groups.get(m.threadId) || { threadId: m.threadId, tag: m.threadId, title: (titleOf ? titleOf(t) : '') || m.from || '新邮件', msgs: [] }
    g.msgs.push(m)
    groups.set(m.threadId, g)
  }
  return [...groups.values()].map(g => ({
    threadId: g.threadId,
    tag: g.tag,
    title: g.title,
    count: g.msgs.length,
    body: g.msgs.length > 1 ? `${g.msgs[0].subject} 等 ${g.msgs.length} 封` : g.msgs[0].subject,
  }))
}

/** 正在看这条会话时不通知：气泡本来就会出现在眼前，弹横幅只是打断（与 demo 的 inChat 口径一致） */
export function shouldAlert({ notify, openThreadId, threadId }) {
  return !!notify && openThreadId !== threadId
}
