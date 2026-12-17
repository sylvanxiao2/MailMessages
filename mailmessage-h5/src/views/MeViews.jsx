import React, { useEffect, useState } from 'react'
import { Input, Selector, Switch, TextArea, Dialog, Toast } from 'antd-mobile'
import * as S from '../store.js'
import { req, setMode, getSvc, setSvc, getToken, setToken } from '../api.js'
import { PERM } from '../notify.js'
import { BrandLogo, Icon } from '../icons.jsx'
import { Cell, Card, EmptyBox, Banner, Hint, MeAvatar, NavTextBtn, PageNav, Skeleton, confirmDialog } from '../ui.jsx'
import { folderLabel } from '../live-adapter.js'

/* ---------- 个人资料 ---------- */
export function Profile() {
  S.useStore()
  const state = S.getState()
  const m = state.me
  return (
    <>
      <PageNav title="个人资料" right={<NavTextBtn onClick={() => S.push('editProfile')}>编辑</NavTextBtn>} />
      <div className="scroll">
        <Card style={{ marginTop: 10 }}>
          <div className="profile-hero">
            <MeAvatar size={84} />
            <div className="pname">{m.name}</div>
            <div className="pid">邮信号：{m.mailId}</div>
          </div>
        </Card>
        <div className="form-block">
          <div className="form-row"><label>个性签名</label><span className="val" style={{ justifyContent: 'flex-start', textAlign: 'left' }}>{m.signature}</span></div>
          <div className="form-row"><label>主邮箱</label><span className="val">{state.accounts.find(a => a.primary)?.email || '—'}</span></div>
          <div className="form-row"><label>往来邮件</label><span className="val">{state.threads.reduce((s, t) => s + t.messages.length, 0)} 封</span></div>
          <div className="form-row"><label>联系人</label><span className="val">{S.savedContacts().length} 位</span></div>
        </div>
      </div>
    </>
  )
}
const EMOJIS = ['📮', '✉️', '📯', '🕊️', '🌿', '🏔️', '📷', '☕', '🦊', '🐳']
export function EditProfile() {
  S.useStore()
  const m = S.getState().me
  const [name, setName] = useState(m.name)
  const [sig, setSig] = useState(m.signature)
  return (
    <>
      <PageNav title="编辑资料" right={<NavTextBtn onClick={() => S.saveProfile(name, sig)}>保存</NavTextBtn>} />
      <div className="scroll">
        <div className="form-block">
          <div className="form-row"><label>昵称</label><Input className="field" value={name} onChange={setName} maxLength={12} /></div>
          <div className="form-row"><label>个性签名</label><Input className="field" value={sig} onChange={setSig} maxLength={40} /></div>
        </div>
        <div className="sec-label">头像底色</div>
        <div className="form-block">
          <div className="swatch-row">
            {S.AV_COLORS.map(c => (
              <button key={c} className={'swatch' + (c === m.avatarColor ? ' sel' : '')} style={{ background: c }} aria-label={'底色 ' + c}
                onClick={() => { m.avatarColor = c; S.save() }} />
            ))}
          </div>
        </div>
        <div className="sec-label">头像图案</div>
        <div className="form-block">
          <div className="swatch-row">
            {EMOJIS.map(e => (
              <button key={e} className={'swatch' + (e === m.avatarEmoji ? ' sel' : '')} style={{ background: 'var(--surface-2)' }} aria-label={'图案 ' + e}
                onClick={() => { m.avatarEmoji = e; S.save() }}>{e}</button>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}

/* ---------- 绑定邮箱 ---------- */
export function Accounts() {
  S.useStore()
  if (S.mode() === 'live') return <AccountsLive />
  const state = S.getState()
  return (
    <>
      <PageNav title="绑定邮箱" right={<button className="navbtn" aria-label="添加邮箱" onClick={() => S.push('addAccount')}><Icon name="plus" size={21} strokeWidth={2.2} /></button>} />
      <div className="scroll">
        <Card style={{ marginTop: 10 }}>
          {state.accounts.map(a => {
            const ts = state.threads.filter(t => t.account === a.id)
            const un = ts.reduce((s, t) => s + (t.muted ? 0 : t.unread), 0)
            return (
              <div className="acct-item" key={a.id}>
                <div className="aicon" style={{ background: `color-mix(in srgb, ${a.color} 75%, #000)` }}>{a.provider[0]}</div>
                <div className="abody">
                  <div className="aemail">{a.email}</div>
                  <div className="aprov">{a.provider} · {ts.length} 个会话{un ? <span style={{ color: 'var(--red)', fontWeight: 700 }}> · {un} 未读</span> : null}</div>
                </div>
                {a.primary ? <span className="primary-tag">主账号</span> : <div className="aacts"><button onClick={() => S.setPrimary(a.id)}>设为主账号</button></div>}
                <div className="aacts">
                  <button onClick={() => S.setScope(a.id)}>查看</button>
                  <button className="del" onClick={async () => {
                    if (state.accounts.length === 1) { S.toast('至少保留一个绑定邮箱'); return }
                    if (await confirmDialog({ title: '解绑邮箱？', content: `${a.email} 将不再接收新邮件，其会话与内容归入主账号。`, okText: '解绑', danger: true })) S.delAccount(a.id)
                  }}>解绑</button>
                </div>
              </div>
            )
          })}
        </Card>
        <button className="mm-btn primary block" onClick={() => S.push('addAccount')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="plus" size={15} /> 绑定新邮箱</span>
        </button>
        <div className="list-foot" style={{ textAlign: 'left' }}>绑定的邮箱都会汇入同一个「邮件」列表；点顶部标题下拉切换邮箱后，邮件 / 通讯录 / 发现同步过滤；写信发件人跟随当前邮箱范围，全部邮箱范围时默认用主账号；未绑定时不会连接真实邮箱。</div>
      </div>
    </>
  )
}
export function AddAccount() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  return (
    <>
      <PageNav title="绑定新邮箱" />
      <div className="scroll">
        <div className="form-block">
          <div className="form-row"><label>邮箱地址</label><Input className="field" value={email} onChange={setEmail} placeholder="name@example.com" type="email" /></div>
          <div className="form-row"><label>授权码</label><Input className="field" value={code} onChange={setCode} placeholder="体验时可任意填写（4 位以上）" type="password" /></div>
        </div>
        <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>支持网易 / QQ / Gmail / Outlook / 企业邮箱，将按域名自动识别服务商。</div>
        <button className="mm-btn primary block" onClick={() => S.bindAccount(email, code)}>绑定</button>
      </div>
    </>
  )
}

/* ---------- live：已绑定账号（真实邮箱） ---------- */
const LIVE_STATUS = { ready: '已同步', syncing: '同步中…', offline: '离线', reauth: '需重新授权' }
function AccountsLive() {
  const state = S.getState()
  const unbind = async a => {
    if (!(await confirmDialog({ title: '解绑邮箱？', content: `${a.email} 的凭据将从本机加密库删除，其会话缓存随之移除。`, okText: '解绑', danger: true }))) return
    try {
      await req(`/accounts/${encodeURIComponent(a.id)}`, { method: 'DELETE' })
      await S.liveRefresh()
      S.toast('已解绑 ' + a.email)
    } catch (e) { S.toast(e.hint || e.message || '解绑失败') }
  }
  return (
    <>
      <PageNav title="绑定邮箱" right={<button className="navbtn" aria-label="添加邮箱" onClick={() => S.push('bindLive')}><Icon name="plus" size={21} strokeWidth={2.2} /></button>} />
      <div className="scroll">
        {state.accounts.length ? (
          <Card style={{ marginTop: 10 }}>
            {state.accounts.map(a => {
              const st = S.liveStatusOf(a.id)
              const ts = state.threads.filter(t => t.account === a.id)
              const un = ts.reduce((s, t) => s + (t.muted ? 0 : t.unread), 0)
              return (
                <div className="acct-item" key={a.id}>
                  <div className="aicon" style={{ background: `color-mix(in srgb, ${a.color} 75%, #000)` }}>{(a.label || a.provider)[0]}</div>
                  <div className="abody">
                    <div className="aemail">{a.email}</div>
                    <div className="aprov">{a.label || a.provider} · {LIVE_STATUS[st] || '未知'} · {ts.length} 个会话{un ? <span style={{ color: 'var(--red)', fontWeight: 700 }}> · {un} 未读</span> : null}</div>
                  </div>
                  {a.primary ? <span className="primary-tag">主账号</span> : <div className="aacts"><button onClick={() => S.setPrimary(a.id)}>设为主账号</button></div>}
                  <div className="aacts">
                    <button onClick={() => S.setScope(a.id)}>查看</button>
                    <button className="del" onClick={() => unbind(a)}>解绑</button>
                  </div>
                </div>
              )
            })}
          </Card>
        ) : <EmptyBox title="尚未绑定邮箱" desc="绑定后邮件经本地服务真实收发" action={{ label: '绑定第一个邮箱', onClick: () => S.push('bindLive') }} />}
        <button className="mm-btn primary block" onClick={() => S.push('bindLive')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="plus" size={15} /> 绑定新邮箱</span>
        </button>
        <div className="list-foot" style={{ textAlign: 'left' }}>真实邮箱经本地服务（127.0.0.1:8787）收发：凭据加密保存在本机，绝不回传页面；解绑即删除凭据。首拉近 30 天、每文件夹最多 200 封。</div>
      </div>
    </>
  )
}

/* ---------- live：绑定表单（预设/kind/凭据/OAuth 引导） ---------- */
const LIVE_PROVIDERS = [
  { key: 'qq', name: 'QQ 邮箱', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: '163', name: '网易 163', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: 'gmail', name: 'Gmail', kinds: [{ key: 'app-password', name: '应用专用密码' }, { key: 'oauth2', name: 'OAuth 授权' }] },
  { key: 'outlook', name: 'Outlook', kinds: [{ key: 'oauth2', name: 'OAuth 授权' }] },
  { key: 'sina', name: '新浪邮箱', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: 'sohu', name: '搜狐邮箱', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: 'aliyun', name: '阿里云邮箱', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: 'exmail', name: '腾讯企业邮', kinds: [{ key: 'authcode', name: '授权码' }] },
  { key: 'custom', name: '其他邮箱（自定义）', kinds: [{ key: 'authcode', name: '授权码 / 密码' }] },
]
const KIND_HINTS = {
  authcode: '先在邮箱设置中开通 IMAP/SMTP 服务，再获取授权码（不是登录密码）',
  'app-password': 'Google 账号 → 安全性 → 两步验证 → 应用专用密码；国内网络可能需代理',
  oauth2: '需先在服务商控制台创建 OAuth 应用，回调地址登记为 http://127.0.0.1:8787/api/oauth/callback',
}
// 「其他邮箱」的服务商参数由用户填（企业邮箱/域名邮箱通用）；安全上限公网主机，防内网探测
const CUSTOM_DRAFT0 = { imapHost: '', imapPort: '993', imapSecure: true, smtpHost: '', smtpPort: '465', smtpSecure: true }
// 切换加密方式时给出该方式的常用默认端口（用户仍可再改）：SSL 993/465，STARTTLS 143/587
const applyEnc = (c0, which, enc) => ({ ...c0, [which + 'Secure']: enc === 'ssl',
  [which + 'Port']: enc === 'ssl' ? (which === 'smtp' ? '465' : '993') : (which === 'smtp' ? '587' : '143') })
export function BindLive() {
  const [providers, setProviders] = useState(LIVE_PROVIDERS)
  // 表单草稿只在内存暂存：跳到「获取授权码」指引页再返回时，已填内容不丢
  const draft0 = S.ui.bindDraft || {}
  const [provider, setProvider] = useState(draft0.provider || 'qq')
  const [kind, setKind] = useState(draft0.kind || 'authcode')
  const [email, setEmail] = useState(draft0.email || '')
  const [secret, setSecret] = useState(draft0.secret || '')
  const [clientId, setClientId] = useState(draft0.clientId || '')
  // custom（其他邮箱）的草稿：服务器参数 + 备注名
  const [custom, setCustom] = useState(draft0.custom || CUSTOM_DRAFT0)
  const [label, setLabel] = useState(draft0.label || '')
  // patch 用于覆盖本次 setState 尚未生效的新值，避免草稿滞后一拍
  const saveDraft = patch => { S.ui.bindDraft = { ...(S.ui.bindDraft || {}), provider, kind, email, secret, clientId, custom, label, ...patch } }
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => {
    req('/health').then(h => {
      if (h.mock) setProviders([...LIVE_PROVIDERS, { key: 'mock', name: 'Mock（测试）', kinds: [{ key: 'authcode', name: '授权码' }] }])
    }).catch(() => { /* 服务未启动：提交时再报 NETWORK */ })
  }, [])
  const preset = providers.find(p => p.key === provider) || providers[0]
  const pickProvider = k => {
    setProvider(k)
    setKind((providers.find(p => p.key === k) || preset).kinds[0].key)
    setErr(null)
  }
  const validEmail = S.isEmail(email.trim())
  const submit = async () => {
    setErr(null)
    if (!validEmail) { setErr({ message: '请输入有效的邮箱地址' }); return }
    if (!secret.trim()) { setErr({ message: '请填写凭据（授权码 / 应用专用密码）' }); return }
    if (provider === 'custom' && (!custom.imapHost.trim() || !custom.smtpHost.trim())) { setErr({ message: '请填写 IMAP / SMTP 服务器地址' }); return }
    setBusy(true)
    try {
      const body = { provider, email: email.trim(), kind, secret }
      if (provider === 'custom') {
        body.imap = { host: custom.imapHost.trim(), port: Number(custom.imapPort), secure: custom.imapSecure }
        body.smtp = { host: custom.smtpHost.trim(), port: Number(custom.smtpPort), secure: custom.smtpSecure }
        if (label.trim()) body.label = label.trim()
      }
      await req('/accounts', { method: 'POST', body })
      await S.liveRefresh()
      S.ui.bindDraft = null
      S.pop(); S.toast(`已绑定 ${provider === 'custom' ? (label.trim() || email.trim()) : preset.name}：${email.trim()}`)
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  const oauth = async () => {
    setErr(null)
    if (!validEmail) { setErr({ message: '请先填写邮箱地址' }); return }
    if (!clientId.trim()) { setErr({ message: '请填写 OAuth 应用的 Client ID' }); return }
    setBusy(true)
    try {
      const r = await req('/oauth/start', { method: 'POST', body: { provider, clientId: clientId.trim(), email: email.trim() } })
      location.assign(r.url) // 跳转服务商授权页，回调后回到应用
    } catch (e) { setErr(e); setBusy(false) }
  }
  return (
    <>
      <PageNav title="绑定真实邮箱" />
      <div className="scroll">
        <div className="sec-label">服务商</div>
        <div className="form-block">
          <div style={{ padding: '10px 0' }}>
            <Selector value={[provider]} onChange={v => { if (!v[0]) return; const p2 = providers.find(p => p.key === v[0]) || preset; pickProvider(v[0]); saveDraft({ provider: v[0], kind: p2.kinds[0].key }) }}
              options={providers.map(p => ({ label: p.name, value: p.key }))} />
          </div>
        </div>
        <div className="sec-label">凭据类型</div>
        <div className="form-block">
          <div style={{ padding: '10px 0' }}>
            <Selector value={[kind]} onChange={v => { if (v[0]) { setKind(v[0]); setErr(null); saveDraft({ kind: v[0] }) } }}
              options={preset.kinds.map(k => ({ label: k.name, value: k.key }))} />
          </div>
        </div>
        {provider === 'custom' && (
          <>
            <div className="sec-label">IMAP 接收服务器</div>
            <div className="form-block">
              <div className="form-row"><label>主机</label><Input className="field" value={custom.imapHost} onChange={v => { const c = { ...custom, imapHost: v }; setCustom(c); setErr(null); saveDraft({ custom: c }) }} placeholder="imap.example.com" /></div>
              <div className="form-row"><label>端口</label><Input className="field" value={custom.imapPort} onChange={v => { const c = { ...custom, imapPort: v }; setCustom(c); setErr(null); saveDraft({ custom: c }) }} placeholder="993" inputMode="numeric" /></div>
              <div className="form-row"><label>加密</label><div className="field"><Selector value={[custom.imapSecure ? 'ssl' : 'starttls']} onChange={v => { if (!v[0]) return; const c = applyEnc(custom, 'imap', v[0]); setCustom(c); setErr(null); saveDraft({ custom: c }) }} options={[{ label: 'SSL/TLS', value: 'ssl' }, { label: 'STARTTLS', value: 'starttls' }]} /></div></div>
            </div>
            <div className="sec-label">SMTP 发送服务器</div>
            <div className="form-block">
              <div className="form-row"><label>主机</label><Input className="field" value={custom.smtpHost} onChange={v => { const c = { ...custom, smtpHost: v }; setCustom(c); setErr(null); saveDraft({ custom: c }) }} placeholder="smtp.example.com" /></div>
              <div className="form-row"><label>端口</label><Input className="field" value={custom.smtpPort} onChange={v => { const c = { ...custom, smtpPort: v }; setCustom(c); setErr(null); saveDraft({ custom: c }) }} placeholder="465" inputMode="numeric" /></div>
              <div className="form-row"><label>加密</label><div className="field"><Selector value={[custom.smtpSecure ? 'ssl' : 'starttls']} onChange={v => { if (!v[0]) return; const c = applyEnc(custom, 'smtp', v[0]); setCustom(c); setErr(null); saveDraft({ custom: c }) }} options={[{ label: 'SSL/TLS', value: 'ssl' }, { label: 'STARTTLS', value: 'starttls' }]} /></div></div>
            </div>
            <div className="form-block">
              <div className="form-row"><label>备注名（可选）</label><Input className="field" value={label} onChange={v => { setLabel(v); setErr(null); saveDraft({ label: v }) }} placeholder="例如：公司邮箱" /></div>
            </div>
          </>
        )}
        <div className="form-block">
          <div className="form-row"><label>邮箱地址</label><Input className="field" value={email} onChange={v => { setEmail(v); setErr(null); saveDraft({ email: v }) }} placeholder="name@example.com" type="email" /></div>
          {kind === 'oauth2'
            ? <div className="form-row"><label>Client ID</label><Input className="field" value={clientId} onChange={v => { setClientId(v); setErr(null); saveDraft({ clientId: v }) }} placeholder="OAuth 应用的客户端 ID" /></div>
            : <div className="form-row"><label>{kind === 'app-password' ? '专用密码' : '授权码'}</label><Input className="field" value={secret} onChange={v => { setSecret(v); setErr(null); saveDraft({ secret: v }) }} placeholder="仅发送到本机服务加密保存" type="password" /></div>}
        </div>
        <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>
          {provider === 'custom'
            ? '向邮箱服务商或管理员获取 IMAP/SMTP 主机、端口与加密方式；凭据填该邮箱的登录密码或专用授权码。自定义主机仅限公网地址。'
            : kind === 'oauth2' ? <>{KIND_HINTS[kind]}{' '}
              <button className="textlink" onClick={() => S.push('helpAuthCode', { provider, kind })}>如何创建应用？查看步骤 ›</button></> : <>
              {KIND_HINTS[kind]}{' '}
              <button className="textlink" onClick={() => S.push('helpAuthCode', { provider, kind })}>如何获取{kind === 'app-password' ? '应用专用密码' : '授权码'}？查看步骤 ›</button>
            </>}
        </div>
        {err && <div className="bind-err" role="alert">{err.message}{err.hint && err.hint !== err.message && <span className="hint">{err.hint}</span>}</div>}
        {kind === 'oauth2'
          ? <button className="mm-btn primary block" disabled={busy} onClick={oauth}>{busy && <span className="mm-spinner" />}去授权</button>
          : <button className="mm-btn primary block" disabled={busy} onClick={submit}>{busy && <span className="mm-spinner" />}{busy ? '验证并绑定…' : '绑定'}</button>}
        <div className="list-foot" style={{ textAlign: 'left' }}>凭据只经本页提交到运行本服务的电脑（http://127.0.0.1:{'' + (location.port || 8787)}）加密保管；页面与接口永不回显凭据。绑定前会先试连 IMAP 验证。</div>
      </div>
    </>
  )
}

/* ---------- 获取授权码 / 专用密码指引（绑定页点「授权码」时进入） ---------- */
const AUTH_HELP = {
  qq: {
    name: 'QQ 邮箱',
    // entry：直达入口（PC 端由 Electron shell.openExternal 走系统浏览器；移动端 WebView 待 Browser 插件补齐）
    entry: [['打开 mail.qq.com', 'https://mail.qq.com']],
    steps: [
      '登录 mail.qq.com，进入「设置 → 账号」',
      '找到「POP3/IMAP/SMTP/CardDAV/CalDAV/Exchange 服务」并展开',
      '开启「IMAP/SMTP 服务」，按提示用手机发短信验证',
      '点击「生成授权码」，得到一串 16 位字母（复制后粘贴回本页）',
    ],
    servers: [['IMAP 接收', 'imap.qq.com · 993 · SSL'], ['SMTP 发送', 'smtp.qq.com · 465 · SSL']],
  },
  '163': {
    name: '网易 163 邮箱',
    entry: [['打开 mail.163.com', 'https://mail.163.com']],
    steps: [
      '登录 mail.163.com，进入「设置 → POP3/SMTP/IMAP」',
      '开启「IMAP/SMTP 服务」',
      '按提示用手机短信验证，并设置「客户端授权密码」',
      '该授权密码就是本页要填的凭据（不是网页登录密码）',
    ],
    servers: [['IMAP 接收', 'imap.163.com · 993 · SSL'], ['SMTP 发送', 'smtp.163.com · 465 · SSL']],
  },
  gmail: {
    name: 'Gmail',
    entry: [['账号安全性', 'https://myaccount.google.com/security'], ['应用专用密码', 'https://myaccount.google.com/apppasswords']],
    steps: [
      '到 myaccount.google.com →「安全性」，先开启「两步验证」',
      '同一页搜索「应用专用密码」，选择「邮件 / 其他（自定义名称）」生成 16 位密码',
      '国内网络访问 Google 可能需要代理；获取失败请先解决网络再重试',
      '若无法创建：账号多半未开两步验证，或受单位/学校策略限制',
    ],
    servers: [['IMAP 接收', 'imap.gmail.com · 993 · SSL'], ['SMTP 发送', 'smtp.gmail.com · 465 · SSL']],
  },
  outlook: {
    name: 'Outlook',
    // OAuth 只能从浏览器发起；到 outlook.live.com 登录你的账号
    entry: [['登录 Outlook', 'https://outlook.live.com/mail/'], ['应用注册 · Azure 门户', 'https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps/ApplicationsListBlade']],
    steps: [
      '在 Azure 门户「应用注册」→「新注册」：名称随意（如 MailMessage）；支持的账户类型选「任何组织目录中的账户 + 个人 Microsoft 账户」；重定向 URI 选 Web，填 http://127.0.0.1:8787/api/oauth/callback',
      '注册完成后，在「概述」页复制「应用程序(客户端) ID」',
      '左侧「API 权限」→「添加权限」→「Office 365 Exchange Online」→「委托的权限」，勾选 IMAP.AccessAsUser.All 与 SMTP.Send，然后「代表你的组织授予管理员许可」（仅工作/学校账号需要；个人账号无需）',
      '回到绑定页粘贴 Client ID，点「去授权」，用该 Outlook 账号登录即完成',
    ],
    servers: [['IMAP 接收', 'outlook.office365.com · 993 · SSL'], ['SMTP 发送', 'smtp.office365.com · 587 · STARTTLS']],
  },
  sina: {
    name: '新浪邮箱',
    entry: [['打开 mail.sina.com', 'https://mail.sina.com']],
    steps: [
      '登录 mail.sina.com，进入「设置 → 客户端设置」（或 POP3/SMTP 设置）',
      '开启「IMAP/SMTP 服务」并保存',
      '本页凭据填账号登录密码；若服务商要求，改用对应生成的授权码',
    ],
    servers: [['IMAP 接收', 'imap.sina.com · 993 · SSL'], ['SMTP 发送', 'smtp.sina.com · 465 · SSL']],
  },
  sohu: {
    name: '搜狐邮箱',
    entry: [['打开 mail.sohu.com', 'https://mail.sohu.com']],
    steps: [
      '登录 mail.sohu.com，进入「设置 → POP3/SMTP 设置」',
      '开启「POP3/SMTP 功能」并保存',
      '本页凭据填账号登录密码（部分账号需先在设置中生成客户端授权码）',
    ],
    servers: [['IMAP 接收', 'imap.sohu.com · 993 · SSL'], ['SMTP 发送', 'smtp.sohu.com · 465 · SSL']],
  },
  aliyun: {
    name: '阿里云邮箱',
    entry: [['打开 mail.aliyun.com', 'https://mail.aliyun.com']],
    steps: [
      '登录 mail.aliyun.com，进入「设置 → POP3/SMTP/IMAP」',
      '开启「IMAP/SMTP 服务」',
      '本页凭据一般填账号登录密码；单位/企业管理员策略更严时按其要求填写',
    ],
    servers: [['IMAP 接收', 'imap.aliyun.com · 993 · SSL'], ['SMTP 发送', 'smtp.aliyun.com · 465 · SSL']],
  },
  exmail: {
    name: '腾讯企业邮',
    entry: [['打开 exmail.qq.com', 'https://exmail.qq.com']],
    steps: [
      '登录 exmail.qq.com，进入「设置 → 客户端设置」',
      '开启「IMAP/SMTP 服务」（按提示微信验证）',
      '本页凭据填企业邮箱账号的登录密码；域名企业邮箱同样适用，服务器地址可保持一致',
    ],
    servers: [['IMAP 接收', 'imap.exmail.qq.com · 993 · SSL'], ['SMTP 发送', 'smtp.exmail.qq.com · 465 · SSL']],
  },
  custom: {
    name: '其他邮箱',
    entry: [],
    steps: [
      '向邮箱服务商或管理员确认：IMAP/SMTP 主机名、端口与加密方式（SSL 或 STARTTLS）',
      '在服务商后台开启 IMAP/SMTP 访问（多数需在「设置/客户端设置」中手动开启）',
      '凭据通常为该邮箱的登录密码或专用授权码；自定义主机仅限公网地址',
    ],
    servers: [],
  },
}
export function HelpAuthCode({ params }) {
  const p = AUTH_HELP[params.provider] || AUTH_HELP.qq
  const title = params.provider === 'outlook' ? 'Outlook · 应用注册指引' : params.provider === 'gmail' ? '获取应用专用密码' : '获取授权码'
  return (
    <>
      <PageNav title={title} />
      <div className="scroll">
        <div className="sec-label">{params.provider === 'outlook' ? 'Outlook · 四步建好应用再授权' : `${p.name} · 四步拿到凭据`}</div>
        {p.entry && (
          <div className="help-entries">
            {p.entry.map(([label, url]) => <a key={url} className="help-entry" href={url} target="_blank" rel="noopener noreferrer">↗ {label}</a>)}
          </div>
        )}
        <div className="form-block">
          <ol className="help-steps">
            {p.steps.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </div>
        <div className="sec-label">服务器信息（自动配置，供核对）</div>
        <div className="form-block">
          {p.servers.map(([k, v]) => <div className="form-row" key={k}><label>{k}</label><span className="val">{v}</span></div>)}
        </div>
        <button className="mm-btn primary block" onClick={() => S.pop()}>{params.provider === 'outlook' ? '我已建好应用，回去授权' : '我已拿到凭据，回去绑定'}</button>
        <div className="list-foot" style={{ textAlign: 'left' }}>拿到后回到绑定页粘贴即可；凭据只提交到本机服务加密保存。</div>
      </div>
    </>
  )
}

/* ---------- 设置 ---------- */
const FONT_LABELS = ['小', '标准', '大', '特大', '超大']
const NOTIF_NOTE = {
  [PERM.UNSUPPORTED]: '当前浏览器不支持系统通知，邮件仍会以横幅与提示音提醒',
  [PERM.DENIED]: '浏览器已拒绝通知授权，需在地址栏站点设置中恢复',
  [PERM.PROMPT]: '开启后浏览器会弹出系统授权请求',
  [PERM.GRANTED]: '已授权：来信在应用内横幅之外另发系统通知',
}
const THEME_SWATCH = {
  paper: 'linear-gradient(135deg,#F3F1EA 40%,#07824F 40%,#07824F 70%,#FFB020 70%)',
  night: 'linear-gradient(135deg,#0A100D 40%,#2BD98A 40%,#2BD98A 70%,#FFC24D 70%)',
  candy: 'linear-gradient(135deg,#FBF3EE 40%,#D6336C 40%,#D6336C 70%,#FFB020 70%)',
}
export function Settings() {
  S.useStore()
  const state = S.getState()
  const s = state.settings
  const [lan, setLan] = useState(null)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.mailmsg) return
    window.mailmsg.lanInfo().then(setLan).catch(() => { /* 拿不到就按未开启展示 */ })
  }, [])
  const toggleLan = async v => {
    try {
      const r = await window.mailmsg.setLan(v)
      setLan({ enabled: r.enabled, addrs: r.addrs, port: r.port })
    } catch { /* 重启失败保持原状 */ }
  }
  if (!s.ai) s.ai = {}
  const ai = s.ai
  const providerKey = S.aiProviderKey(ai)
  const curProvider = S.AI_PROVIDERS.find(p => p.key === providerKey)
  const themeName = S.THEMES.find(t => t.key === s.theme)?.name || s.theme
  return (
    <>
      <PageNav title="设置" />
      <div className="scroll settings-scroll">
        <div className="sec-label">新邮件</div>
        <div className="form-block">
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.toggleSetting('notify') }}><label>接收通知</label><span style={{ flex: 1 }} /><Switch checked={s.notify} onChange={() => S.toggleSetting('notify')} /></div>
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.toggleSetting('sound') }}><label>提示音</label><span style={{ flex: 1 }} /><Switch checked={s.sound} onChange={() => S.toggleSetting('sound')} /></div>
          {S.mode() === 'live' && (
            <>
              <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.setDesktopNotif(!s.desktopNotif) }}>
                <label>系统通知</label><span style={{ flex: 1 }} /><Switch checked={!!s.desktopNotif} onChange={v => S.setDesktopNotif(v)} />
              </div>
              <div className="gate-desc pad">{NOTIF_NOTE[S.notifPermState()] || NOTIF_NOTE.prompt}</div>
            </>
          )}
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.setWeeklyReport(!(s.weeklyReport !== false)) }}>
            <label>每周邮件周报</label><span style={{ flex: 1 }} /><Switch checked={s.weeklyReport !== false} onChange={v => S.setWeeklyReport(v)} />
          </div>
        </div>
        <div className="sec-label">AI · 默认关闭</div>
        <div className="form-block">
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.setAi({ enabled: !ai.enabled }) }}>
            <label>启用 AI</label><span style={{ flex: 1 }} /><Switch checked={!!ai.enabled} onChange={v => S.setAi({ enabled: v })} />
          </div>
          {ai.enabled && (
            <>
              <div className="form-row"><label>模型</label>
                <div className="field">
                  <Selector value={[providerKey]} onChange={v => { if (v[0]) S.pickAiProvider(v[0]) }}
                    options={[...S.AI_PROVIDERS.map(p => ({ label: p.label, value: p.key })), { label: '自定义', value: 'custom' }]} />
                </div>
              </div>
              {curProvider && <div className="gate-desc pad">{curProvider.note} · 密钥在对应平台注册创建，无需付费即可获取</div>}
              <div className="form-row"><label>接口</label><Input className="field" value={ai.endpoint || ''} onChange={v => S.setAi({ endpoint: v })} placeholder="https://api.deepseek.com/chat/completions" /></div>
              <div className="form-row"><label>模型 ID</label><Input className="field" value={ai.model || ''} onChange={v => S.setAi({ model: v })} placeholder={curProvider?.model || 'deepseek-chat'} /></div>
              <div className="form-row"><label>密钥</label><Input className="field" type="password" value={ai.apiKey || ''} onChange={v => S.setAi({ apiKey: v })} placeholder="sk-..." clearable /></div>
              <div className="gate-desc pad">内置 Agnes / DeepSeek 两个模型，选中即自动填好接口与模型 ID，仍可手动改（改完按「自定义」处理）。AI 速览与写信助手共用这套配置；生成时邮件正文会外发到你填写的接口，接口与密钥只保存在本机，需兼容 OpenAI Chat Completions 格式。</div>
            </>
          )}
        </div>
        <div className="sec-label">外观风格 · 当前：{themeName}</div>
        <div className="form-block">
          <div className="theme-cards">
            {S.THEMES.map(t => (
              <button key={t.key} className={'theme-card' + (s.theme === t.key ? ' sel' : '')} onClick={() => S.setTheme(t.key)}>
                <span className="tswatch" style={{ background: THEME_SWATCH[t.key] }} />
                <span>
                  <span className="tname">{t.name}{s.theme === t.key && <span className="inuse">使用中</span>}</span>
                  <span className="tdesc" style={{ display: 'block' }}>{t.desc}</span>
                </span>
                {s.theme === t.key && <Icon name="check" size={17} className="tcheck" strokeWidth={2.6} />}
              </button>
            ))}
          </div>
        </div>
        <div className="sec-label">聊天字号</div>
        <div className="form-block">
          <div style={{ padding: '10px 0' }}>
            <SelectorLike value={s.font} />
          </div>
          <div className="font-preview">
            <div className="mbubble"><div className="msubject">字号预览</div><div className="mbody">每一封邮件，都是一条消息。</div></div>
          </div>
        </div>
        <div className="sec-label">邮件</div>
        <Card style={{ marginTop: 0 }}>
          <Cell icon={<Icon name="chart" size={20} />} iconBg="linear-gradient(135deg,#0E7C66,#3FB89A)" title="每周邮件周报"
            sub={S.ui.weekly ? `最近一期 ${S.fmtList(S.ui.weekly.end)} · 收到 ${S.ui.weekly.received} / 发出 ${S.ui.weekly.sent}` : '每周五 18:00 汇总近 7 天'} onClick={() => S.push('weekly')} />
          <Cell title="邮件签名" sub={state.me.signature} onClick={() => S.push('signature')} />
        </Card>
        {S.mode() === 'live' && (
          <>
            <div className="sec-label">远程访问</div>
            <Card style={{ marginTop: 0 }}>
              <Cell title="访问口令与已登录设备" sub="手机等设备读取本机邮箱前先验口令 · 仅本机可改" onClick={() => S.push('remoteAccess')} />
            </Card>
          </>
        )}
        {typeof window !== 'undefined' && window.mailmsg ? (
          <>
            <div className="sec-label">手机连接</div>
            <Card style={{ marginTop: 0 }}>
              <Cell title="允许手机连接"
                sub={lan && lan.enabled ? `已开放 · 手机上填 http://${(lan.addrs && lan.addrs[0]) || '192.168.x.x'}:${lan.port || 8787}（多网卡时选与手机同网段地址）` : '开启后同一局域网的手机可连本机服务收发邮件'}
                extra={<Switch checked={!!(lan && lan.enabled)} aria-label="允许手机连接" onChange={toggleLan} />} />
            </Card>
          </>
        ) : null}
        <div className="sec-label">数据</div>
        <Card style={{ marginTop: 0 }}>
          {typeof window !== 'undefined' && isCap() ? (
            <Cell title="连接电脑" sub={getSvc() ? `已连接 ${getSvc()}` : '连电脑上运行的邮信，同步真实邮件'} onClick={() => S.push('connectPc')} />
          ) : null}
          {typeof window === 'undefined' || !window.mailmsg ? (
            <Cell title="数据模式" sub={S.mode() === 'live' ? '真实邮箱 · 经本地服务收发' : '离线数据 · 本地模拟，不联网'}
              extra={<Switch checked={S.mode() === 'live'} aria-label="数据模式" onChange={v => {
                if (v && !getSvc()) { S.push('connectPc'); return } // 手机壳没有配置过服务地址时先引导去连接页
                setMode(v ? 'live' : 'demo'); location.hash = '/?entered=1&tab=chats'; location.reload()
              }} />} />
          ) : null}
        </Card>
        <div className="form-block">
          <div className="form-row"><label>本地占用</label><span className="val">{(JSON.stringify(state).length / 1024).toFixed(1)} KB</span></div>
        </div>
        <Card style={{ marginTop: 0 }}>
          <Cell title="导出数据" sub="下载当前状态的 JSON 快照" onClick={S.exportData} />
        </Card>
        {/* 三方接入是给内容源提供方用的（自填外部接口），普通用户默认本地数据即可，故远离主路径 */}
        <div className="sec-label">接入方入口</div>
        <Card style={{ marginTop: 0 }}>
          <Cell title="三方接入" sub="广告 / 游戏 / 小程序数据源 · 面向内容源提供方" onClick={() => S.push('adapters')} />
        </Card>
        <button className="mm-btn danger block" onClick={async () => {
          if (await confirmDialog({ title: '退出登录？', content: '将清空本机数据并回到欢迎页。', okText: '退出', danger: true })) S.logout()
        }}>退出登录</button>
        <div style={{ height: 20 }} />
      </div>
    </>
  )
}
function SelectorLike({ value }) {
  return <Selector value={[String(value)]} onChange={v => { if (v[0] != null) S.setFont(+v[0]) }}
    options={FONT_LABELS.map((l, i) => ({ label: l, value: String(i) }))} />
}

