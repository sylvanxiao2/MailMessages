import { randomBytes, createHash } from 'node:crypto'
export const PRESETS = {
  qq: { imap: { host: 'imap.qq.com', port: 993, secure: true }, smtp: { host: 'smtp.qq.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  '163': { imap: { host: 'imap.163.com', port: 993, secure: true }, smtp: { host: 'smtp.163.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  gmail: { imap: { host: 'imap.gmail.com', port: 993, secure: true }, smtp: { host: 'smtp.gmail.com', port: 465, secure: true }, kinds: ['app-password', 'oauth2'], oauth: { authUrl: 'https://accounts.google.com/o/oauth2/v2/auth', tokenUrl: 'https://oauth2.googleapis.com/token', scope: 'https://mail.google.com/', extra: { access_type: 'offline', prompt: 'consent' } } },
  outlook: { imap: { host: 'outlook.office365.com', port: 993, secure: true }, smtp: { host: 'smtp.office365.com', port: 587, secure: false }, kinds: ['oauth2'], oauth: { authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', scope: 'offline_access https://outlook.office365.com/IMAP.AccessAsUser.All https://outlook.office365.com/SMTP.Send', extra: {} } },
  sina: { imap: { host: 'imap.sina.com', port: 993, secure: true }, smtp: { host: 'smtp.sina.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  sohu: { imap: { host: 'imap.sohu.com', port: 993, secure: true }, smtp: { host: 'smtp.sohu.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  aliyun: { imap: { host: 'imap.aliyun.com', port: 993, secure: true }, smtp: { host: 'smtp.aliyun.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  // 腾讯企业邮（exmail）：企业邮箱通用性例，域名企业邮箱请走「其他邮箱」自定义
  exmail: { imap: { host: 'imap.exmail.qq.com', port: 993, secure: true }, smtp: { host: 'smtp.exmail.qq.com', port: 465, secure: true }, kinds: ['authcode'], oauth: null },
  mock: { imap: { host: process.env.MAILMSG_MOCK_IMAP_HOST || '127.0.0.1', port: +(process.env.MAILMSG_MOCK_IMAP_PORT || 1143), secure: false }, smtp: { host: process.env.MAILMSG_MOCK_SMTP_HOST || '127.0.0.1', port: +(process.env.MAILMSG_MOCK_SMTP_PORT || 1025), secure: false }, kinds: ['authcode'], oauth: null },
}
// custom（其他邮箱）无预置参数：服务器配置存在账户记录里（rec.imap / rec.smtp），由调用方一并传入
export function assertKind(provider, kind) {
  if (provider === 'mock' && process.env.MAILMSG_MOCK !== '1') throw Object.assign(new Error('VALIDATION: mock 仅测试模式可用'), { code: 'VALIDATION' })
  if (provider === 'custom') {
    if (kind !== 'authcode') throw Object.assign(new Error('VALIDATION: 其他邮箱仅支持授权码 / 密码'), { code: 'VALIDATION' })
    return
  }
  const p = PRESETS[provider]
  if (!p || !p.kinds.includes(kind)) throw Object.assign(new Error('VALIDATION: 服务商与凭据类型不匹配'), { code: 'VALIDATION' })
}
// 账户记录 → 服务器参数：预置走 PRESETS，custom 读记录内保存的明文配置（非凭据）
export function serversOf(rec) {
  if (!rec) throw Object.assign(new Error('VALIDATION: 账户不存在'), { code: 'VALIDATION' })
  if (rec.provider === 'custom') {
    if (!rec.imap || !rec.smtp) throw Object.assign(new Error('VALIDATION: 该账户缺少服务器配置'), { code: 'VALIDATION' })
    return { imap: rec.imap, smtp: rec.smtp }
  }
  const p = PRESETS[rec.provider]
  if (!p) throw Object.assign(new Error('VALIDATION: 未知服务商'), { code: 'VALIDATION' })
  return p
}
export const pkce = () => { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') } }
export function buildAuthUrl(provider, clientId, state, challenge, redirect) {
  const o = PRESETS[provider].oauth
  const u = new URL(o.authUrl)
  u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, scope: o.scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...o.extra }).toString()
  return u.toString()
}
export async function exchangeCode(provider, clientId, code, verifier, redirect) {
  const o = PRESETS[provider].oauth
  const res = await fetch(o.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }) })
  if (!res.ok) throw Object.assign(new Error('OAuth 换 token 失败'), { code: 'AUTH_FAILED' })
  const j = await res.json()
  return { access: j.access_token, refresh: j.refresh_token || '', expiresAt: Date.now() + (j.expires_in || 3600) * 1000 }
}
export async function refreshToken(provider, clientId, refresh) {
  const o = PRESETS[provider].oauth
  const res = await fetch(o.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, refresh_token: refresh, grant_type: 'refresh_token' }) })
  if (!res.ok) throw Object.assign(new Error('授权已过期，请重新授权'), { code: 'REAUTH_NEEDED' })
  const j = await res.json()
  return { access: j.access_token, refresh: j.refresh_token || refresh, expiresAt: Date.now() + (j.expires_in || 3600) * 1000 }
}