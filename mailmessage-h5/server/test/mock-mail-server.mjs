import net from 'node:net'
import { parse } from '../mime.mjs'
export const mail = ({ from = 'Peer <peer@x.com>', to = 'me@x.com', subject = 'Hi', mid = '<m1@x>', extra = [], body = 'hello', date = 'Thu, 19 Nov 2026 01:00:00 +0000' }) =>
  [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: ${date}`, `Message-ID: ${mid}`, ...extra, 'Content-Type: text/plain', '', body, ''].join('\r\n')
// 附件夹具用可校验的二进制（非 ASCII），base64 往返一旦错位就能被发现
export const ATTACH_BYTES = Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) % 256))
const attachMail = () => {
  const b64 = ATTACH_BYTES.toString('base64').replace(/(.{76})/g, '$1\r\n')
  return ['From: Peer <peer@x.com>', 'To: me@x.com, b@x.com', 'Subject: 周末徒步', 'Date: Thu, 19 Nov 2026 01:00:00 +0000', 'Message-ID: <m3@x>',
    'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="MB1"', '',
    '--MB1', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 7bit', '', '路线见附件', '',
    '--MB1', 'Content-Type: application/pdf', 'Content-Transfer-Encoding: base64', 'Content-Disposition: attachment; filename="route.pdf"', '', b64, '',
    '--MB1--', ''].join('\r\n')
}
// ---------- MIME 结构：真实服务商按 BODYSTRUCTURE 的 part 号提供分片下载（BODY[n]<offset.len>），
// mock 不应答这两种请求，附件下载就无从测试
const splitMime = raw => {
  const i = raw.indexOf('\r\n\r\n')
  const head = i < 0 ? raw : raw.slice(0, i)
  const body = i < 0 ? '' : raw.slice(i + 4)
  const ct = (/^content-type:\s*([^\r\n]+)/im.exec(head) || [])[1] || 'text/plain'
  const [type = 'text', sub = 'plain'] = ct.split(';')[0].trim().toLowerCase().split('/')
  const bnd = (/boundary="?([^";\r\n]+)"?/i.exec(ct) || [])[1]
  if (type === 'multipart' && bnd) {
    const children = body.split('--' + bnd).slice(1, -1)
      .map(c => splitMime(c.replace(/^\r\n/, '').replace(/\r\n$/, '')))
    return { type, sub, children }
  }
  return {
    type, sub, body, head,
    enc: ((/content-transfer-encoding:\s*([\w-]+)/i.exec(head) || [])[1] || '7bit').trim().toLowerCase(),
    disp: ((/content-disposition:\s*([\w-]+)/i.exec(head) || [])[1] || '').toLowerCase(),
    fname: (/filename="?([^";\r\n]+)"?/i.exec(head) || [])[1] || '',
  }
}
// part 号：根 multipart 无号，子节点自 1 起（1、2、1.1…），与 IMAP section 编号一致
const mimeTree = raw => {
  const root = splitMime(raw)
  const parts = new Map()
  const walk = (n, path) => {
    if (n.children) { n.children.forEach((c, i) => walk(c, path ? `${path}.${i + 1}` : String(i + 1))); return }
    if (path) parts.set(path, n)
  }
  walk(root, '')
  return { root, parts }
}
const q = v => `"${String(v).replace(/["\\]/g, '\\$1')}"`
// 服务商 SEARCH 的匹配口径：解码后的信头与正文做大小写不敏感子串匹配。
// 不拿 raw 比：base64/QUOTED-PRINTABLE 的正文在 raw 里根本不存在明文，那样「搜不到」就成了假象
const fieldsOf = m => {
  const p = parse(m.raw)
  const h = p.headers
  const from = (h.get('from') || '').toLowerCase()
  const to = [(h.get('to') || ''), (h.get('cc') || '')].join(' ').toLowerCase()
  const subject = (h.get('subject') || '').toLowerCase()
  const body = (p.text || '').toLowerCase()
  return { subject, body, from, to, all: [subject, from, to, body].join('\n') }
}
// 只实现 TEXT/SUBJECT/BODY/FROM/TO 这五种字符串条件（全部 AND）。认不出的条件回 BAD：
// 引擎把 BAD 当「服务商答不了」而回落缓存搜，若这里退化成「忽略该条件」就会搜出错信
const criteriaOf = cond => {
  const pairs = []
  let rest = String(cond || '')
  for (;;) {
    rest = rest.replace(/^\s+/, '')
    if (!rest) return pairs.length ? pairs : null
    const m = rest.match(/^(TEXT|SUBJECT|BODY|FROM|TO)\s+"((?:[^"\\]|\\.)*)"/i)
    if (!m) return null
    const value = m[2].replace(/\\(.)/g, '$1').toLowerCase()
    if (!value) return null
    pairs.push({ key: m[1].toUpperCase(), value })
    rest = rest.slice(m[0].length)
  }
}
const matchedBy = (pairs, m) => pairs.every(({ key, value }) => {
  const f = fieldsOf(m)
  const hay = key === 'TEXT' ? f.all : key === 'SUBJECT' ? f.subject : key === 'BODY' ? f.body : key === 'FROM' ? f.from : f.to
  return hay.includes(value)
})
// 字段序按 imapflow parseBodystructure 的读法：type sub params id desc enc size [lines] md5 disposition lang
const bstruct = n => {
  if (n.children) return `(${n.children.map(bstruct).join(' ')} ${q(n.sub.toUpperCase())})`
  const params = n.type === 'text' ? '("CHARSET" "UTF-8")' : n.fname ? `("NAME" ${q(n.fname)})` : 'NIL'
  const disp = n.disp ? `(${q(n.disp.toUpperCase())} (${q('FILENAME')} ${q(n.fname)}))` : 'NIL'
  const lines = n.type === 'text' ? `${n.body.split('\r\n').length} ` : ''
  return `(${q(n.type.toUpperCase())} ${q(n.sub.toUpperCase())} ${params} NIL NIL ${q(n.enc.toUpperCase())} ${Buffer.byteLength(n.body)} ${lines}NIL ${disp} NIL)`
}
// section（小写）→ 该段原始字节（未解码，与服务商一致）：'' 整封、HEADER、TEXT、n、n.MIME
const sectionData = (raw, section) => {
  const { root, parts } = mimeTree(raw)
  if (!section) return Buffer.from(raw, 'utf8')
  if (section === 'header') return Buffer.from(raw.slice(0, raw.indexOf('\r\n\r\n') + 4), 'utf8')
  if (section === 'text') {
    const leaf = n => (n.children ? n.children.map(leaf).join('') : n.body)
    return Buffer.from(leaf(root), 'utf8')
  }
  const mime = /\.mime$/.test(section)
  const n = parts.get(mime ? section.slice(0, -5) : section)
  if (!n) return null
  return Buffer.from(mime ? n.head + '\r\n\r\n' : n.body, 'utf8')
}
// FETCH 项表：空格分隔，但括号/方括号内的空格属项自身（如 BODY[HEADER.FIELDS (SUBJECT)]）
const parseItems = s => {
  const out = []
  let depth = 0, cur = ''
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    if (ch === ' ' && depth <= 0) { if (cur) out.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur) out.push(cur)
  return out
}
// uidBase：同 UIDVALIDITY 下重启时续接编号——真实服务商的 UID 单调递增，客户端按水位增量拉；
// 复用旧编号会让重启后注入的新邮件落在水位之下，永远拉不到
// mailbox：整体替换默认夹具（自定 UID/日期/信封，用于「同步窗口外的信」这类场景），缺哪个箱就用默认那个；键为 INBOX / Sent / Trash
// folders：暴露哪些 mailbox。除 INBOX 外，名字命中 TRASH_NAMES 的算回收箱，其余算「已发送」的别名
// searchUnsupported：SEARCH 一律回 BAD，用来验服务商不支持搜索时引擎回落缓存搜
// copyUnsupported：COPY 一律回 NO，用来验「搬不进回收站就不许删」
// caps：能力声明。默认带 UIDPLUS（按 UID 精确 EXPUNGE）与 SPECIAL-USE（LIST 报 \Sent/\Trash），
// 真实服务商基本如此；缺这些能力的降级路径用 caps 选项单独造
const DEFAULT_CAPS = ['IMAP4rev1', 'IDLE', 'UIDPLUS', 'SPECIAL-USE']
// 「已删除」在各服务商的名字：出现在 folders 里即按回收箱夹具填内容
const TRASH_NAMES = ['Trash', '[Gmail]/Trash', '已删除', 'Deleted Messages']
export function startMock({ imapPort = 0, smtpPort = 0, folders = ['INBOX', 'Sent'], uidBase = 0, mailbox = null, searchUnsupported = false, searchEmpty = false, copyUnsupported = false, caps = DEFAULT_CAPS, beforeCommand = null, omitCopyuid = false, copyFailAt = 0 } = {}) {
  const opts = { searchUnsupported, searchEmpty, copyUnsupported }
  let copiesBeforeFailure = copyFailAt
  const capLine = caps.join(' ')
  const defaults = {
    INBOX: [
      { uid: 1 + uidBase, flags: new Set(), raw: mail({}) },
      { uid: 2 + uidBase, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<m2@x>', extra: ['In-Reply-To: <m1@x>'] }) },
      { uid: 3 + uidBase, flags: new Set(), raw: attachMail() },
    ],
    Sent: [{ uid: 1 + uidBase, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<s1@x>' }) }],
    Trash: [],
  }
  const all = mailbox ? { INBOX: mailbox.INBOX || defaults.INBOX, Sent: mailbox.Sent || defaults.Sent, Trash: mailbox.Trash || defaults.Trash } : defaults
  // folders 选项：仅暴露列出的 mailbox；回收箱按名字认，其余非 INBOX 的名字视为「已发送」的别名（真实服务商各异：Sent / Sent Messages / 已发送）
  const trashName = folders.find(f => TRASH_NAMES.includes(f))
  const sentName = folders.find(f => f !== 'INBOX' && f !== trashName)
  const boxes = {}
  if (folders.includes('INBOX')) boxes.INBOX = all.INBOX
  if (sentName) boxes[sentName] = all.Sent
  if (trashName) boxes[trashName] = all.Trash
  const roleFlag = name => (name === sentName ? '\\Sent' : name === trashName ? '\\Trash' : null)
  const uidNext = list => Math.max(0, ...list.map(x => x.uid)) + 1 // 空箱时 Math.max() 是 -Infinity
  let uidValidity = 1, failAuth = false, idleTag = 'idle'
  const sent = [], storeLog = [], idleSockets = new Set(), sockets = new Set()
  const track = sock => { sockets.add(sock); sock.on('error', () => {}); sock.on('close', () => sockets.delete(sock)) }
  // IMAP sequence-set：逗号分隔，每项 n / n:m / n:* / *；n:* 为 n..max（n>max 时为空）
  const matchSeq = (set, val, max) => set.split(',').some(item => {
    if (item === '*') return val === max
    const [a, b] = item.split(':')
    const n = a === '*' ? max : Number(a)
    if (b === undefined) return val === n
    if (b === '*') return val >= n && val <= max
    const m = Number(b)
    return val >= Math.min(n, m) && val <= Math.max(n, m)
  })
  const imap = net.createServer(sock => {
    track(sock)
    sock.on('close', () => { idleSockets.delete(sock); sock.selected = null }) // IDLE 客户端断开即清理，inject 不再写死 socket
    let box = null, buf = ''
    const send = s => sock.write(s + '\r\n')
    send(`* OK [CAPABILITY ${capLine}] mock ready`)
    sock.on('data', async d => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (line.toUpperCase() === 'DONE') { idleSockets.delete(sock); send(`${idleTag} OK`); continue } // RFC 2177：DONE 为裸行（imapflow 真客户端打断 IDLE 即发此行）
        const m = line.match(/^(\S+)\s+(UID\s+)?(\w+)(?:\s+(.*))?$/i)
        if (!m) continue
        const [, tag, uidPrefix, cmdRaw, args = ''] = m
        const cmd = cmdRaw.toUpperCase()
        if (beforeCommand) await beforeCommand({ cmd, args, uid: !!uidPrefix, folder: sock.selected })
        if (cmd === 'CAPABILITY') { send(`* CAPABILITY ${capLine}`); send(`${tag} OK`) }
        else if (cmd === 'LOGIN') { if (failAuth) { failAuth = false; send(`${tag} NO auth failed`) } else send(`${tag} OK`) }
        else if (cmd === 'SELECT') {
          const name = args.replace(/"/g, '')
          if (!boxes[name]) { send(`${tag} NO [NONEXISTENT] unknown mailbox`); continue } // 收紧：未知 mailbox 回 NO（原宽松回退 INBOX），保持当前选中不变
          box = boxes[name]
          sock.selected = name // 真实服务商仅对选中 mailbox 的连接推送 EXISTS
          send(`* ${box.length} EXISTS`); send('* 0 RECENT')
          send(`* OK [UIDVALIDITY ${uidValidity}]`); send(`* OK [UIDNEXT ${uidNext(box)}]`)
          send(`${tag} OK [READ-WRITE]`)
        }
        else if (cmd === 'FETCH') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          const open = args.indexOf('(')
          // 单项查询 imapflow 不带括号（如 UID FETCH 2:3 UID），故两种写法都要能解出区间与项表
          const rest = open < 0 ? args.trim().split(/\s+/) : [args.slice(0, open).trim(), args.slice(open + 1, args.lastIndexOf(')'))]
          const seq = rest[0] || '1:*'
          const items = parseItems(rest.slice(1).join(' '))
          const max = uidPrefix ? Math.max(...box.map(x => x.uid)) : box.length
          const matched = box.map((mm, idx) => ({ mm, idx })).filter(({ mm, idx }) => matchSeq(seq, uidPrefix ? mm.uid : idx + 1, max))
          for (const { mm, idx } of matched) {
            const out = []
            for (const it of items) {
              const up = it.toUpperCase()
              if (up === 'UID') out.push(`UID ${mm.uid}`)
              else if (up === 'FLAGS') out.push(`FLAGS (${[...mm.flags].join(' ')})`)
              else if (up === 'BODYSTRUCTURE') out.push(`BODYSTRUCTURE ${bstruct(mimeTree(mm.raw).root)}`)
              else if (up === 'RFC822.SIZE') out.push(`RFC822.SIZE ${Buffer.byteLength(mm.raw)}`)
              else if (up === 'INTERNALDATE') out.push(`INTERNALDATE "19-Nov-2026 01:00:00 +0000"`)
              else {
                const sm = /^BODY(?:\.PEEK)?\[([^\]]*)\](?:<(\d+)(?:\.(\d+))?>)?$/i.exec(it)
                if (!sm) continue
                let buf = sectionData(mm.raw, sm[1].toLowerCase())
                if (buf === null) continue // 不存在的 part：按服务端惯例略过该项
                const start = sm[2] === undefined ? 0 : Number(sm[2])
                if (sm[2] !== undefined) buf = buf.subarray(start, sm[3] === undefined ? buf.length : start + Number(sm[3]))
                out.push(`BODY[${sm[1]}]${sm[2] === undefined ? '' : `<${start}>`} {${buf.length}}\r\n${buf.toString('utf8')}`)
              }
            }
            if (!out.length) out.push(`UID ${mm.uid}`) // 未请求任何可应答项：仍要有内容的 untagged FETCH
            send(`* ${idx + 1} FETCH (${out.join(' ')})`)
          }
          send(`${tag} OK`)
        }
        else if (cmd === 'STORE') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          const [seq, op, ...fl] = args.split(' ')
          if (!op || !fl.length) { send(`${tag} BAD`); continue } // 畸形 STORE 参数不崩
          const add = op.toUpperCase().includes('+')
          const flags = fl.join(' ').replace(/[()]/g, '').split(' ').filter(Boolean)
          const max = uidPrefix ? Math.max(...box.map(x => x.uid)) : box.length
          const targets = box.filter((mm, idx) => matchSeq(seq, uidPrefix ? mm.uid : idx + 1, max))
          if (!targets.length) { send(`${tag} NO no matching messages`); continue }
          for (const mm of targets) {
            for (const f of flags) add ? mm.flags.add(f) : mm.flags.delete(f)
            storeLog.push({ uid: mm.uid, add, fl: flags })
            send(`* ${box.indexOf(mm) + 1} FETCH (FLAGS (${[...mm.flags].join(' ')}))`)
          }
          send(`${tag} OK`)
        }
        else if (cmd === 'EXPUNGE') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          // UID EXPUNGE <set>（UIDPLUS）只删集合内标了 \Deleted 的信；裸 EXPUNGE 删该箱全部 \Deleted（RFC 3501）。
          // 两者必须分开：引擎在服务商不支持 UIDPLUS 时改用软删除，靠的就是「裸 EXPUNGE 会连坐」这条语义
          const set = uidPrefix ? args.trim().split(/\s+/)[0] : null
          const maxUid = Math.max(0, ...box.map(x => x.uid))
          for (let idx = box.length - 1; idx >= 0; idx--) { // RFC 3501：按 seq 降序逐条应答
            if (!box[idx].flags.has('\\Deleted')) continue
            if (set && !matchSeq(set, box[idx].uid, maxUid)) continue
            box.splice(idx, 1)
            // RFC 3501：untagged EXPUNGE 必须广播给所有选中该 mailbox 的连接（含 IDLE 中的），
            // 否则其他客户端计数不更新，后续 EXISTS 与旧计数相同 → 不触发 exists 事件
            for (const s of sockets) if (s.selected === sock.selected && !s.destroyed && s.writable) s.write(`* ${idx + 1} EXPUNGE\r\n`)
          }
          send(`${tag} OK`)
        }
        else if (cmd === 'LIST' || cmd === 'LSUB') {
          // imapflow 在 LIST-EXTENDED/rev2 会话里会带 RETURN (...) 选项组；mock 不报订阅态，原样剥掉
          const rest = args.replace(/(^|\s)RETURN\s+\([^)]*\)/i, ' ').trim()
          const pm = rest.match(/"(?:[^"]*)"\s+"([^"]*)"$/) || rest.match(/(?:\S+\s+)?(\S+)$/)
          const pattern = pm ? pm[1] : '*'
          for (const name of Object.keys(boxes)) {
            if (pattern !== '*' && pattern !== '%' && name.toUpperCase() !== pattern.toUpperCase()) continue
            const flags = ['\\HasNoChildren', roleFlag(name)].filter(Boolean).join(' ')
            send(`* ${cmd} (${flags}) "/" ${q(name)}`)
          }
          send(`${tag} OK ${cmd} completed`)
        }
        else if (cmd === 'COPY') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          const dm = args.match(/^(.*?)\s+("(?:[^"]*)"|\S+)$/)
          const failedCopy = copyFailAt > 0 && --copiesBeforeFailure === 0
          const dest = dm && !opts.copyUnsupported && !failedCopy ? boxes[dm[2].replace(/"/g, '')] : null
          if (!dest) { send(`${tag} NO [TRYCREATE] destination mailbox missing`); continue } // 目的地不存在：绝不静默丢弃，引擎据此放弃删除
          const seq = dm[1].trim()
          const max = uidPrefix ? Math.max(0, ...box.map(x => x.uid)) : box.length
          const src = [], dst = []
          for (const { mm, idx } of box.map((x, i) => ({ mm: x, idx: i })).filter(({ mm, idx }) => matchSeq(seq, uidPrefix ? mm.uid : idx + 1, max))) {
            const copy = { uid: uidNext(dest), flags: new Set(mm.flags), raw: mm.raw }
            dest.push(copy)
            src.push(mm.uid); dst.push(copy.uid)
            if (!omitCopyuid) send(`* ${idx + 1} COPYUID ${uidValidity} ${mm.uid} ${copy.uid}`)
          }
          if (!src.length) { send(`${tag} OK COPY completed (nothing copied)`); continue }
          send(`${tag} OK${omitCopyuid ? '' : ` [COPYUID ${uidValidity} ${src.join(',')} ${dst.join(',')}]`} COPY completed`)
        }
        else if (cmd === 'SEARCH') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          if (opts.searchUnsupported) { send(`${tag} BAD SEARCH unsupported`); continue }
          if (opts.searchEmpty) { send(`${tag} OK SEARCH completed`); continue }
          const pairs = criteriaOf(args.replace(/^\s*CHARSET\s+\S+\s+/i, ' '))
          if (!pairs) { send(`${tag} BAD unsupported search criteria`); continue }
          const hits = box.filter(mm => matchedBy(pairs, mm))
          // UID SEARCH 回 UID（引擎按 UID 回取细节），裸 SEARCH 回序号
          const ids = hits.map(mm => (uidPrefix ? mm.uid : box.indexOf(mm) + 1))
          if (ids.length) send(`* SEARCH ${ids.join(' ')}`)
          send(`${tag} OK SEARCH completed`)
        }
        else if (cmd === 'IDLE') { idleTag = tag; idleSockets.add(sock); send('+ idling') }
        else if (cmd === 'LOGOUT') { sock.selected = null; send('* BYE'); send(`${tag} OK`); sock.end() }
        else send(`${tag} OK`)
      }
    })
  })
  const smtp = net.createServer(sock => {
    track(sock)
    let inData = false, data = ''
    sock.write('220 mock smtp\r\n')
    sock.on('data', d => {
      const s = d.toString('utf8')
      if (inData) {
        data += s
        const e = data.indexOf('\r\n.\r\n')
        if (e >= 0) {
          const msg = data.slice(0, e)
          sent.push(msg); inData = false
          // 真实服务商都会把发出的信落进「已发送」：mock 不留副本，syncSent 补拉与服务端回显路径就无从验证
          if (sentName) boxes[sentName].push({ uid: Math.max(...boxes[sentName].map(x => x.uid)) + 1, flags: new Set(['\\Seen']), raw: msg })
          sock.write('250 OK\r\n')
        }
        return
      }
      for (const line of s.split('\r\n').filter(Boolean)) {
        const C = line.split(' ')[0].toUpperCase()
        if (C === 'EHLO' || C === 'HELO') sock.write('250-mock\r\n250 OK\r\n')
        else if (C === 'DATA') { inData = true; data = ''; sock.write('354 go\r\n') }
        else if (C === 'QUIT') { sock.write('221 bye\r\n'); sock.end() }
        else sock.write('250 OK\r\n')
      }
    })
  })
  return new Promise(res => imap.listen(imapPort, '127.0.0.1', () => smtp.listen(smtpPort, '127.0.0.1', () => res({
    imapPort: imap.address().port, smtpPort: smtp.address().port, sent, storeLog,
    maxUid: (f = 'INBOX') => (boxes[f] ? Math.max(0, ...boxes[f].map(x => x.uid)) : 0), // 水位上界（重启续接编号用）
    boxOf: (f = 'INBOX') => (boxes[f] || []).map(x => ({ uid: x.uid, flags: [...x.flags] })), // 该箱现有 UID 与标记（COPY/EXPUNGE 后核对源箱未被连坐）
    inject(raw, folder = 'INBOX') {
      const name = boxes[folder] ? folder : 'INBOX'
      const b = boxes[name]
      b.push({ uid: Math.max(...b.map(x => x.uid)) + 1, flags: new Set(), raw })
      for (const s of idleSockets) if (s.selected === name && !s.destroyed && s.writable) s.write(`* ${b.length} EXISTS\r\n`) // 仅选中该 mailbox 的 IDLE 连接
    },
    resetUidValidity() { uidValidity = 2 },
    failNextAuth() { failAuth = true },
    disconnect() { for (const s of sockets) s.destroy() },
    connectionCount: () => sockets.size, // 存活 IMAP/SMTP 连接数（泄漏 socket 回归用）
    close: () => new Promise(r => { for (const s of sockets) s.destroy(); imap.close(() => smtp.close(r)) }),
  }))))
}