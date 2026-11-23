/* 回复收件人计算的纯函数层（无浏览器全局，node --test 可测）。

   微信式会话把一封信的 to∪cc 并成群成员，但真实邮件的回信语义不同：
   - 「回复」只回给「你在跟谁说话」——别人的信回给他，自己发出的信（群发副本）回给这封信的主收件人；
   - 「回复全部」才扩到这一封信的全部对手方：发件人 + 原收件人进 To，原抄送保持抄送语义进 Cc。
   所以入参是「被回复的那一封信」的头（live 由服务端 mapper 下发），而不是整条会话的成员表。
   会话成员表只在信头连发件人都没有的异常/旧数据下兜底，确保绝不发空收件人。 */

const clean = v => String(v || '').trim().toLowerCase()
// 客户端把「自己发出的信」统一记成 from:'me'（乐观追加的气泡与已发送回显同口径）。它不是地址，
// 认不出是自己就会把字面量 me 交给 SMTP，服务商只会回「没有收件人」
const SELF = 'me'

/**
 * @param last     被回复的信：{ from, to?:string[], cc?:string[] }（地址大小写不一律归一）
 * @param own      本机账号邮箱（永不作为收件人）
 * @param all      true=回复全部
 * @param members  会话成员地址，仅信头缺发件人时兜底
 * @returns {{ to: string[], cc: string[] }} 恒为数组（后端按数组处理，缺失也不能是 undefined）
 */
export function replyRecipients(last, own, all, members = []) {
  const self = clean(own)
  const from = clean(last && last.from)
  const to = (Array.isArray(last && last.to) ? last.to : []).map(clean).filter(Boolean)
  const cc = (Array.isArray(last && last.cc) ? last.cc : []).map(clean).filter(Boolean)
  const mem = (Array.isArray(members) ? members : []).map(clean).filter(Boolean)
  const seen = new Set([self, SELF]) // 自己永不进收件人：群发副本回信不能发给自己，me 占位更不是地址
  const take = arr => {
    const out = []
    for (const a of arr) if (a && !seen.has(a)) { seen.add(a); out.push(a) } // 跨 To/Cc 也只出现一次
    return out
  }
  if (!from) { // 信头没带发件人（异常或旧数据）：退回会话成员表，宁可发错范围也不发空
    const back = take(all ? mem : mem.slice(0, 1))
    return { to: back.length ? back : take(mem), cc: [] }
  }
  const mine = from === self || from === SELF
  if (!all) {
    const primary = mine ? [...to, ...cc].find(a => a !== self && a !== SELF) : from
    return { to: take(primary ? [primary] : mem.slice(0, 1)), cc: [] }
  }
  return { to: take(mine ? to : [from, ...to]), cc: take(cc) }
}
