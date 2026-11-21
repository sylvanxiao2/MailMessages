import net from 'node:net'
const mail = ({ from = 'Peer <peer@x.com>', to = 'me@x.com', subject = 'Hi', mid = '<m1@x>', extra = [], body = 'hello' }) =>
  [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: Thu, 19 Nov 2026 01:00:00 +0000`, `Message-ID: ${mid}`, ...extra, 'Content-Type: text/plain', '', body, ''].join('\r\n')
export function startMock({ imapPort = 0, smtpPort = 0, folders = ['INBOX', 'Sent'] } = {}) {
  const all = {
    INBOX: [
      { uid: 1, flags: new Set(), raw: mail({}) },
      { uid: 2, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<m2@x>', extra: ['In-Reply-To: <m1@x>'] }) },
      { uid: 3, flags: new Set(), raw: mail({ to: 'me@x.com, b@x.com', subject: '周末徒步', mid: '<m3@x>' }) },
    ],
    Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<s1@x>' }) }],
  }
  // folders 选项：仅暴露列出的 mailbox；非 INBOX 的名字视为「已发送」的别名（真实服务商各异：Sent / Sent Messages / 已发送）
  const sentName = folders.find(f => f !== 'INBOX')
  const boxes = { ...(folders.includes('INBOX') ? { INBOX: all.INBOX } : {}) }
  if (sentName) boxes[sentName] = all.Sent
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
    send('* OK [CAPABILITY IMAP4rev1 IDLE] mock ready')
    sock.on('data', d => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (line.toUpperCase() === 'DONE') { idleSockets.delete(sock); send(`${idleTag} OK`); continue } // RFC 2177：DONE 为裸行（imapflow 真客户端打断 IDLE 即发此行）
        const m = line.match(/^(\S+)\s+(UID\s+)?(\w+)(?:\s+(.*))?$/i)
        if (!m) continue
        const [, tag, uidPrefix, cmdRaw, args = ''] = m
        const cmd = cmdRaw.toUpperCase()
        if (cmd === 'CAPABILITY') { send('* CAPABILITY IMAP4rev1 IDLE'); send(`${tag} OK`) }
        else if (cmd === 'LOGIN') { if (failAuth) { failAuth = false; send(`${tag} NO auth failed`) } else send(`${tag} OK`) }
        else if (cmd === 'SELECT') {
          const name = args.replace(/"/g, '')
          if (!boxes[name]) { send(`${tag} NO [NONEXISTENT] unknown mailbox`); continue } // 收紧：未知 mailbox 回 NO（原宽松回退 INBOX），保持当前选中不变
          box = boxes[name]
          sock.selected = name // 真实服务商仅对选中 mailbox 的连接推送 EXISTS
          send(`* ${box.length} EXISTS`); send('* 0 RECENT')
          send(`* OK [UIDVALIDITY ${uidValidity}]`); send(`* OK [UIDNEXT ${Math.max(...box.map(x => x.uid)) + 1}]`)
          send(`${tag} OK [READ-WRITE]`)
        }
        else if (cmd === 'FETCH') {
          if (!box) { send(`${tag} NO no mailbox selected`); continue }
          const seq = args.split(' ')[0]
          const max = uidPrefix ? Math.max(...box.map(x => x.uid)) : box.length
          const items = box.map((mm, idx) => ({ mm, idx })).filter(({ mm, idx }) => matchSeq(seq, uidPrefix ? mm.uid : idx + 1, max))
          for (const { mm, idx } of items) send(`* ${idx + 1} FETCH (UID ${mm.uid} FLAGS (${[...mm.flags].join(' ')}) BODY[] {${Buffer.byteLength(mm.raw)}}\r\n${mm.raw})`)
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
          for (let idx = box.length - 1; idx >= 0; idx--) { // RFC 3501：按 seq 降序逐条应答
            if (box[idx].flags.has('\\Deleted')) {
              box.splice(idx, 1)
              // RFC 3501：untagged EXPUNGE 必须广播给所有选中该 mailbox 的连接（含 IDLE 中的），
              // 否则其他客户端计数不更新，后续 EXISTS 与旧计数相同 → 不触发 exists 事件
              for (const s of sockets) if (s.selected === sock.selected && !s.destroyed && s.writable) s.write(`* ${idx + 1} EXPUNGE\r\n`)
            }
          }
          send(`${tag} OK`)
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
    inject(raw, folder = 'INBOX') {
      const name = boxes[folder] ? folder : 'INBOX'
      const b = boxes[name]
      b.push({ uid: Math.max(...b.map(x => x.uid)) + 1, flags: new Set(), raw })
      for (const s of idleSockets) if (s.selected === name && !s.destroyed && s.writable) s.write(`* ${b.length} EXISTS\r\n`) // 仅选中该 mailbox 的 IDLE 连接
    },
    resetUidValidity() { uidValidity = 2 },
    failNextAuth() { failAuth = true },
    connectionCount: () => sockets.size, // 存活 IMAP/SMTP 连接数（泄漏 socket 回归用）
    close: () => new Promise(r => { for (const s of sockets) s.destroy(); imap.close(() => smtp.close(r)) }),
  }))))
}