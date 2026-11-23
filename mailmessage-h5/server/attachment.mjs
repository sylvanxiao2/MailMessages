/* 发信附件的入站校验与映射（纯函数，无 IO / 无网络，node --test 可测）。

   /api/send 收到的是 JSON，附件以 base64 随请求体上行；这里把它校验成 nodemailer 需要的
   { filename, content: Buffer, contentType } 形状，并把住三条线：
   - 体积：单项 + 聚合都不超过 maxBytes（默认对齐按需下载的 MAILMSG_MAX_ATT_BYTES，10MiB）——超限是
     应用层判断，绝不去试发一封注定被服务商退掉的信；
   - 数量：防「一封塞几十个小文件」绕过单项体积；
   - 文件名：剥掉路径分隔与 CR/LF，防伪造出站 MIME 的 Content-Disposition 头。
   字节只在内存里过一遍交给 SMTP，不落盘、不进日志、错误也不回显内容。 */

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024 // MAILMSG_MAX_SEND_BYTES 可覆盖（与收信侧的 MAILMSG_MAX_ATT_BYTES 同量级）
const DEFAULT_MAX_COUNT = 10
const MAX_NAME_LEN = 200

const invalid = message => ({ ok: false, code: 'VALIDATION', message, hint: message })
const MB = n => (n >= 1048576 ? `${Math.round(n / 1048576)}MB` : `${n} 字节`)

// 只留文件名本体：去掉换行（防注入 MIME 头）、去掉路径、去引号、限长
const safeName = raw => String(raw).replace(/[\r\n]/g, '').split(/[\\/]/).pop().replace(/["']/g, '').trim().slice(0, MAX_NAME_LEN)

export function prepareOutboundAttachments(list, { maxBytes = +(process.env.MAILMSG_MAX_SEND_BYTES) || DEFAULT_MAX_BYTES, maxCount = DEFAULT_MAX_COUNT } = {}) {
  if (list === undefined || list === null || list === '') return { ok: true, attachments: [] }
  if (!Array.isArray(list)) return invalid('附件格式不正确')
  if (list.length > maxCount) return { ok: false, code: 'VALIDATION', message: `附件数量超过上限（最多 ${maxCount} 个）`, hint: `一次最多发送 ${maxCount} 个附件，请减少数量` }
  const out = []
  let total = 0
  for (const a of list) {
    if (!a || typeof a !== 'object') return invalid('附件格式不正确')
    if (typeof a.name !== 'string' || !a.name.trim()) return invalid('附件缺少文件名')
    if (typeof a.content !== 'string' || !a.content) return invalid('附件缺少内容')
    const buf = Buffer.from(a.content, 'base64')
    const name = safeName(a.name)
    if (!name) return invalid('附件文件名无效')
    if (buf.length > maxBytes) return { ok: false, code: 'ATTACHMENT_TOO_LARGE', message: `附件 ${name} 超过 ${MB(maxBytes)} 上限`, hint: `附件过大（上限 ${MB(maxBytes)}），请压缩或改用邮箱网页端发送` }
    total += buf.length
    if (total > maxBytes) return { ok: false, code: 'ATTACHMENT_TOO_LARGE', message: `附件总大小超过 ${MB(maxBytes)} 上限`, hint: `附件总大小过大（上限 ${MB(maxBytes)}），请减少或压缩后重试` }
    out.push({ filename: name, content: buf, ...(typeof a.type === 'string' && a.type ? { contentType: a.type } : {}) })
  }
  return { ok: true, attachments: out }
}
