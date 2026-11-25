import React, { useEffect, useState } from 'react'
import { Input, Selector, Switch, TextArea } from 'antd-mobile'
import * as S from '../store.js'
import { req, setMode } from '../api.js'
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
                    if (await confirmDialog({ title: '解绑邮箱？', content: `${a.email} 将不再接收新邮件（演示），其会话与内容归入主账号。`, okText: '解绑', danger: true })) S.delAccount(a.id)
                  }}>解绑</button>
                </div>
              </div>
            )
          })}
        </Card>
        <button className="mm-btn primary block" onClick={() => S.push('addAccount')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="plus" size={15} /> 绑定新邮箱</span>
        </button>
        <div className="list-foot" style={{ textAlign: 'left' }}>绑定的邮箱都会汇入同一个「邮件」列表；点顶部标题下拉切换邮箱后，邮件 / 通讯录 / 发现同步过滤；写信发件人跟随当前邮箱范围，全部邮箱范围时默认用主账号。演示不连接真实邮箱。</div>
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
          <div className="form-row"><label>授权码</label><Input className="field" value={code} onChange={setCode} placeholder="演示：任意 4 位以上字符" type="password" /></div>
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
                  <div className="aicon" style={{ background: `color-mix(in srgb, ${a.color} 75%, #000)` }}>{a.provider[0]}</div>
                  <div className="abody">
                    <div className="aemail">{a.email}</div>
                    <div className="aprov">{a.provider} · {LIVE_STATUS[st] || '未知'} · {ts.length} 个会话{un ? <span style={{ color: 'var(--red)', fontWeight: 700 }}> · {un} 未读</span> : null}</div>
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
]
const KIND_HINTS = {
  authcode: '先在邮箱设置中开通 IMAP/SMTP 服务，再获取授权码（不是登录密码）',
  'app-password': 'Google 账号 → 安全性 → 两步验证 → 应用专用密码；国内网络可能需代理',
  oauth2: '需先在服务商控制台创建 OAuth 应用，回调地址登记为 http://127.0.0.1:8787/api/oauth/callback',
}
export function BindLive() {
  const [providers, setProviders] = useState(LIVE_PROVIDERS)
  const [provider, setProvider] = useState('qq')
  const [kind, setKind] = useState('authcode')
  const [email, setEmail] = useState('')
  const [secret, setSecret] = useState('')
  const [clientId, setClientId] = useState('')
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
    setBusy(true)
    try {
      await req('/accounts', { method: 'POST', body: { provider, email: email.trim(), kind, secret } })
      await S.liveRefresh()
      S.pop(); S.toast(`已绑定 ${preset.name}：${email.trim()}`)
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
            <Selector value={[provider]} onChange={v => { if (v[0]) pickProvider(v[0]) }}
              options={providers.map(p => ({ label: p.name, value: p.key }))} />
          </div>
        </div>
        <div className="sec-label">凭据类型</div>
        <div className="form-block">
          <div style={{ padding: '10px 0' }}>
            <Selector value={[kind]} onChange={v => { if (v[0]) { setKind(v[0]); setErr(null) } }}
              options={preset.kinds.map(k => ({ label: k.name, value: k.key }))} />
          </div>
        </div>
        <div className="form-block">
          <div className="form-row"><label>邮箱地址</label><Input className="field" value={email} onChange={v => { setEmail(v); setErr(null) }} placeholder="name@example.com" type="email" /></div>
          {kind === 'oauth2'
            ? <div className="form-row"><label>Client ID</label><Input className="field" value={clientId} onChange={v => { setClientId(v); setErr(null) }} placeholder="OAuth 应用的客户端 ID" /></div>
            : <div className="form-row"><label>{kind === 'app-password' ? '专用密码' : '授权码'}</label><Input className="field" value={secret} onChange={v => { setSecret(v); setErr(null) }} placeholder="仅发送到本机服务加密保存" type="password" /></div>}
        </div>
        <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>{KIND_HINTS[kind]}</div>
        {err && <div className="bind-err" role="alert">{err.message}{err.hint && err.hint !== err.message && <span className="hint">{err.hint}</span>}</div>}
        {kind === 'oauth2'
          ? <button className="mm-btn primary block" disabled={busy} onClick={oauth}>{busy && <span className="mm-spinner" />}去授权</button>
          : <button className="mm-btn primary block" disabled={busy} onClick={submit}>{busy && <span className="mm-spinner" />}{busy ? '验证并绑定…' : '绑定'}</button>}
        <div className="list-foot" style={{ textAlign: 'left' }}>凭据只经本页提交到运行本服务的电脑（http://127.0.0.1:{'' + (location.port || 8787)}）加密保管；页面与接口永不回显凭据。绑定前会先试连 IMAP 验证。</div>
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
  const themeName = S.THEMES.find(t => t.key === s.theme)?.name || s.theme
  return (
    <>
      <PageNav title="设置" />
      <div className="scroll">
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
        <div className="sec-label">数据</div>
        <Card style={{ marginTop: 0 }}>
          <Cell title="三方接入" sub="广告 / 游戏 / 小程序数据源" onClick={() => S.push('adapters')} />
          <Cell title="数据模式" sub={S.mode() === 'live' ? '真实邮箱 · 经本地服务收发' : '演示数据 · 本地模拟，不联网'}
            extra={<Switch checked={S.mode() === 'live'} aria-label="数据模式" onChange={v => { setMode(v ? 'live' : 'demo'); location.hash = '/?entered=1&tab=chats'; location.reload() }} />} />
        </Card>
        <div className="form-block">
          <div className="form-row"><label>本地占用</label><span className="val">{(JSON.stringify(state).length / 1024).toFixed(1)} KB</span></div>
        </div>
        <Card style={{ marginTop: 0 }}>
          <Cell title="导出演示数据" sub="下载当前状态的 JSON 快照" onClick={S.exportData} />
        </Card>
        <button className="mm-btn danger block" onClick={async () => {
          if (await confirmDialog({ title: '退出登录？', content: '将清空本机演示数据并回到欢迎页。', okText: '退出', danger: true })) S.logout()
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
        <div className="list-foot" style={{ textAlign: 'left' }}>签名会展示在个人资料页，并发件时附在正文末尾（演示）。</div>
      </div>
    </>
  )
}

/* ---------- 回收站（仅 live）：删除落在邮箱服务商那边，本机记不记得都不算数 ---------- */
function TrashRow({ it }) {
  const d = S.ui.trashDetail[it.messageId]
  const busy = S.ui.trashBusy === it.messageId
  const ref = { account: it.account, folder: it.folder, uid: it.uid }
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
        <button onClick={() => S.restoreTrash(ref)}>恢复</button>
        <button className="del" onClick={async () => {
          if (await confirmDialog({ title: '彻底删除这封邮件？', content: '会从邮箱服务商侧清除，无法再恢复', okText: '彻底删除', danger: true })) S.purgeTrash(ref)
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
export function About() {
  return (
    <>
      <PageNav title="关于邮信" />
      <div className="scroll">
        <div className="about-hero">
          <BrandLogo size={76} />
          <div className="aname">邮信 MailMessage</div>
          <div className="aver">版本 1.0.0 · React + Ant Design Mobile H5</div>
        </div>
        <div className="article" style={{ paddingTop: 0 }}>
          <p>邮信是一个「以邮件为消息」的微信：每封邮件是一条聊天气泡，群发邮件自动成为群聊；发现页收纳 RSS 订阅、广告、游戏与小程序；「我」管理个人资料、绑定邮箱与设置。</p>
          <p>本应用使用本地模拟数据，不连接真实邮件服务。所有操作即时生效并保存在浏览器本地（localStorage），可在设置中导出或退出重置。提供纸感浅色、深色玻璃、清新渐变三种外观风格。</p>
        </div>
      </div>
    </>
  )
}