// 升级检测与更新安装
// manifest（JSON，随发布附件 mailmessage-latest.json）约定：
// {
//   "version": "0.2.2",
//   "minVersion": "0.1.0",          // 低于此版本强制更新
//   "releasedAt": "2026-12-06",
//   "notes": "更新说明",
//   "downloads": {
//     "win": { "url": "https://…/MailMessage-0.2.2-setup.exe", "sha256": "可选" },
//     "mac": { "url": "…", "sha256": "可选" }
//   }
// }
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')

const DEFAULT_FEED = 'https://github.com/sylvanxiao2/MailMessages/releases/latest/download/mailmessage-latest.json'
const FEED_TIMEOUT = 15000
const DL_TIMEOUT = 10 * 60 * 1000
const CHECK_INTERVAL = 24 * 3600 * 1000
const DRYRUN = process.env.MAILMSG_UPDATE_DRYRUN === '1'
const FORCE = process.env.MAILMSG_UPDATE_FORCE === '1'

// 主进程取网统一走 Electron net.fetch：Chromium 网络栈会自动遵循系统代理
// （Windows 注册表 / macOS scutil），而 Node 全局 fetch 直连 github.com 在本机实测 6~8s+，
// 8 秒超时必翻车（表现为「检查失败」）。拿不到 electron（纯 Node 单测）时回退全局 fetch。
const httpFetch = (url, opts) => {
  try {
    const { net } = require('electron')
    if (net && typeof net.fetch === 'function') return net.fetch(url, opts)
  } catch { /* 非 Electron 环境 */ }
  return fetch(url, opts)
}

let _app = null
let _win = null
let _stateFile = null
let _state = { lastCheck: 0, skippedVersion: null }

function log(...args) { console.log('[updater]', ...args) }

function parseSemver(v) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(v || ''))
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

function isNewer(a, b) {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return false
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i]
  return false
}

function init(app, win) {
  _app = app
  _win = win
  _stateFile = path.join(app.getPath('userData'), 'update-state.json')
  try { Object.assign(_state, JSON.parse(fs.readFileSync(_stateFile, 'utf8'))) } catch {}
  log(`init packaged=${app.isPackaged} dryrun=${DRYRUN} force=${FORCE}`)
}

function saveState() {
  try { fs.writeFileSync(_stateFile, JSON.stringify(_state)) } catch {}
}

async function readManifest() {
  const url = process.env.MAILMSG_UPDATE_FEED || DEFAULT_FEED
  const res = await httpFetch(url, { headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(FEED_TIMEOUT) })
  if (!res.ok) throw new Error(`升级源响应 ${res.status}`)
  return res.json()
}

async function check({ fromUser = false } = {}) {
  const current = _app ? _app.getVersion() : '0.0.0'
  if (!_app || !_app.isPackaged) return { currentVersion: current, updateAvailable: false, dev: true }
  let manifest
  try {
    manifest = await readManifest()
  } catch (e) {
    log(`检查失败：${e.message}`)
    _state.lastCheck = Date.now()
    saveState()
    return { currentVersion: current, error: e.message }
  }
  const latest = manifest && manifest.version
  const available = !!latest && isNewer(latest, current)
  const mandatory = !!manifest.minVersion && isNewer(manifest.minVersion, current)
  _state.lastCheck = Date.now()
  saveState()
  const info = {
    currentVersion: current,
    latestVersion: available ? latest : null,
    updateAvailable: available,
    releasedAt: manifest.releasedAt || null,
    notes: manifest.notes || '',
    mandatory,
    platform: process.platform,
    manifest,
  }
  log(`检查结果：${JSON.stringify({ current, latest, available, mandatory })}`)
  if (DRYRUN) {
    try {
      const dir = path.join(_app.getPath('userData'), 'logs')
      fs.mkdirSync(dir, { recursive: true })
      fs.appendFileSync(path.join(dir, 'update-dryrun.log'), JSON.stringify(info) + '\n')
    } catch {}
  }
  if (available && !DRYRUN) {
    if (!fromUser && _state.skippedVersion === latest) return info
    await notify(info)
  }
  return info
}

