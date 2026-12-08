// 京粉（京东联盟）开放平台：签名 + 网关查询 + 结果归一。
// 密钥只在请求体经 loopback 过手（见 api.mjs /api/jd/query），不落盘、不写日志。
import { createHash } from 'node:crypto'

export const JD_GATEWAY = 'https://api.jd.com/routerjson'
export const DEFAULT_METHOD = 'jd.union.open.goods.query'
export const DEFAULT_BIZ = { pageIndex: 1, pageSize: 20, sortType: 3 } // sortType 3 = 销量降序

/** 网关签名（实测校准）：secret + 全部参数按 key ASCII 升序 key+value 拼接 + secret，MD5 取大写 HEX。
 *  依据官方 Python SDK jd/api/base.py::sign。HMAC-SHA256 会被判「无效签名」。 */
export function jdSign(params, secretKey) {
  const raw = Object.keys(params).filter(k => k !== 'sign').sort()
    .map(k => `${k}${params[k]}`).join('')
  return createHash('md5').update(secretKey + raw + secretKey, 'utf8').digest('hex').toUpperCase()
}

/** 网关要求的时间戳：北京时间，形如 2026-12-07 20:19:05.000+0800（对齐官方 SDK 的 %Y-%m-%d %H:%M:%S.000%z）。
 *  毫秒数字符串会被判「时间戳参数不正确」。 */
export function jdTimestamp(d = new Date()) {
  const s = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(d)
  return `${s}.000+0800`
}

export function buildJdQuery({ appKey, secretKey, method = DEFAULT_METHOD, biz = DEFAULT_BIZ, siteId = '' }) {
  const params = {
    method,
    app_key: appKey,
    timestamp: jdTimestamp(),
    v: '1.0',
    '360buy_param_json': JSON.stringify({ goodsReqDTO: biz || {} }), // 官方 SDK 会包一层 DTO 名
  }
  if (siteId) params.siteId = siteId
  params.sign = jdSign(params, secretKey)
  return params
}

/** 发起查询：返回原始响应对象。result 字段通常是 JSON 字符串，这里解一层方便前端映射。 */
export async function jdQuery(opts) {
  const qs = new URLSearchParams(buildJdQuery(opts)).toString()
  const r = await fetch(`${JD_GATEWAY}?${qs}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  const text = await r.text()
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  let j
  try { j = JSON.parse(text) } catch { throw new Error('网关返回非 JSON') }
  // 实测网关错误体键名为 error_response（snake_case）；兼容文档里的 errorResponse
  const er = j && (j.error_response || j.errorResponse)
  if (er) throw new Error(String(er.zh_desc || er.en_desc || ('京东网关错误码 ' + (er.code || ''))))
  if (j && String(j.code ?? '') !== '' && String(j.code) !== '0') throw new Error(String(j.message || ('京东网关返回错误码 ' + j.code)))
  if (j && typeof j.result === 'string') { try { j.resultJson = JSON.parse(j.result) } catch { /* 原样保留 */ } }
  return j
}
