import { existsSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { createApp } from './api.mjs'
import { createSync } from './sync.mjs'
import * as vault from './vault.mjs'
import { fetchFeed } from './rss.mjs'
import * as feeds from './feeds.mjs'

const engine = createSync()
const app = createApp({ engine })
// RSS 订阅轮询：启动即补一轮（停服期间错过的更新），此后每 30min 一次；失败只记 lastError，不打断其他源
const FEED_INTERVAL = 30 * 60 * 1000
const feedTick = async (first) => {
  if (!feeds.list().length) return
  await feeds.syncAll(fetchFeed, (s, r) => {
    if (r.error) console.log(`[feeds] ${s.name} 同步失败：${r.error}`)
    else if (!first && r.added) console.log(`[feeds] ${s.name} 新增 ${r.added} 篇`)
  })
}
setTimeout(() => feedTick(true).catch(() => { /* 首抓失败已落在各源 lastError */ }), 3000)
setInterval(() => feedTick(false).catch(() => { /* 单源失败不影响其余 */ }), FEED_INTERVAL)
// 生产期单进程同时服务 dist/ 静态文件与 API（spec §2）；开发期 dist 不存在则仅 API（Vite 代理 /api）
const dist = join(import.meta.dirname, '..', 'dist')
if (existsSync(dist)) app.use(express.static(dist))
// 注意：OAuth redirect_uri 固定 http://127.0.0.1:8787/api/oauth/callback（见 api.mjs）；
// PORT 可改监听端口，但改后与服务商登记的回调地址不一致，OAuth 绑定将失效
const port = +(process.env.PORT || 8787)
// 安全红线：默认只绑 loopback。MAILMSG_BIND 是给手机等局域网设备做真机验证的显式开关——
// 打开后邮件正文/附件经局域网明文 HTTP 传输，所以绑定类接口仍只认本机请求（见 api.mjs requireLoopback）
const bind = process.env.MAILMSG_BIND || '127.0.0.1'
const openLan = /^(0\.0\.0\.0|::)$/.test(bind)
app.listen(port, bind, () => {
  const shown = bind === '::' ? '[::]' : bind
  console.log(`MailMessage live server: http://${shown}:${port}` + (openLan ? '' : '（仅 loopback）')) // 启动日志不含任何凭据；显示真实绑定地址，不误报 127.0.0.1
  if (openLan) {
    const ips = Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address)
    console.log(`!! MAILMSG_BIND 已放开局域网监听，同网设备可访问：${ips.join(' / ') || '（未识别到局域网 IPv4，请用 ipconfig 核对实际地址）'}:${port}`)
    console.log(`!! 绑定邮箱仍请在电脑上打开 http://127.0.0.1:${port} 完成；真机验证结束后去掉该环境变量重启服务`)
  }
  for (const r of vault.list()) engine.start(r.id) // 重启后恢复已绑定账户的同步
})