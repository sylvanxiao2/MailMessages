import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'wx-'))
const { createWechat } = await import('../wechat.mjs')
const { createApp } = await import('../api.mjs')

const NOW_MS = 1700000000000
const now = () => NOW_MS
// 微信端点替身：按 URL 派发脚本化响应，并记录命中次数（凭据不出现在断言文本里）
const fake = script => {
  const hits = []
  const fetchImpl = async url => {
    hits.push(url)
    const kind = url.includes('/token?') ? 'token' : 'ticket'
    return { json: async () => script[kind] }
  }
  return { fetchImpl, hits }
}
const OK = { token: { access_token: 'TICKET_TOKEN', expires_in: 7200 }, ticket: { errcode: 0, ticket: 'JS_TICKET', expires_in: 7200 } }
const URL = 'https://h5.example.com/mail/#/minis' // 签名前须去掉 # 片段（前端负责截断，服务端校验）

test('未配置服务号凭据→ready:false 且不发任何网络请求', async () => {
  const { fetchImpl, hits } = fake(OK)
  const wx = createWechat({ fetchImpl, now, appId: '', secret: '' })
  const r = await wx.configFor(URL)
  assert.equal(r.ready, false)
  assert.equal(r.reason, 'NOT_CONFIGURED')
  assert.match(r.hint, /MAILMSG_WX_APPID/)
  assert.equal(hits.length, 0)
})

test('签名 = 官方字典序串的 sha1；timestamp/nonceStr 可复核', async () => {
  const { fetchImpl } = fake(OK)
  const wx = createWechat({ fetchImpl, now, appId: 'wxappid', secret: 'wxsecret' })
  const r = await wx.configFor(URL)
  assert.equal(r.ready, true)
  assert.equal(r.appId, 'wxappid')
  assert.equal(r.timestamp, NOW_MS / 1000)
  assert.match(r.nonceStr, /^[0-9a-f]{16}$/)
  const raw = `jsapi_ticket=JS_TICKET&noncestr=${r.nonceStr}&timestamp=${r.timestamp}&url=${URL}`
  assert.equal(r.signature, createHash('sha1').update(raw).digest('hex'))
})

test('ticket 缓存复用 + 并发单飞：token 端点仅命中一次', async () => {
  const { fetchImpl, hits } = fake(OK)
  const wx = createWechat({ fetchImpl, now, appId: 'a', secret: 's' })
  await Promise.all([wx.configFor(URL), wx.configFor(URL)])
  await wx.configFor(URL)
  assert.equal(hits.filter(h => h.includes('/token?')).length, 1)
  assert.equal(hits.filter(h => h.includes('get_jsapi_ticket')).length, 1)
})

test('微信返回 errcode→ready:false，响应不含 appsecret 与 ticket', async () => {
  const { fetchImpl } = fake({ token: { errcode: 40013, errmsg: 'invalid appid' }, ticket: OK.ticket })
  const wx = createWechat({ fetchImpl, now, appId: 'a', secret: 'SUPER_SECRET' })
  const r = await wx.configFor(URL)
  assert.equal(r.ready, false)
  assert.equal(r.reason, 'WX_40013')
  assert.match(r.hint, /invalid appid/)
  assert.ok(!JSON.stringify(r).includes('SUPER_SECRET'))
})

test('非 http(s) 页面地址→VALIDATION，不消费凭据端点', async () => {
  const { fetchImpl, hits } = fake(OK)
  const wx = createWechat({ fetchImpl, now, appId: 'a', secret: 's' })
  const r = await wx.configFor('javascript:alert(1)')
  assert.equal(r.ready, false)
  assert.equal(r.reason, 'VALIDATION')
  assert.equal(hits.length, 0)
})

test('GET /api/wechat/config：透传签名结果，未配置时 200 + ready:false', async t => {
  const engine = Object.assign(new EventEmitter(), { status: () => 'offline', errorOf: () => '', rawOf: () => [], start: () => {}, stop: () => {}, forget: () => {}, markRead: async () => {} })
  const savedAppId = process.env.MAILMSG_WX_APPID, savedSecret = process.env.MAILMSG_WX_APPSECRET
  delete process.env.MAILMSG_WX_APPID; delete process.env.MAILMSG_WX_APPSECRET
  const { fetchImpl, hits } = fake(OK)
  const app = createApp({ engine, wx: createWechat({ fetchImpl, now, appId: 'wxappid', secret: 's' }) })
  const srv = app.listen(0, '127.0.0.1')
  t.after(() => { srv.close(); srv.closeAllConnections(); if (savedAppId) process.env.MAILMSG_WX_APPID = savedAppId; if (savedSecret) process.env.MAILMSG_WX_APPSECRET = savedSecret })
  await new Promise(r => srv.once('listening', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  const r = await fetch(`${base}/api/wechat/config?url=${encodeURIComponent(URL)}`).then(x => x.json())
  assert.equal(r.ready, true)
  assert.equal(hits.length, 2)
  assert.ok(!JSON.stringify(r).includes('"secret"'))
  // 默认实例（未注入凭据）走 ready:false 分支：接口本身不报 500，前端才有可行动的提示
  const plain = createApp({ engine })
  const srv2 = plain.listen(0, '127.0.0.1')
  t.after(() => { srv2.close(); srv2.closeAllConnections() })
  await new Promise(x => srv2.once('listening', x))
  const r2 = await fetch(`http://127.0.0.1:${srv2.address().port}/api/wechat/config?url=${encodeURIComponent(URL)}`).then(x => x.json())
  assert.deepEqual({ ready: r2.ready, reason: r2.reason }, { ready: false, reason: 'NOT_CONFIGURED' })
})
