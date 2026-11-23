import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
process.env.MAILMSG_DATA_DIR = mkdtempSync(join(tmpdir(), 'gate-'))
process.env.MAILMSG_MOCK = '1'
const { startMock } = await import('./mock-mail-server.mjs')
const { createApp } = await import('../api.mjs')
const { createSync } = await import('../sync.mjs')
const { PRESETS } = await import('../providers.mjs')
const vault = await import('../vault.mjs')
const auth = await import('../auth.mjs')

// 远程访问门禁（应用层鉴权）：服务的安全边界原本只有「谁能连上 8787」，放开局域网/隧道之后必须先登录才读得到邮件。
// 三条口径：① 未设口令时远程一律拒（fail closed，绝不默认放开）；② 本机 loopback 免登录、红线不变；
// ③ 登录只解开「读信/回信」这一层，绑邮箱仍另有只认本机的守卫——两层独立，过一层不等于过另一层。
const PW = 'hw-remote#2026'

// serve 返回 base 与 server 句柄：只留 base 会漏掉 close，SSE/keep-alive 连接会把测试进程拖住不退
const serve = async app => {
  const srv = app.listen(0, '127.0.0.1')
  await new Promise(r => srv.once('listening', r))
  return { base: `http://127.0.0.1:${srv.address().port}`, srv }
}
const closeAll = (...srvs) => { for (const s of srvs) { if (s && s.listening) { s.close(); s.closeAllConnections() } } }
const J = (base, { path, method = 'GET', body, cookie } = {}) => fetch(base + path, {
  method,
  headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
  ...(body ? { body } : {}),
}).then(async r => ({ status: r.status, cookie: r.headers.get('set-cookie'), body: await r.json().catch(() => null) }))

