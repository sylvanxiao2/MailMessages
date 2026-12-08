// 生成随发布附件上传的升级清单 release/mailmessage-latest.json
// 用法：构建后执行 npm run manifest；把该文件与安装包一起作为 GitHub Release 附件。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = pkg.version
const releaseDir = path.join(root, 'release')

const base = `https://github.com/sylvanxiao2/MailMessages/releases/download/v${version}`
const exeName = `MailMessage-${version}-setup.exe`
const exePath = path.join(releaseDir, exeName)

const downloads = {}
if (fs.existsSync(exePath)) {
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(exePath)).digest('hex')
  downloads.win = { url: `${base}/${exeName}`, sha256 }
} else {
  console.warn(`[manifest] 未找到 ${exeName}，清单将不含 win 下载项`)
}

const manifest = {
  version,
  minVersion: version,
  releasedAt: new Date().toISOString(),
  notes: '',
  downloads,
}
const out = path.join(releaseDir, 'mailmessage-latest.json')
fs.writeFileSync(out, JSON.stringify(manifest, null, 2))
console.log('[manifest]', out)
