import { createWechat } from './wechat.mjs'

const report = createWechat().preflight()
console.log(JSON.stringify(report))
process.exitCode = report.ready ? 0 : 1
