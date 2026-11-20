const unfold = s => s.replace(/\r\n[ \t]+/g, ' ')
export function parse(raw) {
  const src = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw
  const i = src.indexOf('\r\n\r\n')
  const head = unfold(i < 0 ? src : src.slice(0, i))
  let body = i < 0 ? '' : src.slice(i + 4)
  const headers = new Map()
  for (const line of head.split('\r\n')) {
    const m = line.match(/^([^:]+):(.*)$/)
    if (m) headers.set(m[1].toLowerCase().trim(), m[2].trim())
  }
  const ct = headers.get('content-type') || 'text/plain'
  let text = null, html = null
  const attachments = []
  const dispName = h => (h.match(/filename="?([^";\r\n]+)"?/i) || [])[1] || ''
  const mb = ct.match(/boundary="?([^";]+)"?/i)
  if (/^multipart\//i.test(ct) && mb) {
    for (const part of body.split('--' + mb[1])) {
      const pi = part.indexOf('\r\n\r\n')
      if (pi < 0) continue
      const phead = part.slice(0, pi).toLowerCase(), pbody = part.slice(pi + 4).replace(/\r\n$/, '')
      if (phead.includes('content-disposition: attachment')) attachments.push({ name: dispName(phead), size: Buffer.byteLength(pbody) })
      else if (phead.includes('text/plain') && text == null) text = pbody
      else if (phead.includes('text/html') && html == null) html = pbody
    }
  } else if (/content-disposition:\s*attachment/i.test(head)) attachments.push({ name: dispName(head.toLowerCase()), size: Buffer.byteLength(body) })
  else if (/text\/html/i.test(ct)) html = body
  else text = body
  return { headers, text, html, attachments }
}
export const header = (raw, name) => parse(raw).headers.get(name.toLowerCase()) || ''