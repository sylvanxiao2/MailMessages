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

// macOS：universal 包优先，其次 arm64 / x64（dmg 供安装，zip 由用户按需自取）
const macDmg =
  [`MailMessage-${version}-mac-universal.dmg`, `MailMessage-${version}-mac-arm64.dmg`, `MailMessage-${version}-mac-x64.dmg`]
    .map(f => path.join(releaseDir, f))
    .find(p => fs.existsSync(p))
if (macDmg) {
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(macDmg)).digest('hex')
  downloads.mac = { url: `${base}/${path.basename(macDmg)}`, sha256 }
} else {
  console.warn(`[manifest] 未找到 macOS dmg，清单将不含 mac 下载项`)
}

const manifest = {
  version,
  // 强制更新基线：只有低于此版本的客户端才强制升级，其余版本由用户自行选择
  // （立即更新 / 稍后提醒 / 跳过此版本）。需要全员强制时手动调高这里并重发 Release。
  minVersion: '0.1.0',
  releasedAt: new Date().toISOString(),
  notes: '',
  downloads,
}
const out = path.join(releaseDir, 'mailmessage-latest.json')
fs.writeFileSync(out, JSON.stringify(manifest, null, 2))
console.log('[manifest]', out)