/* ---------- 签名 ---------- */
export function Signature() {
  S.useStore()
  const [sig, setSig] = useState(S.getState().me.signature)
  const saveSig = () => { S.getState().me.signature = sig.trim(); S.save(); S.pop(); S.toast('签名已保存') }
  return (
    <>
      <PageNav title="邮件签名" right={<NavTextBtn onClick={saveSig}>保存</NavTextBtn>} />
      <div className="scroll">
        <div className="form-block">
          <div className="form-row" style={{ alignItems: 'flex-start' }}>
            <label style={{ paddingTop: 6 }}>签名内容</label>
            <TextArea className="field" value={sig} onChange={setSig} rows={4} maxLength={80} />
          </div>
        </div>
        <div className="list-foot" style={{ textAlign: 'left' }}>签名会展示在个人资料页，并发件时附在正文末尾。</div>
      </div>
    </>
  )
}

/* ---------- 回收站（仅 live）：删除落在邮箱服务商那边，本机记不记得都不算数 ---------- */
function TrashRow({ it }) {
  const d = S.ui.trashDetail[it.messageId]
  const busy = S.ui.trashBusy === it.messageId
  return (
    <div className="acct-item" key={it.folder + ':' + it.uid}>
      <div className="abody" style={{ flexBasis: '100%' }}>
        <div className="aemail" role="button" style={{ cursor: 'pointer' }} onClick={() => S.openTrashHit(it)}>
          {it.subject || '(无主题)'}
        </div>
        <div className="aprov">
          {it.fromName || it.from} · {it.ts ? S.fmtList(it.ts) : ''} · {folderLabel(it.folder)}
          {busy ? ' · 正在取全文…' : ''}
        </div>
      </div>
      <div className="aacts">
        <button onClick={() => S.restoreTrash(it)}>恢复</button>
        <button className="del" onClick={async () => {
          if (await confirmDialog({ title: '彻底删除这封邮件？', content: '会从邮箱服务商侧清除，无法再恢复', okText: '彻底删除', danger: true })) S.purgeTrash(it)
        }}>彻底删除</button>
      </div>
      {d && (d.error
        ? <div className="hit-note err" style={{ flexBasis: '100%', padding: 0 }}>{d.error}</div>
        : (d.messages || []).slice().reverse().map(x => (
          <div className="trash-mail" key={x.id}>{x.body || '(无正文)'}</div>
        )))}
    </div>
  )
}
export function Trash() {
  S.useStore()
  useEffect(() => { S.loadTrash() }, [])
  const tr = S.ui.trash
  return (
    <>
      <PageNav title="回收站" />
      <div className="scroll">
        {!tr || tr.loading ? <>
          <Card style={{ marginTop: 10 }}><Skeleton rows={4} /></Card>
        </> : tr.error ? <>
          <Card style={{ marginTop: 10 }}><Banner tone="err" text={tr.error} action="重试" onAction={() => S.loadTrash()} /></Card>
        </> : <>
          <Hint
            line={tr.folder ? `删除的邮件在邮箱的「${tr.folder}」文件夹里` : '这个邮箱没有独立回收站：删除只给它打了标记'}
            full={tr.folder
              ? '这里列出的是邮箱服务商那边的回收站，换设备、在网页端删除的信同样会出现。恢复会把信搬回它原来的文件夹。'
              : '标记删除的信仍留在原文件夹里，不会出现在会话列表，但也不会真的消失——恢复即可找回；要彻底清除请到邮箱网页端。'}
          />
          {!tr.items.length
            ? <EmptyBox title="回收站是空的" desc="在会话里删除的邮件会出现在这里，可以恢复，也可以彻底删除" />
            : <Card style={{ marginTop: 10 }}>{tr.items.map(it => <TrashRow key={it.folder + ':' + it.uid} it={it} />)}</Card>}
        </>}
      </div>
    </>
  )
}

