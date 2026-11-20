import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { startMock } from './mock-mail-server.mjs'
test('imapflow 能登录/拉取/STORE；nodemailer 能发', async () => {
  const mock = await startMock({ imapPort: 0, smtpPort: 0 })
  const client = new ImapFlow({ host: '127.0.0.1', port: mock.imapPort, secure: false, auth: { user: 'me@x.com', pass: 'any' }, logger: false })
  await client.connect()
  const lock = await client.getMailboxLock('INBOX')
  const got = []
  for await (const m of client.fetch('1:*', { uid: true, flags: true, source: true })) got.push(m)
  assert.equal(got.length, 3)
  assert.ok(got.some(m => !m.flags.has('\\Seen')))
  await client.messageFlagsAdd({ uid: got[0].uid }, ['\\Seen'])
  lock.release()
  await client.logout()
  const tx = nodemailer.createTransport({ host: '127.0.0.1', port: mock.smtpPort, secure: false })
  const info = await tx.sendMail({ from: 'me@x.com', to: 'peer@x.com', subject: 'T', text: 'B' })
  assert.match(info.messageId, /@/)
  assert.equal(mock.sent.length, 1)
  await mock.close()
})