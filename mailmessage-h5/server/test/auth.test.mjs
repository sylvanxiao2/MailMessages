import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// 每用例独立数据目录：auth.json 是进程外状态，换目录即重置（模块本身无缓存，见 load() 每次读盘）
let file = ''
const fresh = async () => {
  const dir = mkdtempSync(join(tmpdir(), 'auth-'))
  process.env.MAILMSG_DATA_DIR = dir
  file = join(dir, 'auth.json')
  return import('../auth.mjs?' + dir)
}
let auth = await fresh()
const raw = () => (existsSync(file) ? readFileSync(file, 'utf8') : '')

test('未设口令时远程一律拒绝；口令只以 scrypt 散列落盘', async () => { auth = await fresh();
  assert.equal(auth.isConfigured(), false)
  assert.equal(auth.verifyPassword('anything'), false)
  assert.throws(() => auth.setPassword('short1'), e => e.code === 'VALIDATION') // <8 位
  assert.throws(() => auth.setPassword('a'.repeat(129)), e => e.code === 'VALIDATION')
  assert.equal(auth.isConfigured(), false, '设置失败不得留下半截状态')
  const pw = 'hw@163box#2026'
  auth.setPassword(pw)
  assert.equal(auth.isConfigured(), true)
  assert.equal(auth.verifyPassword(pw), true)
  assert.equal(auth.verifyPassword(pw + 'x'), false)
  const body = raw()
  assert.ok(!body.includes(pw), 'auth.json 不得含明文口令')
  assert.ok(/"salt"/.test(body) && /"hash"/.test(body), '应只存 salt + scrypt 散列')
})

test('会话：签发/验证/伪造拒绝/过期清理', async () => { auth = await fresh();
  auth.setPassword('hw@163box#2026')
  const { token, id } = auth.issue()
  assert.equal(auth.verify(token), id)
  assert.equal(auth.verify(token), id, '同一 token 可重复验证（会话不是一次性）')
  assert.equal(auth.verify('not-a-real-token'), null)
  assert.equal(auth.verify(''), null)
  assert.equal(auth.verify(undefined), null)
  assert.ok(!raw().includes(token), '会话表只存 token 散列，绝不存原始 token')
  const listed = auth.sessions()
  assert.deepEqual(listed.map(s => s.id), [id])
  for (const k of ['token', 'tokenHash']) assert.ok(!(k in listed[0]), `会话列表不得含 ${k}`)
  // 过期即废：直接改盘上的到期时间，验证读取侧真的按时间判而不是只认存在
  const db = JSON.parse(raw())
  db.sessions[0].expiresAt = Date.now() - 1000
  auth.__setDb(db)
  assert.equal(auth.verify(token), null)
  assert.equal(auth.sessions().length, 0, 'verify 顺带回收过期会话')
})

test('改口令 / 清口令都吊销全部会话（凭据变更不得留旧通道）', async () => { auth = await fresh();
  const a = auth.issue(), b = auth.issue()
  assert.equal(auth.sessions().length, 2)
  auth.setPassword('another#pass123')
  assert.equal(auth.sessions().length, 0)
  assert.equal(auth.verify(a.token), null)
  assert.equal(auth.verify(b.token), null)
  assert.equal(auth.verifyPassword('hw@163box#2026'), false, '旧口令必须失效')
  const c = auth.issue()
  auth.clearPassword()
  assert.equal(auth.isConfigured(), false)
  assert.equal(auth.verify(c.token), null, '未设口令即无远程通道')
  assert.throws(() => auth.revoke('nope'), e => e.code === 'NOT_FOUND')
})

test('连续失败进入锁定，正确口令即清零', async () => { auth = await fresh();
  auth.setPassword('hw@163box#2026')
  for (let i = 0; i < auth.MAX_FAILS - 1; i++) {
    assert.equal(auth.verifyPassword('wrong-' + i), false)
    assert.equal(auth.lockedOut(), false, `第 ${i + 1} 次失败尚未达阈值`)
  }
  assert.equal(auth.verifyPassword('wrong-last'), false)
  assert.equal(auth.lockedOut(), true, '达阈值后进入锁定窗口')
  assert.equal(auth.allowAttempt(), false)
  assert.equal(auth.verifyPassword('hw@163box#2026'), false, '锁定期内连正确口令也不比对')
  auth.resetLockout() // 锁定窗口过后由调用方复位（服务重启同样是一次清零）
  assert.equal(auth.lockedOut(), false)
  assert.equal(auth.verifyPassword('hw@163box#2026'), true)
  assert.equal(auth.allowAttempt(), true)
  for (let i = 0; i < auth.MAX_FAILS - 1; i++) auth.verifyPassword('again-' + i)
  assert.equal(auth.lockedOut(), false, '一次成功须把失败计数真正清掉，而不是只延后锁定')
})

test('会话表有上界：超限只保留最新', async () => { auth = await fresh();
  auth.clearPassword()
  auth.setPassword('hw@163box#2026')
  const tokens = []
  for (let i = 0; i < auth.MAX_SESSIONS + 5; i++) tokens.push(auth.issue())
  const list = auth.sessions()
  assert.equal(list.length, auth.MAX_SESSIONS)
  assert.equal(auth.verify(tokens.at(-1).token), tokens.at(-1).id)
  assert.equal(auth.verify(tokens[0].token), null, '最旧的会话被挤出')
})
