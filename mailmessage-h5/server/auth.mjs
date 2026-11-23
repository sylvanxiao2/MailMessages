import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'

// 远程访问（局域网 / 隧道）的应用层门禁：口令散列 + 会话都落在 data/auth.json（与 vault/state 同目录，不入包不入 git）。
// 本机 loopback 不需要它——那本来就是「坐在这台电脑前」的意思，也是设口令的唯一入口。
const DIR = process.env.MAILMSG_DATA_DIR || join(import.meta.dirname, 'data')
const FILE = () => join(DIR, 'auth.json')

export const MAX_SESSIONS = 20 // 会话表有上界，防文件无界增长（只挤最旧的）
export const MAX_FAILS = 5 // 达阈值进入锁定窗口：爆破只能拖慢这台机器
const SESSION_TTL = 30 * 864e5 // 手机「添加到主屏幕」的入口不该每天要一次口令
const LOCK_MS = 60e3
const MIN_PW = 8, MAX_PW = 128 // 上限防 scrypt 被长输入拖死
// N=2^15,r=8 需 128·N·r=32MiB，正好撞上 Node scrypt 的默认 maxmem（32MiB）→ 报 memory limit exceeded；
// 显式放到 64MiB，而不是靠调低 N 换过编译期（那等于把口令破解成本减半）
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

const err = (code, message) => Object.assign(new Error(message), { code })
const hash = (pw, salt) => scryptSync(String(pw), Buffer.from(salt, 'hex'), 64, SCRYPT).toString('hex')
const digest = s => createHash('sha256').update(String(s)).digest('hex') // 会话表只存 token 散列：读到 auth.json 也 replay 不了
const prune = list => (list || []).filter(s => s && s.tokenHash && s.expiresAt > Date.now())
const load = () => {
  try { return existsSync(FILE()) ? JSON.parse(readFileSync(FILE(), 'utf8')) : { pw: null, sessions: [] } }
  catch { return { pw: null, sessions: [] } } // 坏文件按「未配置」处理：远程拒绝，绝不解开门禁
}
const persist = db => {
  mkdirSync(DIR, { recursive: true })
  writeFileSync(FILE(), JSON.stringify(db, null, 2))
  chmodSync(FILE(), 0o600)
}

let lock = { fails: 0, until: 0 } // 内存态即可：重启本身就是一次清零

export const isConfigured = () => Boolean(load().pw)
export const lockedOut = () => Date.now() < lock.until
export const allowAttempt = () => Date.now() >= lock.until
export const resetLockout = () => { lock = { fails: 0, until: 0 } }

export function setPassword(pw) {
  const s = String(pw ?? '')
  if (s.length < MIN_PW || s.length > MAX_PW) throw err('VALIDATION', `远程访问口令需 ${MIN_PW}–${MAX_PW} 个字符`)
  const db = load(), salt = randomBytes(16).toString('hex')
  db.pw = { salt, hash: hash(s, salt), setAt: Date.now() }
  db.sessions = [] // 口令一变，此前签发的会话全部作废
  persist(db)
  resetLockout()
}

export function clearPassword() {
  const db = load()
  db.pw = null
  db.sessions = []
  persist(db)
  resetLockout()
}

export function verifyPassword(pw) {
  if (!allowAttempt()) return false // 锁定期内连正确口令也不比对
  const db = load()
  if (!db.pw) return false
  const got = Buffer.from(hash(String(pw ?? ''), db.pw.salt), 'hex')
  const want = Buffer.from(db.pw.hash, 'hex')
  const ok = got.length === want.length && timingSafeEqual(got, want)
  if (ok) resetLockout()
  else if (++lock.fails >= MAX_FAILS) lock = { fails: lock.fails, until: Date.now() + LOCK_MS }
  return ok
}

export function issue() {
  const db = load(), now = Date.now()
  const token = randomBytes(32).toString('base64url'), id = randomBytes(6).toString('hex')
  db.sessions = [...prune(db.sessions), { id, tokenHash: digest(token), createdAt: now, expiresAt: now + SESSION_TTL }].slice(-MAX_SESSIONS)
  persist(db)
  return { token, id, expiresAt: now + SESSION_TTL }
}

/** token → 会话 id；未配口令、已过期、被吊销或伪造一律 null。过期会话顺带回收。 */
export function verify(token) {
  if (!token) return null
  const db = load()
  if (!db.pw) return null // 没设口令就没有远程通道，此前签发的会话一并视为作废
  const live = prune(db.sessions)
  if (live.length !== db.sessions.length) persist({ ...db, sessions: live })
  return live.find(s => s.tokenHash === digest(token))?.id || null
}

/** 会话列表：只出 id 与时间，不出任何 token 痕迹 */
export function sessions() {
  const db = load(), live = prune(db.sessions)
  if (live.length !== db.sessions.length) persist({ ...db, sessions: live })
  return live.map(({ id, createdAt, expiresAt }) => ({ id, createdAt, expiresAt }))
}

export function revoke(id) {
  const db = load()
  if (!prune(db.sessions).some(s => s.id === id)) throw err('NOT_FOUND', '会话不存在或已退出')
  db.sessions = prune(db.sessions).filter(s => s.id !== id)
  persist(db)
}

// 仅供测试：确定性地摆放到期水位（真实到期路径不可能睡 30 天去验）
export const __setDb = db => persist(db)
