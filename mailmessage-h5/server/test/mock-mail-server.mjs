import net from 'node:net'
const mail = ({ from = 'Peer <peer@x.com>', to = 'me@x.com', subject = 'Hi', mid = '<m1@x>', extra = [], body = 'hello' }) =>
  [`From: ${from}`, `To: ${to}`, `Subject: ${subject}`, `Date: Thu, 19 Nov 2026 01:00:00 +0000`, `Message-ID: ${mid}`, ...extra, 'Content-Type: text/plain', '', body, ''].join('\r\n')
export function startMock({ imapPort = 0, smtpPort = 0 } = {}) {
  const boxes = {
    INBOX: [
      { uid: 1, flags: new Set(), raw: mail({}) },
      { uid: 2, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<m2@x>', extra: ['In-Reply-To: <m1@x>'] }) },
      { uid: 3, flags: new Set(), raw: mail({ to: 'me@x.com, b@x.com', subject: '周末徒步', mid: '<m3@x>' }) },
    ],
    Sent: [{ uid: 1, flags: new Set(['\\Seen']), raw: mail({ from: 'me@x.com', to: 'peer@x.com', subject: 'Re: Hi', mid: '<s1@x>' }) }],
  }
  let uidValidity = 1, failAuth = false, idleTag = 'idle'
  const sent = [], storeLog = [], idleSockets = new Set()
  const imap = net.createServer(sock => {
    let box = null, buf = ''
    const send = s => sock.write(s + '\r\n')
    send('* OK [CAPABILITY IMAP4rev1 IDLE] mock ready')
    sock.on('data', d => {
      buf += d.toString('utf8')
      let i
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2)
        if (line.toUpperCase().endsWith(' DONE')) { idleSockets.delete(sock); send(`${idleTag} OK`); continue }
        const m = line.match(/^(\S+)\s+(UID\s+)?(\w+)(?:\s+(.*))?$/i)
        if (!m) continue
        const [, tag, uidPrefix, cmdRaw, args = ''] = m
        const cmd = cmdRaw.toUpperCase()
        if (cmd === 'CAPABILITY') { send('* CAPABILITY IMAP4rev1 IDLE'); send(`${tag} OK`) }
        else if (cmd === 'LOGIN') { if (failAuth) { failAuth = false; send(`${tag} NO auth failed`) } else send(`${tag} OK`) }
        else if (cmd === 'SELECT') {
          box = boxes[args.replace(/"/g, '')] || boxes.INBOX
          send(`* ${box.length} EXISTS`); send('* 0 RECENT')
          send(`* OK [UIDVALIDITY ${uidValidity}]`); send(`* OK [UIDNEXT ${Math.max(...box.map(x => x.uid)) + 1}]`)
          send(`${tag} OK [READ-WRITE]`)
        }
        else if (cmd === 'FETCH') {
          const seq = args.split(' ')[0]
          const items = box.map((mm, idx) => ({ mm, idx })).filter(({ mm, idx }) => seq === '1:*' || (uidPrefix ? String(mm.uid) === seq : String(idx + 1) === seq))
          for (const { mm, idx } of items) send(`* ${idx + 1} FETCH (UID ${mm.uid} FLAGS (${[...mm.flags].join(' ')}) BODY[] {${Buffer.byteLength(mm.raw)}}\r\n${mm.raw})`)
          send(`${tag} OK`)
        }
        else if (cmd === 'STORE') {
          const [seq, op, ...fl] = args.split(' ')
          const add = op.toUpperCase().includes('+')
          const flags = fl.join(' ').replace(/[()]/g, '').split(' ').filter(Boolean)
          const mm = box.find(x => String(x.uid) === seq)
          for (const f of flags) add ? mm.flags.add(f) : mm.flags.delete(f)
          storeLog.push({ uid: mm.uid, add, fl: flags })
          send(`* ${box.indexOf(mm) + 1} FETCH (FLAGS (${[...mm.flags].join(' ')}))`); send(`${tag} OK`)
        }
        else if (cmd === 'IDLE') { idleTag = tag; idleSockets.add(sock); send('+ idling') }
        else if (cmd === 'LOGOUT') { send('* BYE'); send(`${tag} OK`); sock.end() }
        else send(`${tag} OK`)
      }
    })
  })
  const smtp = net.createServer(sock => {
    let inData = false, data = ''
    sock.write('220 mock smtp\r\n')
    sock.on('data', d => {
      const s = d.toString('utf8')
      if (inData) {
        data += s
        const e = data.indexOf('\r\n.\r\n')
        if (e >= 0) { sent.push(data.slice(0, e)); inData = false; sock.write('250 OK\r\n') }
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
    inject(raw) { boxes.INBOX.push({ uid: Math.max(...boxes.INBOX.map(x => x.uid)) + 1, flags: new Set(), raw }); for (const s of idleSockets) s.write(`* ${boxes.INBOX.length} EXISTS\r\n`) },
    resetUidValidity() { uidValidity = 2 },
    failNextAuth() { failAuth = true },
    close: () => new Promise(r => { for (const s of idleSockets) s.destroy(); imap.close(() => smtp.close(r)) }),
  }))))
}