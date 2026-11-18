import React, { useState } from 'react'
import { Input, Switch } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { Avatar, Cell, Card, EmptyBox, Hint, NotFound, PageNav, SrcTags, ThreadAvatar, promptDialog, showSheet } from '../ui.jsx'

/* ---------- 联系人详情 ---------- */
export function ContactDetail({ params }) {
  S.useStore()
  const c = S.contact(params.id)
  if (!c) return <NotFound what="联系人" />
  const editTag = async () => {
    const v = await promptDialog({ title: '设置标签', defaultValue: c.tag || '', placeholder: '如：同事 / 朋友 / 徒步', okText: '保存', maxLength: 12 })
    if (v != null) S.setContactTag(c.id, v)
  }
  const menu = async () => {
    const items = [
      ...(c.saved ? [] : [{ key: 'save', text: '存入通讯录' }]),
      { key: 'tag', text: '设置标签' },
      { key: 'note', text: '设置备注' },
      { key: 'star', text: c.star ? '取消星标' : '设为星标朋友' },
    ]
    const key = await showSheet(c.name, items)
    if (key === 'save') {
      const v = await promptDialog({ title: '存入通讯录', defaultValue: c.name, okText: '存入' })
      if (v != null) S.saveSender(c.id, v)
    } else if (key === 'tag') {
      await editTag()
    } else if (key === 'note') {
      const v = await promptDialog({ title: '设置备注', defaultValue: c.note || '', placeholder: '写点备注…', okText: '保存', maxLength: 40 })
      if (v != null) { c.note = v.trim(); S.save(); S.toast('备注已保存') }
    } else if (key === 'star') { c.star = !c.star; S.save() }
  }
  const mailTo = () => { S.ui.draft = { to: [c.id], cc: [], subject: '', body: '', attachments: [] }; S.push('compose') }
  return (
    <>
      <PageNav title="联系人" right={<button className="navbtn" aria-label="更多" onClick={menu}><Icon name="dots" size={20} /></button>} />
      <div className="scroll">
        <Card style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 15, alignItems: 'center', padding: '20px 18px' }}>
            <Avatar c={c} size={60} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 20, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>{c.name}{c.star && <Icon name="star" size={15} style={{ color: 'var(--amber)' }} />}</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 5, wordBreak: 'break-all' }}>邮箱：{c.email}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 5, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>来源邮箱：<SrcTags ids={S.accountsOf(c)} /></div>
              {c.note && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 3, wordBreak: 'break-all' }}>备注：{c.note}</div>}
            </div>
          </div>
        </Card>
        <div className="form-block">
          <div className="form-row" style={{ cursor: 'pointer' }} onClick={editTag}><label>标签</label><span className="val" style={{ justifyContent: 'flex-start', textAlign: 'left' }}>{c.tag || '未分组'}</span><Icon name="right" size={14} style={{ color: 'var(--ink-3)' }} /></div>
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) { c.star = !c.star; S.save() } }}><label>星标朋友</label><span style={{ flex: 1 }} /><Switch checked={c.star} onChange={() => { c.star = !c.star; S.save() }} /></div>
        </div>
        {!c.saved && (
          <>
            <Hint line="该地址尚未存入通讯录 · 存入后便于查找与分组" title="陌生发件人"
              full="该地址尚未存入通讯录。邮箱无需加好友即可通信，存入后便于在通讯录中查找。" />
            <button className="mm-btn primary block" onClick={async () => {
              const v = await promptDialog({ title: '存入通讯录', defaultValue: c.name, okText: '存入' })
              if (v != null) S.saveSender(c.id, v)
            }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="inbox" size={16} /> 存入通讯录</span></button>
          </>
        )}
        <button className={'mm-btn block ' + (c.saved ? 'primary' : 'ghost')} onClick={mailTo}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="mail" size={16} /> 发邮件</span>
        </button>
        <button className="mm-btn ghost block" onClick={() => { S.openPicker('newGroup'); S.ui.picker.sel = [c.id]; S.emit() }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="group" size={16} /> 和 TA 一起群发</span>
        </button>
      </div>
    </>
  )
}

