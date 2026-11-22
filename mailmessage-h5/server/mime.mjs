const unfold = s => s.replace(/\r\n[ \t]+/g, ' ')
// RFC 2047 encoded-word（=?charset?B/Q?...?=）：中文主题/发件人名的常态编码；
// 相邻 encoded-word 间的空白按规范忽略
const decodeWords = s => String(s || '')
  .replace(/\?=\s+=\?/g, '?==?')
  .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (whole, cs, enc, data) => {
    try {
      const buf = enc.toUpperCase() === 'B'
        ? Buffer.from(data, 'base64')
        : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
      return new TextDecoder(cs.toLowerCase()).decode(buf)
    } catch { return whole }
  })
const decodeBody = (body, cte, charset) => {
  const enc = String(cte || '').trim().toLowerCase()
  let buf
  if (enc === 'base64') buf = Buffer.from(body.replace(/\s+/g, ''), 'base64')
  else if (enc === 'quoted-printable') buf = Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
  else return body
  try { return new TextDecoder(charset || 'utf-8').decode(buf) } catch { return buf.toString('utf8') }
}
/** 附件清单以服务商返回的 BODYSTRUCTURE 为准：n.part 就是 IMAP section 号，而按需下载要用的正是它
    （自研解析只能数顶层边界，嵌套 multipart 既漏附件也漏正文，编号还可能与服务端对不上）。
    整封即附件（单节点非文本邮件）没有编号，正文段按 IMAP 惯例用 TEXT。 */
export const attachmentsOf = node => {
  const out = []
  const walk = n => {
    if (!n) return
    if (n.childNodes) { for (const c of n.childNodes) walk(c); return }
    const name = String((n.dispositionParameters && n.dispositionParameters.filename) || (n.parameters && (n.parameters.name || n.parameters.filename)) || '')
    const type = String(n.type || 'application/octet-stream').toLowerCase()
    const disp = String(n.disposition || '').toLowerCase()
    // 与旧解析同口径：attachment 才算附件；省略 disposition 但带文件名的非文本段也认（真实客户端常见省略）
    if (disp === 'attachment' || (!disp && name && !type.startsWith('text/'))) {
      out.push({ part: n.part || 'TEXT', name: name || `attachment${out.length + 1}`, type, size: Number(n.size) || 0 })
    }
  }
  walk(node)
  return out
}
export function parse(raw) {
  const src = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw
  const i = src.indexOf('\r\n\r\n')
  const head = unfold(i < 0 ? src : src.slice(0, i))
  let body = i < 0 ? '' : src.slice(i + 4)
  const headers = new Map()
  for (const line of head.split('\r\n')) {
    const m = line.match(/^([^:]+):(.*)$/)
    if (m) headers.set(m[1].toLowerCase().trim(), decodeWords(m[2].trim()))
  }
  const ct = headers.get('content-type') || 'text/plain'
  const cte = headers.get('content-transfer-encoding') || ''
  const charset = (ct.match(/charset="?([\w-]+)"?/i) || [])[1]
  let text = null, html = null
  const attachments = []
  const dispName = h => decodeWords((h.match(/filename="?([^";\r\n]+)"?/i) || [])[1] || '')
  const mb = ct.match(/boundary="?([^";]+)"?/i)
  if (/^multipart\//i.test(ct) && mb) {
    for (const part of body.split('--' + mb[1])) {
      const pi = part.indexOf('\r\n\r\n')
      if (pi < 0) continue
      const pheadRaw = part.slice(0, pi)
      const phead = pheadRaw.toLowerCase()
      const pcte = (phead.match(/content-transfer-encoding:\s*([\w-]+)/) || [])[1]
      const pcs = (phead.match(/charset="?([\w-]+)"?/) || [])[1]
      const pbody = part.slice(pi + 4).replace(/\r\n$/, '')
      if (phead.includes('content-disposition: attachment')) attachments.push({ name: dispName(pheadRaw), size: Buffer.byteLength(decodeBody(pbody, pcte, pcs)) })
      else if (phead.includes('text/plain') && text == null) text = decodeBody(pbody, pcte, pcs)
      else if (phead.includes('text/html') && html == null) html = decodeBody(pbody, pcte, pcs)
    }
  } else if (/content-disposition:\s*attachment/i.test(head)) attachments.push({ name: dispName(head), size: Buffer.byteLength(decodeBody(body, cte, charset)) })
  else if (/text\/html/i.test(ct)) html = decodeBody(body.replace(/\r\n$/, ''), cte, charset)
  else text = decodeBody(body.replace(/\r\n$/, ''), cte, charset)
  return { headers, text, html, attachments }
}
export const header = (raw, name) => parse(raw).headers.get(name.toLowerCase()) || ''