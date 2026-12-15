/* 发现页小工具的真实数据源（今日天气 / 汇率换算）：与 RSS 同构——浏览器不直连外部服务，
   统一由本机服务代理抓取（绕开 CORS、请求里不含任何本机身份信息），带超时与内存缓存。
   - 天气：Open-Meteo（免密钥，geocoding + forecast；数据需署名，见页面 Hint）
   - 汇率：open.er-api.com（免密钥，每日更新的参考汇率，非银行牌价） */
const UA = 'MailMessage-Local/0.2 (+private mail client)'
const TIMEOUT = 15_000
const GEO_TTL = 24 * 3600e3 // 城市坐标几乎不变
const WEATHER_TTL = 10 * 60e3
const FX_TTL = 60 * 60e3
const geoCache = new Map(), weatherCache = new Map()
let fxCache = null

export class ToolsError extends Error {
  constructor(message, code) { super(message); this.code = code }
}
const enc = encodeURIComponent
async function fetchJson(url) {
  let res
  try { res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) }) }
  catch (e) { throw new ToolsError('无法连接数据服务：' + e.message, 'TOOLS_NET') }
  if (!res.ok) throw new ToolsError(`数据服务返回异常状态码（HTTP ${res.status}）`, 'TOOLS_HTTP')
  try { return await res.json() } catch (e) { throw new ToolsError('数据服务返回了非 JSON 响应', 'TOOLS_PARSE') }
}

/* ---- 天气：城市名 → Open-Meteo 坐标 → 当前 + 未来几天 ----
   只回归一后的纯数据；emoji 与中文描述由前端映射（展示层职责） */
export async function weatherOf(city) {
  const key = city.toLowerCase()
  const hit = weatherCache.get(key)
  if (hit && Date.now() - hit.ts < WEATHER_TTL) return hit.data
  let geo = geoCache.get(key)
  if (!geo || Date.now() - geo.ts >= GEO_TTL) {
    const g = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${enc(city)}&count=1&language=zh&format=json`)
    const r = (g && Array.isArray(g.results) ? g.results : [])[0]
    // 用 VALIDATION 而非 NOT_FOUND：后者在 api.mjs HINTS 里指向邮箱账户语义，会给出错误行动建议
    if (!r) throw new ToolsError(`没有找到城市「${city}」，换个写法试试（如「杭州」或「Hangzhou」）`, 'VALIDATION')
    geo = { name: String(r.name || city), admin1: r.admin1 ? String(r.admin1) : '', country: r.country ? String(r.country) : '', lat: r.latitude, lon: r.longitude, ts: Date.now() }
    geoCache.set(key, geo)
  }
  const w = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}`
    + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=6')
  const c = w && w.current, d = w && w.daily
  if (!c || !d || !Array.isArray(d.time) || !d.time.length) throw new ToolsError('天气服务返回结构异常', 'TOOLS_PARSE')
  const data = {
    city: { name: geo.name, admin1: geo.admin1, country: geo.country },
    current: {
      t: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
      wind: num(c.wind_speed_10m), dir: num(c.wind_direction_10m), code: num(c.weather_code),
    },
    // 第 1 条就是今天（timezone=auto），保留全部交给前端决定展示几天
    days: d.time.map((date, i) => ({ date, code: num(d.weather_code && d.weather_code[i]), hi: num(d.temperature_2m_max && d.temperature_2m_max[i]), lo: num(d.temperature_2m_min && d.temperature_2m_min[i]) })),
    ts: Date.now(),
  }
  weatherCache.set(key, { data, ts: Date.now() })
  return data
}

/* ---- 汇率：open.er-api.com（base=USD），换算出「1 外币 = ? CNY」 ----
   rates[CUR] 是 1 USD = N CUR，故 1 CUR = rates.CNY / rates[CUR] CNY */
const WATCH = ['USD', 'EUR', 'JPY', 'GBP', 'HKD']
export async function fxRates() {
  if (fxCache && Date.now() - fxCache.ts < FX_TTL) return fxCache.data
  const j = await fetchJson('https://open.er-api.com/v6/latest/USD')
  const rates = j && j.rates
  if (!j || j.result !== 'success' || !rates || !num(rates.CNY)) throw new ToolsError('汇率服务返回结构异常', 'TOOLS_PARSE')
  const out = {}
  for (const k of WATCH) { const v = num(rates[k]); if (v > 0) out[k] = +(num(rates.CNY) / v).toFixed(4) }
  if (!out.USD) throw new ToolsError('汇率服务缺少美元汇率', 'TOOLS_PARSE')
  const data = { base: 'CNY', quote: 'USD/CNY=' + num(rates.CNY).toFixed(4), updated: String(j.time_last_update_utc || ''), rates: out, ts: Date.now() }
  fxCache = { data, ts: Date.now() }
  return data
}

const num = v => (Number.isFinite(Number(v)) ? Number(v) : null)