/* ---------- 陌生发件人 ---------- */
export function Strangers() {
  S.useStore()
  const [email, setEmail] = useState('')
  const st = S.scopedStrangers()
  const add = () => { if (S.addByEmail(email)) setEmail('') }
  return (
    <>
      <PageNav title="陌生发件人" sub={'邮箱无需加好友 · ' + S.scopeLabel()} />
      <div className="scroll">
        <div className="form-block">
          <div className="form-row">
            <label>邮箱地址</label>
            <Input className="field" value={email} onChange={setEmail} placeholder="输入邮箱地址，存入通讯录" onEnterPress={add} />
            <button className="mm-btn primary small" onClick={add}>存入</button>
          </div>
        </div>
        <div className="sec-label">未存入通讯录的发件人 ({st.length})</div>
        {st.length ? (
          <Card style={{ marginTop: 0 }}>
            {st.map(c => {
              const t = S.getState().threads.find(x => x.type === 'single' && x.peer === c.id)
              const last = t ? S.lastMsg(t) : null
              return (
                <div className="mm-cell" key={c.id} style={{ cursor: 'default' }}>
                  <Avatar c={c} size={44} />
                  <div className="cbody">
                    <div className="ctitle">{c.name} <SrcTags ids={S.accountsOf(c)} /></div>
                    <div className="csub">{c.email}</div>
                    {last && <div className="csub" style={{ color: 'var(--ink-3)' }}>{last.subject}</div>}
                  </div>
                  <button className="mm-btn primary small" onClick={async () => {
                    const v = await promptDialog({ title: '存入通讯录', defaultValue: c.name, okText: '存入' })
                    if (v != null) S.saveSender(c.id, v)
                  }}>存入</button>
                  <button className="mm-btn ghost small" onClick={() => S.ignoreSender(c.id)}>忽略</button>
                </div>
              )
            })}
          </Card>
        ) : <EmptyBox title="没有陌生发件人" desc="给任意邮箱地址发信后，对方会出现在这里" />}
        <Hint line="邮件世界没有「好友申请」：知道地址就能写信" title="陌生发件人说明"
          full="邮件世界没有「好友申请」：知道地址就能写信。这里只是帮你把常联系的人收进通讯录，「忽略」仅隐藏提醒，邮件仍保留在列表。" />
      </div>
    </>
  )
}

/* ---------- 群聊列表 ---------- */
export function Groups() {
  S.useStore()
  const gs = S.scopedThreads().filter(t => t.type === 'group')
  return (
    <>
      <PageNav title="群聊" sub={S.scopeLabel()} />
      <div className="scroll">
        {gs.length ? (
          <Card style={{ marginTop: 10 }}>
            {gs.map(t => (
              <Cell key={t.id} onClick={() => S.openChat(t.id)}>
                <ThreadAvatar t={t} size={42} />
                <div className="cbody">
                  <div className="ctitle">{S.threadName(t)} <SrcTags ids={[t.account]} /></div>
                  <div className="csub">{t.members.length} 位成员 · {t.messages.length} 封邮件</div>
                </div>
              </Cell>
            ))}
          </Card>
        ) : <EmptyBox title={S.scopeLabel() + '还没有群聊'} desc="给多位收件人群发邮件即可自动创建" />}
        <button className="mm-btn primary block" onClick={() => S.openPicker('newGroup')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Icon name="plus" size={15} /> 发起群发</span>
        </button>
      </div>
    </>
  )
}

/* ---------- 标签 ---------- */
export function Tags() {
  S.useStore()
  const tags = {}
  S.scopedContacts().forEach(c => { (tags[c.tag || '未分组'] = tags[c.tag || '未分组'] || []).push(c) })
  const starred = S.scopedContacts().filter(c => c.star)
  const row = c => (
    <Cell key={c.id} onClick={() => S.push('contactDetail', { id: c.id })}>
      <Avatar c={c} size={38} />
      <div className="cbody">
        <div className="ctitle">{c.name} <SrcTags ids={S.accountsOf(c)} /></div>
        <div className="csub">{c.email}</div>
      </div>
    </Cell>
  )
  return (
    <>
      <PageNav title="标签" sub={S.scopeLabel()} />
      <div className="scroll">
        {starred.length > 0 && (
          <>
            <div className="sec-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <Icon name="star" size={13} style={{ color: 'var(--amber)' }} /> 星标朋友 ({starred.length})
            </div>
            <Card style={{ marginTop: 0 }}>{starred.map(row)}</Card>
          </>
        )}
        {Object.entries(tags).map(([tag, cs]) => (
          <React.Fragment key={tag}>
            <div className="sec-label">{tag} ({cs.length})</div>
            <Card style={{ marginTop: 0 }}>{cs.map(row)}</Card>
          </React.Fragment>
        ))}
        {!starred.length && !Object.keys(tags).length && <EmptyBox title="暂无标签分组" desc="存入联系人并设置标签后会出现在这里" />}
      </div>
    </>
  )
}