/* ---------- 关于 ---------- */
const APP_VERSION = '0.2.5'

// 是否运行在 Capacitor App 壳内（移动端），用于显示移动端「检查更新」入口
function isCap() {
  try {
    const p = window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform()
    return p === 'android' || p === 'ios'
  } catch { return false }
}

function isNewerVer(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x > y
  }
  return false
}

// 移动端检查更新：读取 GitHub Releases 最新版本，有新版则提示前往下载页（APK 侧载）
function CapCheckUpdate() {
  const [checking, setChecking] = useState(false)
  async function check() {
    if (checking) return
    setChecking(true)
    try {
      const res = await fetch('https://api.github.com/repos/sylvanxiao2/MailMessages/releases/latest', { headers: { accept: 'application/vnd.github+json' }, cache: 'no-cache', signal: AbortSignal.timeout(8000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const j = await res.json()
      const latest = String(j.tag_name || '').replace(/^v/, '')
      if (!latest) throw new Error('版本信息缺失')
      if (isNewerVer(latest, APP_VERSION)) {
        Dialog.show({
          title: `发现新版本 v${latest}`,
          content: (
            <div>
              <p style={{ margin: '4px 0 8px' }}>当前版本 v{APP_VERSION}{(j.body || '').slice(0, 240) ? '。更新内容：' : ''}</p>
              {(j.body || '').slice(0, 240) && <p style={{ margin: '0 0 10px', color: 'var(--ink-2)' }}>{(j.body || '').trim().replace(/\r/g, '').slice(0, 240)}</p>}
              <a href={j.html_url} target="_blank" rel="noopener noreferrer">打开下载页，获取新安装包 ›</a>
            </div>
          ),
          confirmText: '知道了',
        })
      } else {
        Toast.show({ content: `已是最新版本 v${APP_VERSION}`, position: 'bottom' })
      }
    } catch (e) {
      const msg = e && e.name === 'TimeoutError' ? '网络较慢，请稍后重试' : ((e && e.message) || '网络异常')
      Toast.show({ content: `检查更新失败：${msg}`, position: 'bottom' })
    } finally {
      setChecking(false)
    }
  }
  return (
    <div className="form-block" style={{ marginTop: 10 }}>
      <Cell icon={<Icon name="download" size={20} />} iconBg="var(--grad-about)" iconColor="#4A2E00" title="检查更新" sub={`当前版本 v${APP_VERSION}${checking ? ' · 检查中…' : ''}`} onClick={check} />
    </div>
  )
}

function updateText(info) {
  if (!info) return ''
  if (info.error) return '检查失败，稍后重试'
  if (info.updateAvailable) return `发现新版本 ${info.latestVersion}`
  return '已是最新版本'
}
export function About() {
  const [checking, setChecking] = useState(false)
  const [updateInfo, setUpdateInfo] = useState(null)
  const pc = typeof window !== 'undefined' ? window.mailmsg : undefined
  async function checkUpdates() {
    if (!pc || !pc.checkUpdates || checking) return
    setChecking(true)
    try {
      setUpdateInfo(await pc.checkUpdates())
    } catch (e) {
      setUpdateInfo({ error: String((e && e.message) || e) })
    } finally {
      setChecking(false)
    }
  }
  return (
    <>
<PageNav title="关于邮信" />
<div className="scroll">
<div className="about-hero">
<BrandLogo size={76} />
<div className="aname">邮信 MailMessage</div>
<div className="aver">版本 {APP_VERSION} · React + Ant Design Mobile H5</div>
</div>
{pc && (
<div className="form-block" style={{ marginTop: 10 }}>
<div className="form-row"><label>客户端版本</label><span className="val">{pc.version || '—'}</span></div>
<div className="form-row" onClick={checkUpdates} style={{ cursor: 'pointer' }}>
<label>检查更新</label>
<span className="val">{checking ? '检查中…' : updateText(updateInfo) || '点击检查'}</span>
</div>
</div>
)}
{isCap() && <CapCheckUpdate />}
<div className="form-block" style={{ marginTop: 10 }}>
<Cell icon={<Icon name="info" size={20} />} iconBg="var(--grad-about)" iconColor="#4A2E00" title="开源许可与致谢" sub="本产品基于的开源软件、许可证与出处" onClick={() => S.push('openSource')} />
</div>
<div className="article" style={{ paddingTop: 0 }}>
<p>邮信是一个「以邮件为消息」的微信：每封邮件是一条聊天气泡，群发邮件自动成为群聊；发现页收纳 RSS 订阅、广告、游戏与小程序；「我」管理个人资料、绑定邮箱与设置。</p>
<p>绑定邮箱后的收发经由本机服务完成，邮件与凭据只留在本机；未绑定时可先进入体验完整功能。提供纸感浅色、深色玻璃、清新渐变三种外观风格。</p>
</div>
</div>
</>
)
}

/* ---------- 稍后处理 ---------- */
export function Snoozed() {
S.useStore()
const state = S.getState()
const items = (state.snoozed || []).filter(s => s.until > Date.now()).sort((a, b) => a.until - b.until)
return (
<>
<PageNav title="稍后处理" />
<div className="scroll">
<Hint
line="延后的会话暂时从邮件列表消失"
full="到点自动回来；延后期间来了新邮件会提前恢复并提示。邮箱里的邮件本身不受影响。"
/>
{!items.length
? <EmptyBox title="没有延后的会话" desc="长按邮件列表里的会话，选「稍后处理」即可把它留到指定时间再回来" />
: <Card style={{ marginTop: 10 }}>{items.map(s => {
const t = S.thread(s.tid)
return (
<div className="acct-item" key={s.tid}>
<div className="abody" style={{ flexBasis: 'auto', flex: 1 }}>
<div className="aemail">{t ? S.threadName(t) : '（会话已删除）'}</div>
<div className="aprov">{s.label} · {S.fmtFull(s.until)} 回来</div>
</div>
<div className="aacts"><button onClick={() => S.restoreSnoozed(s.tid)}>现在恢复</button></div>
</div>
)
})}</Card>}
</div>
</>
)
}

/* ---------- 每周邮件周报 ---------- */
export function Weekly() {
S.useStore()
const w = S.ui.weekly
return (
<>
<PageNav title="每周邮件周报" right={w ? <NavTextBtn onClick={() => S.runWeeklyReport(true)}>重新生成</NavTextBtn> : undefined} />
<div className="scroll">
<Hint
line="每周五 18:00 自动汇总近 7 天"
full="只统计本机已同步的邮件；应用需在本机运行，错过时间会在下次打开时补上。在「设置 · 新邮件」里可关闭提醒。"
/>
{!w ? (
<EmptyBox title="还没有周报" desc="每周五 18:00 自动生成；也可以先确认「设置 · 每周邮件周报」已打开" />
) : (
<>
<Card style={{ marginTop: 10 }}>
<div className="form-row"><label>统计区间</label><span className="val">{S.fmtList(w.start)} ~ {S.fmtList(w.end)}</span></div>
<div className="form-row"><label>收到邮件</label><span className="val">{w.received} 封</span></div>
<div className="form-row"><label>发出邮件</label><span className="val">{w.sent} 封</span></div>
<div className="form-row"><label>待回复</label><span className="val">{w.pendingReply} 个会话</span></div>
<div className="form-row"><label>收到附件</label><span className="val">{w.attachments} 个</span></div>
<div className="form-row"><label>生成时间</label><span className="val">{S.fmtFull(w.sentAt)}</span></div>
</Card>
<Card style={{ marginTop: 10 }}><Cell icon={<Icon name="chart" size={20} />} iconBg="linear-gradient(135deg,#0E7C66,#3FB89A)" title="按周回顾" sub="待回复数偏高说明有邮件还没处理，点开会话处理吧" onClick={() => S.push('main', { tab: 'chats' })} /></Card>
</>
)}
</div>
</>
)
}

/* ---------- AI 一屏速览 ---------- */
export function AiDigest() {
S.useStore()
const ai = S.getState().settings.ai || {}
const d = S.ui.aiDigest
useEffect(() => {
if (ai.enabled && !d) S.runAiDigest()
}, [])
return (
<>
<PageNav title="AI 一屏速览" right={<NavTextBtn onClick={() => S.push('settings')}>设置</NavTextBtn>} />
<div className="scroll">
{!ai.enabled ? (
<EmptyBox title="AI 速览未开启" desc="在「设置 · AI」打开并选择 Agnes / DeepSeek、填好密钥，这里会生成近 24 小时来信的摘要"
action={{ label: '去设置', onClick: () => S.push('settings') }} />
) : d?.error ? (
<Card style={{ marginTop: 10 }}><Banner tone="err" text={d.error} action="重试" onAction={() => S.runAiDigest()} /></Card>
) : d?.pending ? (
<Card style={{ marginTop: 10 }}><Skeleton rows={5} /></Card>
) : d ? (
<Card style={{ marginTop: 10 }}>
<div className="file-src" style={{ padding: '0 2px 10px' }}>{d.title} · {S.fmtFull(d.ts)}</div>
<div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.75, color: 'var(--ink)' }}>{d.body}</div>
<button className="mm-btn primary block" style={{ marginTop: 14 }} onClick={() => S.runAiDigest()}>重新生成</button>
</Card>
) : null}
<Hint
line="正文仅在你点击生成时外发"
full="近 24 小时来信最多取 10 封、每封截断 240 字发给接口；接口地址与密钥只存在本机。模型返回可能不准确，重要事项请回到原邮件确认。"
/>
</div>
</>
)
}

/* ---------- 开源许可与致谢 ---------- */
const OSS = [
  { name: 'React', desc: '用户界面库', license: 'MIT', url: 'https://react.dev' },
  { name: 'React DOM', desc: 'React 的 Web 渲染器', license: 'MIT', url: 'https://react.dev' },
  { name: 'Ant Design Mobile', desc: '移动端 UI 组件库', license: 'MIT', url: 'https://mobile.ant.design' },
  { name: 'Express', desc: '本机邮件服务 Web 框架', license: 'MIT', url: 'https://expressjs.com' },
  { name: 'Nodemailer', desc: 'SMTP 发信', license: 'MIT-0', url: 'https://nodemailer.com' },
  { name: 'ImapFlow', desc: 'IMAP 收信与同步', license: 'MIT', url: 'https://imapflow.com' },
  { name: 'html-to-text', desc: 'HTML 邮件转纯文本', license: 'MIT', url: 'https://github.com/html-to-text/html-to-text' },
  { name: 'Electron', desc: 'PC 客户端外壳（内含 Chromium）', license: 'MIT', url: 'https://www.electronjs.org' },
  { name: 'Node.js', desc: '本机服务运行环境', license: 'ISC', url: 'https://nodejs.org' },
  { name: 'Vite', desc: '构建工具（仅开发构建期使用）', license: 'MIT', url: 'https://vite.dev' },
  { name: 'electron-builder', desc: '安装包构建工具（仅开发构建期使用）', license: 'Apache-2.0', url: 'https://www.electron.build' },
]
export function OpenSource() {
  return (
    <>
<PageNav title="开源许可与致谢" />
<div className="scroll">
<Hint
line="本产品基于以下开源软件构建，在此致谢并注明出处"
full="各组件版权归其原作者所有，按各自许可证授权使用。列表中的链接为各项目官方主页或代码仓库。若认为出处标注不充分，欢迎通过官网联系渠道告知补充。"
/>
<Card style={{ marginTop: 10 }}>
{OSS.map(o => (
<div className="oss-row" key={o.name}>
<div className="oss-main">
<div className="oss-name">{o.name}<span className="oss-license">{o.license}</span></div>
<div className="oss-desc">{o.desc}</div>
</div>
<a className="oss-link" href={o.url} target="_blank" rel="noopener noreferrer">项目主页 ›</a>
</div>
))}
</Card>
<div className="article" style={{ paddingTop: 16 }}>
<p>以上为本产品使用的主要开源组件与许可证。文中链接指向各项目的官方出处；各组件的许可证全文由其项目仓库分发。</p>
</div>
</div>
</>
)
}
/* ---------- 连接电脑（手机壳专用：连电脑上运行的邮信本机服务） ---------- */
export function ConnectPC() {
  S.useStore()
  const cur = getSvc()
  const [addr, setAddr] = useState(cur || '')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const connect = async () => {
    const a = addr.trim()
    if (!/^https?:\/\/.+/i.test(a)) { setErr({ message: '请填写完整地址', hint: '形如 http://192.168.1.100:8787' }); return }
    setBusy(true); setErr(null)
    try {
      // 先存地址：登录请求要走新地址；失败回滚，避免半成品状态把后续请求带向错误服务
      setSvc(a)
      const e = await S.gateUnlock(pw)
      if (e) { setSvc(cur); setErr(e); return }
      // 光有 svc/token 不够：模式标记不落，重载后会按 demo 渲染（演示数据冒充真实邮件）
      setMode('live')
      S.toast('已连接电脑')
      // 重载让启动流程按 localStorage 里的 svc/token/mode 恢复 live 主界面（hash 变化本身不会触发视图切换）
      location.hash = '/?entered=1&tab=chats'
      location.reload()
    } finally { setBusy(false) }
  }
  const disconnect = async () => {
    if (!(await confirmDialog({ title: '断开连接？', content: `将停止同步并回到离线模式。`, okText: '断开', danger: true }))) return
    setSvc(''); setToken(''); setMode('demo')
    location.reload()
  }
  return (
    <>
      <PageNav title="连接电脑" />
      <div className="scroll">
        <Hint>在电脑上打开「邮信 MailMessage」→「我 → 设置 → 允许手机连接」，把页面显示的地址与远程访问口令填到下面；手机需与电脑在同一局域网。</Hint>
        <div className="form-block">
          <div className="form-row" style={{ alignItems: 'flex-start' }}>
            <label style={{ paddingTop: 8 }}>服务地址</label>
            <Input value={addr} onChange={setAddr} placeholder="http://192.168.1.100:8787" style={{ flex: 1 }} />
          </div>
          <div className="form-row" style={{ alignItems: 'flex-start' }}>
            <label style={{ paddingTop: 8 }}>访问口令</label>
            <Input type="password" value={pw} onChange={setPw} placeholder="电脑上设置的远程访问口令" style={{ flex: 1 }} />
          </div>
        </div>
        {err ? (
          <div className="mm-banner err">
            <div className="b-text">
              <div style={{ fontWeight: 600 }}>{err.message || '连接失败'}</div>
              {err.hint ? <div style={{ fontSize: 12, opacity: .8, marginTop: 2 }}>{err.hint}</div> : null}
            </div>
          </div>
        ) : null}
        <button className="mm-btn block" disabled={busy} onClick={connect}>{busy ? '连接中…' : (cur ? '重新连接' : '连接')}</button>
        {cur ? (
          <>
            <div className="sec-label">当前连接</div>
            <Card style={{ marginTop: 0 }}>
              <Cell title="已连接电脑" sub={cur} />
            </Card>
            <button className="mm-btn danger block" onClick={disconnect}>断开连接</button>
          </>
        ) : null}
      </div>
    </>
  )
}
