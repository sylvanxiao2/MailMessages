// 邮信 MailMessage PC 客户端主进程
// 职责：挑空闲端口 → 启动内嵌本机邮件服务（127.0.0.1）→ 开 Electron 窗口加载页面 → 退出时收服务。
// 凭据与邮件数据只写系统 userData\maildata，安装目录保持只读干净。
const { app, BrowserWindow, shell, ipcMain } = require('electron')
const { fork, execSync } = require('node:child_process')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs')
const updater = require('./updater.cjs')

const PORT_CANDIDATES = [8787, 8788, 8789, 8790]
const SMOKE = process.env.MAILMSG_SMOKE === '1'

let child = null
let win = null
let quitting = false
let userDataDir = null
let currentPort = null

// 固定数据目录为 %APPDATA%\MailMessage（避免随打包名落到 mailmessage-pc）
function ensureUserData() {
  if (!userDataDir) {
    userDataDir = path.join(app.getPath('appData'), 'MailMessage')
    fs.mkdirSync(userDataDir, { recursive: true })
    app.setPath('userData', userDataDir)
  }
  return userDataDir
}

// 「允许手机连接」本机开关：仅影响服务绑定地址（127.0.0.1 ↔ 0.0.0.0），不落任何凭据
const pcCfgPath = () => path.join(ensureUserData(), 'pc-config.json')
const loadPcConfig = () => { try { return JSON.parse(fs.readFileSync(pcCfgPath(), 'utf8')) } catch { return {} } }
const savePcConfig = c => { try { fs.writeFileSync(pcCfgPath(), JSON.stringify(c, null, 2)) } catch { /* 写不了也不影响启动 */ } }
const lanAddrs = () => Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address)

function serverEntry() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'app', 'server', 'index.mjs')
  return path.join(__dirname, '..', 'mailmessage-h5', 'server', 'index.mjs')
}

// 顺序探测候选端口，返回第一个可绑定者；失败返回 null
function pickPort() {
  return new Promise(resolve => {
    const tryNext = i => {
      if (i >= PORT_CANDIDATES.length) return resolve(null)
      const port = PORT_CANDIDATES[i]
      const s = net.createServer()
      s.once('error', () => tryNext(i + 1))
      s.once('listening', () => s.close(() => resolve(port)))
      s.listen(port, '127.0.0.1')
    }
    tryNext(0)
  })
}