test('远程门禁：未设口令拒绝、登录后可读、绑邮箱仍被拒、登出即吊销', async t => {
  auth.clearPassword()
  const m = await startMock({})
  PRESETS.mock.imap.port = m.imapPort
  PRESETS.mock.smtp.port = m.smtpPort
  const engine = createSync()
  const remoteApp = createApp({ engine, isLoopback: () => false }) // 手机视角：传输层仍是回环，只是被告知来源非本机
  const localApp = createApp({ engine }) // 电脑视角：真 loopback
  const R = await serve(remoteApp)
  const L = await serve(localApp)
  let acc
  t.after(async () => {
    if (acc) engine.stop(acc)
    closeAll(R.srv, L.srv)
    await m.close()
    auth.clearPassword()
  })

  // ① fail closed：没设口令时远程读信必须是拒绝，而不是默认放行
  let r = await J(R.base, { path: '/api/threads?account=any' })
  assert.equal(r.status, 403); assert.equal(r.body.code, 'AUTH_NOT_CONFIGURED')
  assert.match(r.body.hint, /口令/, `hint 要给出路：${r.body.hint}`)
  r = await J(R.base, { path: '/api/auth/status' })
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, { local: false, configured: false, signedIn: false, sessions: 0 })
  const ev = await fetch(R.base + '/api/events') // 未登录连事件流也不给：里面载着「有新邮件」这一事实
  assert.equal(ev.status, 403)
  await ev.body.cancel()

  // ② 设口令只认本机：远程即便猜中接口路径也配不了
  r = await J(R.base, { method: 'POST', path: '/api/auth/password', body: JSON.stringify({ password: PW }) })
  assert.ok([401, 403].includes(r.status), `远程设置口令须被拒，实得 ${r.status}`)
  assert.equal(auth.isConfigured(), false, '被拒的远程请求不得真的改到口令')
  r = await J(L.base, { method: 'POST', path: '/api/auth/password', body: JSON.stringify({ password: PW }) })
  assert.equal(r.status, 200); assert.equal(r.body.configured, true)
  assert.ok(!JSON.stringify(r.body).includes(PW), '口令不得回显')

  // ③ 错口令进不去，达阈值进入锁定窗口
  for (let i = 0; i < auth.MAX_FAILS; i++) {
    const bad = await J(R.base, { method: 'POST', path: '/api/auth/login', body: JSON.stringify({ password: 'wrong-' + i }) })
    assert.ok([401, 429].includes(bad.status), `第 ${i + 1} 次错口令须 401/429，实得 ${bad.status}`)
    assert.ok(['LOGIN_FAILED', 'AUTH_LOCKED'].includes(bad.body.code), bad.body.code)
  }
  r = await J(R.base, { method: 'POST', path: '/api/auth/login', body: JSON.stringify({ password: PW }) })
  assert.equal(r.status, 429); assert.equal(r.body.code, 'AUTH_LOCKED')
  auth.resetLockout() // 真实场景是等一分钟，这里直接复位

  // ④ 正确口令换会话：cookie 必须 HttpOnly + SameSite=Lax（脚本读不走、跨站 POST 带不出去）
  r = await J(R.base, { method: 'POST', path: '/api/auth/login', body: JSON.stringify({ password: PW }) })
  assert.equal(r.status, 200)
  assert.ok(!JSON.stringify(r.body).includes(PW), '登录响应不回显口令')
  const sc = String(r.cookie || '')
  for (const attr of ['HttpOnly', 'SameSite=Lax', 'Path=/']) assert.ok(sc.includes(attr), `Set-Cookie 缺 ${attr}：${sc}`)
  assert.ok(!sc.includes(PW), 'Set-Cookie 不得含口令')
  const cookie = sc.split(';')[0]
  assert.match(cookie, /^mailmsg_session=/)
  assert.equal((await J(R.base, { path: '/api/auth/status', cookie })).body.signedIn, true)
  // 登录只解开读信层：业务路由此刻可达（未知账户 → 404 而非 401/403）
  r = await J(R.base, { path: '/api/threads?account=nope', cookie })
  assert.equal(r.status, 404); assert.equal(r.body.code, 'NOT_FOUND')
  // 但绑邮箱是另一道门：已登录的手机也够不到
  for (const [path, body] of [['/api/accounts', { provider: 'mock', email: 'lan@x.com', kind: 'authcode', secret: 'any' }],
    ['/api/oauth/start', { provider: 'gmail', clientId: 'c', email: 'm@gmail.com' }],
    ['/api/auth/password', { password: 'hijack-attempt-9' }]]) {
    const rr = await J(R.base, { method: 'POST', path, cookie, body: JSON.stringify(body) })
    assert.equal(rr.status, 403, `${path} 登录后仍须拒绝远程绑定`)
    assert.equal(rr.body.code, 'NOT_LOOPBACK')
    assert.match(rr.body.hint, /127\.0\.0\.1/)
    assert.ok(!JSON.stringify(rr.body).includes('any'), '响应不得回显凭据')
  }
  assert.ok(!vault.list().some(a => a.email === 'lan@x.com'), '拒绝须发生在落库之前')
  // 电脑本机免登录照常绑定
  r = await J(L.base, { method: 'POST', path: '/api/accounts', body: JSON.stringify({ provider: 'mock', email: 'me@x.com', kind: 'authcode', secret: 'any' }) })
  assert.equal(r.status, 201, JSON.stringify(r.body))
  acc = r.body.id
  // 同一会话在远程读得到这箱信（放行的确实是业务全链路，不是只放了 status）
  r = await J(R.base, { path: '/api/threads?account=' + acc, cookie })
  assert.equal(r.status, 200)
  assert.ok(Array.isArray(r.body.threads))
  // ⑤ 登出即吊销：同 cookie 立刻失效，会话表不留残
  r = await J(R.base, { method: 'POST', path: '/api/auth/logout', cookie })
  assert.equal(r.status, 200)
  assert.match(String(r.cookie), /mailmsg_session=;/, '登出须清 cookie')
  r = await J(R.base, { path: '/api/threads?account=' + acc, cookie })
  assert.equal(r.status, 401); assert.equal(r.body.code, 'AUTH_REQUIRED')
  assert.equal(auth.sessions().length, 0)
  auth.clearPassword()
})

