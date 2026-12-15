const unfold = s => s.replace(/\r\n[ \t]+/g, ' ')
const CRLF = Buffer.from('\r\n')

/* 正文解码全程保持 Buffer，直到确定 charset 才用 TextDecoder 一次性转文本。
   历史实现先把整封 raw toString('utf8')，非 UTF-8（GBK/GB18030）正文与 multipart 切割
   都在已损坏的字符串上进行 —— 中文乱码即由此而来。 */

// RFC 2047 encoded-word（=?charset?B/Q?...?=）：中文主题/发件人名的常态编码；
// 相邻 encoded-word 间的空白按规范忽略
const decodeWords = s => String(s || '')
  .replace(/\?=\s+=\?/g, '?==?')
  .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (whole, cs, enc, data) => {
    try {
      const buf = enc.toUpperCase() === 'B'
        ? Buffer.from(data, 'base64')
        : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
      return new TextDecoder(String(cs).toLowerCase()).decode(buf)
    } catch { return whole }
  })

/** body 段 Buffer → 文本：base64 / quoted-printable 先还原字节，再按 charset 解码；
    7bit/8bit 直接按 charset 解原始字节（GBK 等必须走这条路，不可先 toString） */
const decodeBody = (buf, cte, charset) => {
  const enc = String(cte || '').trim().toLowerCase()
  let bytes = buf
  if (enc === 'base64') {
    bytes = Buffer.from(buf.toString('latin1').replace(/\s+/g, ''), 'base64')
  } else if (enc === 'quoted-printable') {
    const s = buf.toString('latin1').replace(/\r\n/g, '\n').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    bytes = Buffer.from(s, 'latin1')
  }
  try { return new TextDecoder(String(charset || 'utf-8').toLowerCase()).decode(bytes) } catch { return bytes.toString('utf8') }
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

// 头部默认按 UTF-8 读：encoded-word 是纯 ASCII 不受影响，而直接写原始 UTF-8 中文主题/发件人名的
// 服务商（QQ/163 等）也常见，按 latin1 读会整片乱码；确实不是合法 UTF-8（GBK 原始字节）才回退 latin1
const headBufToText = b => {
  try { return unfold(new TextDecoder('utf-8', { fatal: true }).decode(b)) } catch { return unfold(b.toString('latin1')) }
}
const headOf = hb => {
  const headers = new Map()
  for (const line of headBufToText(hb).split('\r\n')) {
    const m = line.match(/^([^:]+):(.*)$/)
    if (m) headers.set(m[1].toLowerCase().trim(), decodeWords(m[2].trim()))
  }
  return headers
}
const dispName = h => decodeWords((String(h || '').match(/filename="?([^";\r\n]+)"?/i) || [])[1] || '')

const idxOf = (buf, needle, from = 0) => buf.indexOf(needle, from)
/** 段缓冲 → { headBuf, bodyBuf }；无头部分隔的序言/结语段返回 null */
const splitHead = seg => {
  const sep = Buffer.from('\r\n\r\n')
  const i = idxOf(seg, sep)
  if (i < 0) return null
  return { head: seg.slice(0, i), body: seg.slice(i + 4) }
}
const trimTailCRLF = seg => {
  if (seg.length >= 2 && seg[seg.length - 2] === 0x0d && seg[seg.length - 1] === 0x0a) return seg.slice(0, -2)
  if (seg.length >= 1 && seg[seg.length - 1] === 0x0a) return seg.slice(0, -1)
  return seg
}
/** 在字节层按 boundary 切分 multipart：返回各段 Buffer（不含 boundary 行） */
const splitParts = (buf, boundary) => {
  const marker = Buffer.from('--' + boundary)
  const positions = []
  let p = buf.indexOf(marker)
  while (p !== -1) { positions.push(p); p = buf.indexOf(marker, p + marker.length) }
  const parts = []
  for (let i = 0; i < positions.length; i++) {
    const start = positions[i] + marker.length
    if (buf[start] === 0x2d && buf[start + 1] === 0x2d) break // 结束标记 --
    let segStart = start
    if (buf[start] === 0x0d && buf[start + 1] === 0x0a) segStart = start + 2
    else if (buf[start] === 0x0a) segStart = start + 1
    const end = i + 1 < positions.length ? positions[i + 1] : buf.length
    parts.push(trimTailCRLF(buf.slice(segStart, end)))
  }
  return parts
}

/** 递归走进嵌套 multipart：带附件的邮件绝大多数是 mixed → alternative + 附件，
    只数顶层边界会把 alternative 整段跳过（既不是 text/* 也不是 attachment）→ 正文丢失。
    alternative 的 plain 通常在前，「首个 text/plain 胜出」即保留纯文本优先。 */
const collect = (body, head, out, top) => {
  const headers = head instanceof Map ? head : headOf(head)
  const ct = headers.get('content-type') || (top ? 'text/plain' : '')
  const cte = headers.get('content-transfer-encoding') || ''
  const charset = (ct.match(/charset="?([\w-]+)"?/i) || [])[1]
  const disp = headers.get('content-disposition') || ''
  const mb = ct.match(/boundary="?([^";]+)"?/i)
  if (/^multipart\//i.test(ct) && mb) {
    for (const seg of splitParts(body, mb[1])) {
      const hs = splitHead(seg)
      if (!hs) continue
      collect(hs.body, hs.head, out, false)
    }
    return
  }
  const decoded = () => decodeBody(body, cte, charset)
  if (/attachment/i.test(disp)) out.attachments.push({ name: dispName(disp), size: Buffer.byteLength(decoded()) })
  else if (/^text\/plain/i.test(ct) && out.text == null) out.text = decoded()
  else if (/^text\/html/i.test(ct) && out.html == null) out.html = decoded()
  else if (top) out.text = decoded() // 顶层单段非 multipart（含缺 Content-Type）整封兜底为正文
}

export function parse(raw) {
  // 字符串输入一律视为已解码文本（JS 字符串无 latin1 语义，按 latin1 编码会把中文截成低字节）
  const src = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw), 'utf8')
  const sep = Buffer.from('\r\n\r\n')
  const i = idxOf(src, sep)
  const head = i < 0 ? src : src.slice(0, i)
  const body = i < 0 ? Buffer.alloc(0) : trimTailCRLF(src.slice(i + 4))
  const out = { headers: headOf(head), text: null, html: null, attachments: [] }
  collect(body, head, out, true)
  return out
}
export const header = (raw, name) => parse(raw).headers.get(name.toLowerCase()) || ''