// 系统代理探测：Windows 注册表 / macOS scutil。RSS 等公网抓取常被本服务的 Node fetch 绕过系统代理，
// 导致 HN/Ars 这类国内直连不稳的源必失败。这里把系统代理注入内嵌服务（仅注入环境变量，不改用户任何设置）。
// Node ≥24 的 fetch 支持 NODE_USE_ENV_PROXY=1 读取 HTTP(S)_PROXY；用户显式设过代理变量时优先沿用其值。
function detectProxyEnv() {
  const env = {}
  try {
    if (process.platform === 'win32') {
      const q = k => { try { return execSync(`reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ${k}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8') } catch { return '' } }
      const on = /ProxyEnable\s+REG_DWORD\s+0x1/.test(q('ProxyEnable'))
      const m = q('ProxyServer').match(/ProxyServer\s+REG_SZ\s+(\S+)/)
      if (on && m) env.HTTP_PROXY = env.HTTPS_PROXY = /^[a-z]+:\/\//i.test(m[1]) ? m[1] : `http://${m[1]}`
    } else if (process.platform === 'darwin') {
      const out = execSync('scutil --proxy', { stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8')
      const get = k => (out.match(new RegExp(k + '\\s*:\\s*(\\S+)')) || [])[1]
      const num = k => Number.parseInt(get(k), 10) || 0
      let host = '', port = 0
      if (num('HTTPSEnable')) { host = get('HTTPSProxy'); port = num('HTTPSPort') }
      if (!host && num('HTTPEnable')) { host = get('HTTPProxy'); port = num('HTTPPort') }
      if (host && port) env.HTTP_PROXY = env.HTTPS_PROXY = `http://${host}:${port}`
    }
  } catch { /* 探测失败＝没代理，保持直连 */ }
  if (env.HTTPS_PROXY) env.NODE_USE_ENV_PROXY = '1'
  else if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY) env.NODE_USE_ENV_PROXY = '1'
  return env
}

function startServer(port) {
  const dataDir = path.join(ensureUserData(), 'maildata')
  fs.mkdirSync(dataDir, { recursive: true })
  const logDir = path.join(ensureUserData(), 'logs')
  fs.mkdirSync(logDir, { recursive: true })
  const out = fs.openSync(path.join(logDir, 'server.log'), 'a')
  child = fork(serverEntry(), [], {
    env: {
      ...process.env,
      ...detectProxyEnv(),
      ELECTRON_RUN_AS_NODE: '1', // 用 Electron 自带 Node 跑服务，免单独分发 node.exe
      PORT: String(port),
      // 默认只绑回环；用户在「我 → 设置」打开「允许手机连接」后改绑 0.0.0.0（局域网明文，绑定类接口仍限本机）
      MAILMSG_BIND: loadPcConfig().lan ? '0.0.0.0' : '127.0.0.1',
      MAILMSG_DATA_DIR: dataDir,
    },
    stdio: ['ignore', out, out, 'ipc'],
  })
  child.on('exit', code => {
    if (!quitting) console.log(`[mailmsg] 邮件服务进程退出：${code}（重启应用可恢复）`)
  })
}

// 开关切换时重启内嵌服务（复用原端口：手机已存的地址不变）
async function restartServer() {
  if (!currentPort) return
  if (child) { try { child.kill() } catch { /* 已退出 */ } ; child = null }
  await new Promise(r => setTimeout(r, 600))
  startServer(currentPort)
  try { await waitPort(currentPort) } catch { /* 端口被占时下次启动会再换 */ }
}

function waitPort(port, timeout = 20000) {
  const t0 = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      const s = net.connect(port, '127.0.0.1')
      s.once('connect', () => { s.destroy(); resolve() })
      s.once('error', () => {
        s.destroy()
        if (Date.now() - t0 > timeout) reject(new Error('本地邮件服务启动超时'))
        else setTimeout(tick, 300)
      })
    }
    tick()
  })
}

const FALLBACK_PAGE = `data:text/html;charset=utf-8,` + encodeURIComponent(`
<!doctype html><meta charset="utf-8"><title>邮信</title>
<body style="font-family:sans-serif;background:#f5f6f8;margin:0;padding:48px 28px;color:#1f2329">
<h2 style="margin:0 0 12px">本地邮件服务未能启动</h2>
<p style="color:#646a73;line-height:1.8;margin:0">
本应用需要在本机启动一个仅监听 127.0.0.1 的邮件服务。请检查端口 ${PORT_CANDIDATES[0]}–${PORT_CANDIDATES[PORT_CANDIDATES.length - 1]} 是否被占用，
或查看日志：%APPDATA%\\MailMessage\\logs\\server.log<br><br>
关闭本窗口后重新启动应用通常可恢复。</p></body>`)

async function createWindow(base) {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 860,
    minHeight: 560,
    title: '邮信 MailMessage',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })
  try {
    await win.loadURL(base)
  } catch {
    await win.loadURL(FALLBACK_PAGE)
  }
  // 新窗口一律交给系统浏览器，应用窗口内不弹第三方页
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  // 页面内导航只允许留在本机服务（防误点/重定向把应用窗当浏览器用）；其余交系统浏览器
  const localOrigin = (() => { try { return new URL(base).origin } catch { return null } })()
  win.webContents.on('will-navigate', (e, url) => {
    if (localOrigin && (url === localOrigin || url.startsWith(localOrigin + '/'))) return
    e.preventDefault()
    shell.openExternal(url).catch(() => {})
  })
  // 禁止页面注入 webview（避免 node 能力经第三方标签页泄漏）
  win.webContents.on('will-attach-webview', e => e.preventDefault())
  if (SMOKE) {
    let pageOk = false
    let apiOk = false
    try { pageOk = await fetch(base).then(r => r.ok).catch(() => false) } catch {}
    try { apiOk = !!(await (await fetch(base + '/api/accounts')).json()) } catch {}
    const result = { ts: new Date().toISOString(), port: new URL(base).port, page: pageOk, api: apiOk }
    try {
      fs.writeFileSync(path.join(ensureUserData(), 'logs', 'smoke.json'), JSON.stringify(result))
    } catch {}
    console.log('[smoke]', JSON.stringify(result))
    app.quit()
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus() }
  })
  ipcMain.on('mailmsg:version', e => { e.returnValue = app.getVersion() })
  ipcMain.handle('mailmsg:check-updates', () => updater.check({ fromUser: true }))
  ipcMain.handle('mailmsg:lan-info', () => ({ enabled: Boolean(loadPcConfig().lan), addrs: lanAddrs(), port: currentPort }))
  ipcMain.handle('mailmsg:set-lan', async (_e, on) => {
    const c = loadPcConfig()
    c.lan = Boolean(on)
    savePcConfig(c)
    await restartServer()
    return { ok: true, enabled: Boolean(on), addrs: lanAddrs(), port: currentPort }
  })
  app.whenReady().then(async () => {
    const port = await pickPort()
    if (!port) {
      console.error('[mailmsg] 无可用端口')
      await createWindow(FALLBACK_PAGE)
      updater.scheduleStartupCheck(app, win)
      return
    }
    currentPort = port
    startServer(port)
    try {
      await waitPort(port)
    } catch (e) {
      console.error('[mailmsg]', e.message)
    }
    await createWindow(`http://127.0.0.1:${port}`)
    updater.scheduleStartupCheck(app, win)
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    quitting = true
    if (child) { try { child.kill() } catch {} }
  })
}
