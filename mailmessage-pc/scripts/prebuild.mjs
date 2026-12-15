// 组装随安装包分发的运行时：web dist + 服务端（仅生产依赖）。
// 产物在 .build/app/{dist,server}，由 electron-builder extraResources 映射到 resources/app。
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const repo = path.resolve(root, '..')
const stage = path.join(root, '.build', 'app')

rmSync(stage, { recursive: true, force: true })
mkdirSync(path.join(stage, 'server'), { recursive: true })

// 1) 前端产物（需先 npm run build；这里只复制现成 dist）
const distSrc = path.join(repo, 'mailmessage-h5', 'dist')
cpSync(distSrc, path.join(stage, 'dist'), { recursive: true })

// 2) 服务端运行期文件（不含 test/ 与 data/）
const SERVER_FILES = [
  'index.mjs', 'api.mjs', 'attachment.mjs', 'auth.mjs', 'feeds.mjs', 'jd.mjs', 'mapper.mjs',
  'mime.mjs', 'providers.mjs', 'rss.mjs', 'search.mjs', 'sync.mjs', 'tools.mjs', 'vault.mjs',
  'wechat.mjs', 'wechat-preflight.mjs',
  'package.json', 'package-lock.json',
]
const serverSrc = path.join(repo, 'mailmessage-h5', 'server')
for (const f of SERVER_FILES) cpSync(path.join(serverSrc, f), path.join(stage, 'server', f))

// 3) 仅安装生产依赖
const serverStage = path.join(stage, 'server')
// Windows 上 npm 是 npm.cmd，且 Node ≥20 起无 shell 不允许执行批处理，必须开 shell
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const run = args => execFileSync(NPM, args, { cwd: serverStage, stdio: 'inherit', shell: process.platform === 'win32' })
try {
  run(['ci', '--omit=dev'])
} catch (e) {
  console.warn(`[prebuild] npm ci 失败（${e.status || e.code || e.message}），回落 npm install --omit=dev`)
  run(['install', '--omit=dev'])
}
console.log('[prebuild] staged ->', stage)