// 会话可管理（只认本机）：手机丢了要能踢；改口令作废全部既有会话；撤口令等于关闭远程通道
test('本机列/踢会话、改口令作废全部会话、撤口令关闭远程', async t => {
  auth.clearPassword()
  const stub = () => ({ rawOf: () => [], status: () => 'offline', errorOf: () => '', start: async () => {}, stop: () => {}, forget: () => {}, markRead: async () => {}, on() {}, off() {}, emit() {} })
  const remoteApp = createApp({ engine: stub(), isLoopback: () => false })
  const localApp = createApp({ engine: stub() })
  const R = await serve(remoteApp)
  const L = await serve(localApp)
  t.after(() => { closeAll(R.srv, L.srv); auth.clearPassword() })
  const setPw = () => J(L.base, { method: 'POST', path: '/api/auth/password', body: JSON.stringify({ password: PW }) })
  const login = async () => String((await J(R.base, { method: 'POST', path: '/api/auth/login', body: JSON.stringify({ password: PW }) })).cookie).split(';')[0]
  const codeOf = async (base, path, cookie) => (await J(base, { path, cookie })).body?.code

  const pre = await J(L.base, { path: '/api/auth/sessions' })
  assert.equal(pre.status, 200, '本机即使还没设口令也能看会话表（空的），不该被门禁挡住')
  assert.deepEqual(pre.body, [])
  assert.equal((await J(R.base, { path: '/api/auth/sessions' })).status, 403, '未设口令前远程一律拒绝')
  await setPw()
  const c1 = await login(), c2 = await login()
  assert.notEqual(c1, c2, '两次登录是两个独立会话')
  let r = await J(L.base, { path: '/api/auth/sessions' })
  assert.equal(r.status, 200)
  assert.equal(r.body.length, 2)
  assert.ok(r.body.every(s => s.id && s.expiresAt > Date.now()))
  assert.ok(!/"token(Hash)?"/.test(JSON.stringify(r.body)), '会话列表不得含 token 痕迹')
  assert.equal((await J(R.base, { path: '/api/auth/sessions', cookie: c1 })).status, 403, '会话管理是本机权限，登录的手机也拿不到')
  const sid = r.body[0].id
  assert.equal((await J(L.base, { method: 'DELETE', path: '/api/auth/sessions/' + sid })).status, 200)
  assert.equal((await J(R.base, { path: '/api/auth/status', cookie: c2 })).body.signedIn, true, '留下的那个会话仍可用')
  assert.equal(await codeOf(R.base, '/api/threads?account=x', c1), 'AUTH_REQUIRED', '被踢的会话立即失效')
  assert.equal((await J(L.base, { method: 'DELETE', path: '/api/auth/sessions/nosuchid' })).status, 404)
  await setPw() // 改口令
  assert.equal(await codeOf(R.base, '/api/threads?account=x', c2), 'AUTH_REQUIRED', '改口令后旧会话全部作废')
  assert.equal((await J(L.base, { path: '/api/auth/sessions' })).body.length, 0)
  r = await J(L.base, { method: 'DELETE', path: '/api/auth/password' })
  assert.equal(r.status, 200)
  assert.equal(auth.isConfigured(), false)
  assert.equal((await J(R.base, { path: '/api/threads?account=x', cookie: c2 })).status, 403, '撤口令 = 关闭远程通道')
  assert.equal((await J(L.base, { path: '/api/threads?account=nope' })).status, 404, '本机照常可用，撤口令不影响电脑端')
})

// 登录页本身必须先能加载：门禁只管 /api，静态外壳（index.html + JS/CSS）对远程放行。
// 否则手机浏览器打开局域网地址直接吃 403 JSON，口令输入框永远没机会出现（真机验证时踩到）。
test('远程未登录：静态外壳可加载，API 仍需口令', async t => {
  const engine = { rawOf: () => ({ threads: [] }), status: () => 'ready', start: async () => {}, stop: () => {}, forget: () => {}, markRead: async () => {}, on() {}, off() {}, emit() {} }
  const app = createApp({ engine, isLoopback: () => false }) // 手机经局域网/隧道进来：来源地址不是 127.0.0.1
  app.use((req, res) => res.type('html').send('SHELL')) // 模拟 index.mjs 里 createApp 之后挂的 express.static
  const { base, srv } = await serve(app)
  t.after(() => closeAll(srv))
  let res = await fetch(base + '/')
  assert.equal(res.status, 200, '页面外壳必须放行')
  assert.equal(await res.text(), 'SHELL')
  res = await fetch(base + '/assets/index-abc123.js')
  assert.equal(res.status, 200, '构建产物同样放行（里面没有任何凭据）')
  res = await fetch(base + '/api/threads?account=x')
  // 拦下就好，具体是哪一句取决于这份数据目录里有没有设过口令（401 要登录 / 403 通道关闭）；
  // 但绝不能穿过门禁走到业务层（那会回 404 NOT_FOUND）
  assert.ok([401, 403].includes(res.status), `门禁仍在 API 之前，实测 ${res.status}`)
  assert.ok(['AUTH_REQUIRED', 'AUTH_NOT_CONFIGURED'].includes((await res.json()).code))
})