async function notify(info) {
  const { dialog } = require('electron')
  const isMac = process.platform === 'darwin'
  const buttons = info.mandatory ? ['立即更新'] : ['立即更新', '稍后提醒', '跳过此版本']
  const detail = `当前版本 ${info.currentVersion}${isMac ? '\n\ndmg 下载完成后会自动打开安装映像，把「邮信」拖入「应用程序」即可完成升级。' : ''}${info.notes ? '\n\n更新内容：\n' + info.notes : ''}`
  const r = await dialog.showMessageBox(_win, {
    type: 'info',
    title: '发现新版本',
    message: `邮信 MailMessage ${info.latestVersion}`,
    detail,
    buttons,
    defaultId: 0,
    cancelId: Math.min(1, buttons.length - 1),
  })
  if (r.response === 0) {
    try {
      await downloadAndInstall(info)
    } catch (e) {
      log(`更新失败：${e.message}`)
      await dialog.showMessageBox(_win, { type: 'error', title: '更新失败', message: e.message, buttons: ['知道了'] })
    }
  } else if (r.response === 2) {
    _state.skippedVersion = info.latestVersion
    saveState()
  }
}

// 响应体在 net.fetch（web ReadableStream）与 Node fetch 下形态不同，统一先取读者再兜底 arrayBuffer
async function readBodyBuf(res) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader()
    const chunks = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(Buffer.from(value))
    }
    return Buffer.concat(chunks)
  }
  return Buffer.from(await res.arrayBuffer())
}

// 分片下载：经系统代理拉 124MB 安装包时，单条连接常在几十秒后被 ERR_CONNECTION_CLOSED 切断。
// 改为 8MB 一片逐段 Range 拉取（每片独立短连接、失败重试 3 次），片与片之间天然可续。
const DL_CHUNK = 8 * 1024 * 1024
async function fetchChunk(url, start, end, tries = 3) {
  let lastErr
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await httpFetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal: AbortSignal.timeout(DL_TIMEOUT) })
      if (res.status !== 206 && res.status !== 200) throw new Error(`下载失败 HTTP ${res.status}`)
      return res
    } catch (e) {
      lastErr = e
      await new Promise(r => setTimeout(r, 800 * i))
    }
  }
  throw lastErr
}

async function downloadTo(url, dest) {
  const tmp = dest + '.part'
  const first = await fetchChunk(url, 0, DL_CHUNK - 1)
  const total = Number((first.headers.get('content-range') || '').split('/')[1]) || 0
  if (first.status !== 206 || !total) {
    // 服务端无视 Range：整包一次拉（小文件可行；大文件听天由命，至少错误可感知）
    fs.writeFileSync(tmp, await readBodyBuf(first))
    fs.renameSync(tmp, dest)
    return dest
  }
  const fd = fs.openSync(tmp, 'w')
  let offset = 0
  try {
    while (offset < total) {
      const end = Math.min(offset + DL_CHUNK, total) - 1
      const res = offset === 0 ? first : await fetchChunk(url, offset, end)
      const buf = await readBodyBuf(res)
      if (buf.length !== end - offset + 1) throw new Error(`分片不完整：期望 ${end - offset + 1} 实收 ${buf.length}`)
      fs.writeSync(fd, buf)
      offset += buf.length
      log(`下载进度 ${Math.round(offset / total * 100)}%`)
    }
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, dest)
  return dest
}

async function downloadAndInstall(info) {
  const key = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : null
  const dl = info.manifest.downloads && (info.manifest.downloads[key] || info.manifest.downloads.win)
  if (!dl || !dl.url) throw new Error('升级源缺少当前平台的安装包地址')
  const ext = process.platform === 'darwin' ? '.dmg' : '.exe'
  const name = process.platform === 'darwin' ? `MailMessage-${info.latestVersion}-mac-universal${ext}` : `MailMessage-${info.latestVersion}-setup${ext}`
  const dest = path.join(require('node:os').tmpdir(), name)
  log(`下载：${dl.url} -> ${dest}`)
  await downloadTo(dl.url, dest)
  if (dl.sha256) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex').toLowerCase()
    if (actual !== String(dl.sha256).toLowerCase()) {
      fs.unlinkSync(dest)
      throw new Error('安装包校验和不符，已放弃')
    }
  }
  if (process.platform === 'win32') {
    // 先起安装器（独立进程），再退应用，避免文件占用
    setTimeout(() => { spawn(dest, { detached: true, stdio: 'ignore' }).unref() }, 400)
    _app.quit()
  } else {
    require('electron').shell.openPath(dest)
  }
  return true
}

function scheduleStartupCheck(app, win) {
  init(app, win)
  if (!app.isPackaged && !FORCE) return
  const elapsed = Date.now() - (_state.lastCheck || 0)
  if (elapsed < CHECK_INTERVAL) {
    log(`距上次检查 ${Math.round(elapsed / 3600000)}h，跳过`)
    return
  }
  setTimeout(() => check({ fromUser: false }), 8000)
}

module.exports = { parseSemver, isNewer, check, init, scheduleStartupCheck, downloadTo, DRYRUN }
