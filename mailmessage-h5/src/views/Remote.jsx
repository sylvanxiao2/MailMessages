import React, { useEffect, useState } from 'react'
import { Input } from 'antd-mobile'
import * as S from '../store.js'
import { req } from '../api.js'
import { BrandLogo } from '../icons.jsx'
import { Cell, Card, NavTextBtn, PageNav, confirmDialog } from '../ui.jsx'

/* ================= 远程访问：登录屏（live 专属） =================
   服务端把非本机来源挡在门禁之外（api.mjs 的 requireLoopback 只管绑邮箱，这里管读信发信）。
   本屏只在 ui.gate 为 locked/unconfigured 时由 App.jsx 整屏接管：demo 永不出现，本机（127.0.0.1）也不出现。 */
export function GateLogin() {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const unlock = async () => {
    if (!pw) { setErr({ message: '请输入访问口令' }); return }
    setBusy(true); setErr(null)
    const e = await S.gateUnlock(pw)
    setBusy(false)
    setPw('') // 口令不留内存副本，成功失败都一样
    if (e) setErr(e)
  }
  return (
    <div className="view login" style={{ position: 'absolute', inset: 0 }}>
      <div className="gate">
        <BrandLogo size={62} />
        <h1 className="gate-title">远程访问</h1>
        {S.ui.gate === 'unconfigured' ? (
          <>
            <p className="gate-desc">这台设备不是运行邮件服务的电脑，而服务上还没有设置访问口令。<br />请在电脑上打开 <b>127.0.0.1:8787</b> → 我 → 设置 → 远程访问，设好口令后再回来。</p>
            <button className="lbtn primary" onClick={() => S.gateProbe()}>重新检查</button>
          </>
        ) : (
          <>
            <p className="gate-desc">输入在电脑上设置的远程访问口令，验证通过后才能读写这台机器上的邮箱。</p>
            <div className="gate-field">
              <Input type="password" value={pw} onChange={setPw} onEnterPress={unlock} placeholder="访问口令" />
            </div>
            {err && <div className="gate-err" role="alert">{err.message}{err.hint && err.hint !== err.message && <span className="hint">{err.hint}</span>}</div>}
            <button className="lbtn primary" disabled={busy || !pw} onClick={unlock}>{busy && <span className="mm-spinner" />}{busy ? '验证中…' : '解锁'}</button>
            <button className="lbtn ghost" onClick={() => S.gateProbe()}>重新检查</button>
          </>
        )}
        <div className="gate-foot">口令只发给这个地址上的邮件服务，浏览器不保存；服务端只存散列，验证通过后签发 30 天会话，可在设置里随时吊销。</div>
      </div>
    </div>
  )
}

