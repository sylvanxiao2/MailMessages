import { existsSync } from 'node:fs'
import { join } from 'node:path'
import express from 'express'
import { createApp } from './api.mjs'
import { createSync } from './sync.mjs'
import * as vault from './vault.mjs'

const engine = createSync()
const app = createApp({ engine })
// 生产期单进程同时服务 dist/ 静态文件与 API（spec §2）；开发期 dist 不存在则仅 API（Vite 代理 /api）
const dist = join(import.meta.dirname, '..', 'dist')
if (existsSync(dist)) app.use(express.static(dist))
// 注意：OAuth redirect_uri 固定 http://127.0.0.1:8787/api/oauth/callback（见 api.mjs）；
// PORT 可改监听端口，但改后与服务商登记的回调地址不一致，OAuth 绑定将失效
const port = +(process.env.PORT || 8787)
app.listen(port, '127.0.0.1', () => { // 只绑 loopback
  console.log(`MailMessage live server: http://127.0.0.1:${port}（仅 loopback）`) // 启动日志不含任何凭据
  for (const r of vault.list()) engine.start(r.id) // 重启后恢复已绑定账户的同步
})