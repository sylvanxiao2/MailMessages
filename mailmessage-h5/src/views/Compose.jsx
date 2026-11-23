import React, { useRef } from 'react'
import { Input, TextArea } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { EmptyBox, NavTextBtn, PageNav, rgba } from '../ui.jsx'

export default function Compose() {
  S.useStore()
  const state = S.getState()
  const draft = S.ui.draft
  const sendAcct = S.composeAcct()
  const raw = S.ui.rawTo
  const live = S.mode() === 'live'
  const fileRef = useRef(null)
  const setRaw = v => { S.ui.rawTo = v; S.emit() }
  const bodyRef = useRef(null)
  const commitRaw = () => {
    if (!raw.trim()) return true
    const id = S.commitRcpt(raw, sendAcct.id)
    if (!id) return false
    if (!draft.to.includes(id)) draft.to.push(id)
    setRaw(''); S.emit()
    return true
  }
  const onRawKey = e => {
    if (['Enter', ',', '，', ';', '；'].includes(e.key)) { e.preventDefault(); commitRaw() }
  }
  const handleSend = () => { if (S.ui.sending || !commitRaw()) return; S.sendMail() }
  const chip = (id, field) => {
    const c = S.contact(id)
    return (
      <span className="chip" key={id} title={c?.email || id}>
        {c?.name || id}{c && !c.saved && <span style={{ fontSize: 10, color: 'var(--ink-2)' }}>·未存</span>}
        <button className="rm" aria-label="移除" onClick={() => { S.ui.draft[field] = draft[field].filter(x => x !== id); S.emit() }}><Icon name="close" size={11} strokeWidth={2.4} /></button>
      </span>
    )
  }
  if (!sendAcct) return (
    <>
      <PageNav title="写邮件" />
      <div className="scroll">
        <EmptyBox title="尚未绑定邮箱" desc="先绑定一个邮箱，才能选择发件人" action={{ label: '去绑定', onClick: () => S.push('bindLive') }} />
      </div>
    </>
  )
  const sending = S.ui.sending
  const offline = S.mode() === 'live' && S.ui.sync === 'offline'
  return (
    <>
      <PageNav title="写邮件" right={<NavTextBtn onClick={handleSend} disabled={sending || offline || (!draft.to.length && !raw.trim())}>{sending && <span className="mm-spinner" />}{sending ? '发送中' : '发送'}</NavTextBtn>} />
      <div className="scroll">
        <div className="mm-card" style={{ marginTop: 10 }}>
          <div className="compose-row">
            <span className="clabel">发件</span>
            <div className="cval">
              <div className="chips">
                <span className="sender-chip on" title={sendAcct.email}
                  style={{ background: rgba(sendAcct.color, .13), color: `color-mix(in srgb, ${sendAcct.color} 60%, var(--ink))`, borderColor: sendAcct.color }}>
                  <span className="dot" style={{ background: sendAcct.color }} />{S.acctLabel(sendAcct)}
                </span>
              </div>
              <div className="compose-note">{state.filter === 'all'
                ? `全部邮箱范围 · 默认以主账号 ${sendAcct.email} 发送`
                : `以当前范围 ${sendAcct.email} 发送 · 切换邮箱范围即更换发件人`}</div>
            </div>
          </div>
          <div className="compose-row">
            <span className="clabel">收件人</span>
            <div className="cval">
              <div className="chips">
                {draft.to.map(id => chip(id, 'to'))}
                <input className="rcpt-input" value={raw} onChange={e => setRaw(e.target.value)} onKeyDown={onRawKey}
                  placeholder="输入邮箱地址，回车添加" aria-label="收件人地址" />
                <button className="chip add" onClick={() => S.openPicker('to')}><Icon name="plus" size={13} /> 通讯录</button>
              </div>
              <div className="compose-note">{draft.to.length > 1 ? `已选 ${draft.to.length} 个地址 · 发送后将自动创建群发会话（群聊）` : '有地址就能发，无需先加好友；多个地址即自动群聊'}</div>
            </div>
          </div>
          <div className="compose-row">
            <span className="clabel">抄送</span>
            <div className="cval">
              <div className="chips">
                {draft.cc.map(id => chip(id, 'cc'))}
                <button className="chip add" onClick={() => S.openPicker('cc')}><Icon name="plus" size={13} /></button>
              </div>
              <div className="compose-note">抄送地址将一并加入会话成员</div>
            </div>
          </div>
          <div className="compose-row">
            <span className="clabel">主题</span>
            <div className="cval"><Input defaultValue={draft.subject} onChange={v => draft.subject = v} maxLength={60} placeholder="请输入邮件主题" /></div>
          </div>
          <div className="compose-row" style={{ alignItems: 'center' }}>
            <span className="clabel" style={{ paddingTop: 0 }}>附件</span>
            <div className="cval" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
              {draft.attachments.map((a, i) => (
                <span className="attach-chip" key={i}><Icon name="clip" size={13} /> {a.name} · {a.size}
                  <button className="rm" style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
                    onClick={() => S.dropAttach(i)}><Icon name="close" size={11} strokeWidth={2.4} /></button>
                </span>
              ))}
              {/* live 选真实文件（隐藏 input 触发，demo 保持原假附件）；字节只在内存，刷新即失，故不随草稿保存 */}
              <button className="navbtn" style={{ color: 'var(--ink-2)' }} aria-label="添加附件"
                onClick={() => (live ? fileRef.current?.click() : S.addAttach())}><Icon name="clip" size={18} /></button>
              {live && (
                <input ref={fileRef} type="file" multiple hidden aria-label="选择附件文件"
                  onChange={e => { S.pickFiles(e.target.files); e.target.value = '' }} />
              )}
              {live && draft.attachments.length > 0 && <div className="compose-note" style={{ flexBasis: '100%' }}>附件随本次发送上传，刷新页面后需重新添加</div>}
            </div>
          </div>
        </div>
        <div className="compose-body">
          <TextArea ref={bodyRef} defaultValue={draft.body} onChange={v => draft.body = v} autoSize={{ minRows: 10, maxRows: 20 }}
            placeholder={S.mode() === 'live' ? '写下正文…（签名自动附在末尾，经本地服务真实发送）' : '写下正文…（演示：发送后对方会模拟回信，签名自动附在末尾）'} />
        </div>
      </div>
    </>
  )
}