/* ================= 远程访问：口令与会话管理（仅本机可写） ================= */
const stamp = ts => new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
export function RemoteAccess() {
  S.useStore()
  const [st, setSt] = useState(null)
  const [sessions, setSessions] = useState([])
  const [pw1, setPw1] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setErr(null)
    try {
      const s = await req('/auth/status')
      setSt(s)
      // 会话表只认本机：远程设备上这一栏没有意义（服务端也会回 403），干脆不去问
      setSessions(s.local ? await req('/auth/sessions') : [])
    } catch (e) { setErr(e) }
  }
  useEffect(() => { load() }, [])
  const save = async () => {
    setErr(null)
    if (pw1.length < 8) { setErr({ message: '口令至少 8 位' }); return }
    if (pw1 !== pw2) { setErr({ message: '两次输入的口令不一致' }); return }
    setBusy(true)
    try {
      await req('/auth/password', { method: 'POST', body: { password: pw1 } })
      setPw1(''); setPw2(''); S.toast(st.configured ? '口令已更新，旧会话已全部退出' : '口令已设置，远程设备可以登录了')
      await load()
    } catch (e) { setErr(e) } finally { setBusy(false) }
  }
  const clear = async () => {
    if (!await confirmDialog({ title: '关闭远程访问？', content: '清除口令会立即吊销全部已登录会话，手机等设备将读不到邮件，直到重新设置口令。', okText: '清除口令', danger: true })) return
    setErr(null)
    try { await req('/auth/password', { method: 'DELETE' }); S.toast('远程访问已关闭'); await load() } catch (e) { setErr(e) }
  }
  const revoke = async id => {
    setErr(null)
    try { await req('/auth/sessions/' + encodeURIComponent(id), { method: 'DELETE' }); S.toast('已退出该会话'); await load() } catch (e) { setErr(e) }
  }
  const signOut = async () => {
    setErr(null)
    if (!await confirmDialog({ title: '退出本机登录？', content: '这台设备将回到口令验证页，需重新输入访问口令。', okText: '退出' })) return
    await S.gateSignOut()
    location.reload()
  }
  const local = Boolean(st && st.local)
  return (
    <>
      <PageNav title="远程访问" right={st && !local && <NavTextBtn onClick={signOut}>退出登录</NavTextBtn>} />
      <div className="scroll">
        {!st && !err && <div className="gate-desc pad">正在询问本机邮件服务…</div>}
        {err && err.code === 'NETWORK' && <div className="bind-err" role="alert">无法连接本地邮件服务<span className="hint">{err.hint}</span></div>}
        {st && (
          <>
            <div className="sec-label">当前状态</div>
            <div className="form-block">
              <div className="form-row"><label>访问来源</label><span className="val">{local ? '本机（127.0.0.1，免口令）' : '远程设备'}</span></div>
              <div className="form-row"><label>访问口令</label><span className="val">{st.configured ? '已设置' : '未设置 · 远程通道关闭'}</span></div>
              <div className="form-row"><label>本机会话</label><span className="val">{st.signedIn ? '已登录' : local ? '免登录' : '未登录'}</span></div>
              {local && <div className="form-row"><label>活动会话</label><span className="val">{st.sessions} 台</span></div>}
            </div>
            {local ? (
              <>
                <div className="sec-label">{st.configured ? '修改口令' : '设置口令'}</div>
                <div className="form-block">
                  <div className="form-row"><label>新口令</label><Input className="field" type="password" value={pw1} onChange={v => { setPw1(v); setErr(null) }} placeholder="至少 8 位" /></div>
                  <div className="form-row"><label>确认口令</label><Input className="field" type="password" value={pw2} onChange={v => { setPw2(v); setErr(null) }} placeholder="再输入一次" /></div>
                </div>
                {err && <div className="bind-err" role="alert">{err.message}{err.hint && err.hint !== err.message && <span className="hint">{err.hint}</span>}</div>}
                <button className="mm-btn primary block" disabled={busy || !pw1} onClick={save}>{busy && <span className="mm-spinner" />}{busy ? '保存中…' : st.configured ? '更新口令' : '设置口令'}</button>
                <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>口令只以 scrypt 散列存在服务的数据目录（auth.json）里，服务与页面都无法还原明文；更新口令会吊销全部已登录会话。</div>
                {st.configured && <button className="mm-btn danger block" onClick={clear}>清除口令并关闭远程访问</button>}
                <div className="sec-label">已登录设备 · {sessions.length} 台</div>
                {sessions.length ? (
                  <Card style={{ marginTop: 0 }}>
                    {sessions.map(s => (
                      <Cell key={s.id} title={`会话 ${s.id}`} sub={`登录于 ${stamp(s.createdAt)} · 到期 ${stamp(s.expiresAt)}`}
                        extra={<NavTextBtn danger onClick={() => revoke(s.id)}>退出</NavTextBtn>} />
                    ))}
                  </Card>
                ) : <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>还没有远程设备登录。手机用同一局域网地址打开本页，输入这里的口令后会出现在列表中。</div>}
              </>
            ) : (
              <>
                <div className="list-foot" style={{ textAlign: 'left', paddingTop: 4 }}>这台设备已用访问口令登录，可以正常读写邮箱；但口令与会话只能在运行邮件服务的电脑上打开 http://127.0.0.1:{location.port || '8787'} 修改或吊销。</div>
                {err && <div className="bind-err" role="alert">{err.message}<span className="hint">{err.hint}</span></div>}
              </>
            )}
          </>
        )}
        <div style={{ height: 20 }} />
      </div>
    </>
  )
}
