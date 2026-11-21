// QA 截图：headless Chrome + CDP（Node 内置 WebSocket），live 各视图 + demo 回归
import { spawn } from 'node:child_process'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const OUT = join(import.meta.dirname, 'shots')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9333', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'mm-shots-')), '--window-size=390,844', 'about:blank',
], { stdio: 'ignore' })
process.on('exit', () => { try { chrome.kill() } catch {} })

let target
for (let i = 0; i < 40 && !target; i++) {
  await sleep(300)
  try { target = await (await fetch('http://127.0.0.1:9333/json/new?http://localhost:5173/%23/?entered=1%26tab=chats', { method: 'PUT' })).json() } catch {}
}
if (!target) { console.error('chrome devtools not reachable'); chrome.kill(); process.exit(1) }

const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
let mid = 0
const pending = new Map()
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } }
const send = (method, params = {}) => new Promise(res => { const i = ++mid; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const ev = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails))
  return r.result?.result?.value
}
const clickText = t => ev(`(() => {
  const els = [...document.querySelectorAll('button, .trow, .cell, [role=button], a, li, div, span')].filter(e => e.textContent.trim() === ${JSON.stringify(t)})
  const e = els[els.length - 1]
  if (!e) return 'MISS ' + ${JSON.stringify(t)}
  ;(e.closest('button, [role=button], .trow, .cell, li, a') || e).click()
  return 'ok'
})()`)
const back = () => ev(`(() => { const b = document.querySelector('.adm-nav-bar-back, .mm-navbar [class*=back]'); if (b) { b.click(); return 'ok' } return 'MISS back' })()`)
const shot = async name => {
  await sleep(700)
  const r = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'))
  console.log('shot', name)
}
const waitFor = async (expr, ms = 10000) => {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(300) }
  throw new Error('waitFor timeout: ' + expr)
}

await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await sleep(1500)
await ev(`localStorage.setItem('mailmessage-mode', 'live'); localStorage.removeItem('mailmessage-h5-live-v1'); location.reload(); 'ok'`)
await waitFor(`document.body.innerText.includes('Boss') && !document.body.innerText.includes('同步中')`)
await shot('live-chats')

console.log(await ev(`document.querySelectorAll('.trow')[0].click(); 'ok'`))
await waitFor(`document.body.innerText.includes('please review asap')`)
await shot('live-chat')

console.log(await back())
await sleep(400)
console.log(await clickText('我'))
await sleep(400)
console.log(await clickText('绑定邮箱'))
await waitFor(`document.body.innerText.includes('me@x.com')`)
await shot('live-accounts')

console.log(await clickText('绑定新邮箱'))
await waitFor(`document.body.innerText.includes('服务商')`)
await shot('live-bind')

console.log(await back()); await sleep(300)
console.log(await back()); await sleep(300)
console.log(await clickText('邮件')); await sleep(400)
console.log(await ev(`document.querySelector('[aria-label=更多]')?.click() || 'MISS 更多'`)); await sleep(400)
console.log(await clickText('写邮件'))
await waitFor(`document.body.innerText.includes('收件人') || document.body.innerText.includes('主题')`)
await shot('live-compose')

await ev(`localStorage.setItem('mailmessage-mode', 'demo'); location.reload(); 'ok'`)
await waitFor(`document.body.innerText.includes('文件传输助手') || document.querySelectorAll('.trow').length > 3`)
await shot('demo-chats')

ws.close()
chrome.kill()
console.log('done')
process.exit(0)