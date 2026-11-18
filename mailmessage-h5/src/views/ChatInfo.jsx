import React, { useState } from 'react'
import { Input, Switch } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { Avatar, NotFound, PageNav, SrcTags, confirmDialog } from '../ui.jsx'

export default function ChatInfo({ params }) {
  S.useStore()
  const t = S.thread(params.id)
  const [gname, setGname] = useState(t?.name || '')
  if (!t) return <NotFound what="会话" />
  const members = S.threadMembers(t)
  const ac = S.acctOf(t)
  return (
    <>
      <PageNav title="会话信息" />
      <div className="scroll">
        <div className="mm-card" style={{ marginTop: 10 }}>
          <div className="member-grid">
            {members.map(mid => {
              const c = S.contact(mid)
              return (
                <button className="member-cell" key={mid} onClick={() => S.push('contactDetail', { id: mid })}>
                  <Avatar c={c} size={46} />
                  <span className="mname">{c?.name || '?'}{c && !c.saved && <span style={{ color: 'var(--amber-deep)', fontSize: 10 }}>·未存</span>}</span>
                </button>
              )
            })}
            {t.type === 'group' && (
              <button className="member-cell add" onClick={() => S.openPicker('addMember', t.id)}>
                <span className="addbox"><Icon name="plus" size={20} /></span>
                <span className="mname">添加</span>
              </button>
            )}
          </div>
        </div>
        {t.type === 'group' && (
          <div className="form-block">
            <div className="form-row">
              <label>群聊名称</label>
              <Input className="field" value={gname} onChange={setGname} maxLength={20} placeholder="给群发会话起个名字" />
              <button className="mm-btn ghost small" onClick={() => S.saveGroupName(t.id, gname)}>保存</button>
            </div>
          </div>
        )}
        <div className="form-block">
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.toggleThread(t.id, 'pinned') }}><label>置顶会话</label><span style={{ flex: 1 }} /><Switch checked={t.pinned} onChange={() => S.toggleThread(t.id, 'pinned')} /></div>
          <div className="form-row" onClick={e => { if (!e.target.closest('.adm-switch')) S.toggleThread(t.id, 'muted') }}><label>消息免打扰</label><span style={{ flex: 1 }} /><Switch checked={t.muted} onChange={() => S.toggleThread(t.id, 'muted')} /></div>
        </div>
        <div className="sec-label">邮件统计</div>
        <div className="form-block">
          <div className="form-row"><label>来源邮箱</label><span className="val"><SrcTags ids={[t.account]} /> {ac.email}</span></div>
          <div className="form-row"><label>往来邮件</label><span className="val">{t.messages.length} 封</span></div>
          <div className="form-row"><label>附件</label><span className="val">{t.messages.reduce((s, m) => s + m.attachments.length, 0)} 个</span></div>
        </div>
        <button className="mm-btn ghost block" onClick={async () => {
          if (await confirmDialog({ title: '清空聊天记录？', content: `将删除该会话的 ${t.messages.length} 封邮件，可在提示中撤销。`, okText: '清空', danger: true })) S.clearChat(t.id)
        }}>清空聊天记录</button>
        <button className="mm-btn danger block" onClick={async () => {
          if (await confirmDialog({ title: '删除该会话？', content: `「${S.threadName(t)}」将从列表移除，可撤销。`, okText: '删除', danger: true })) S.delThread(t.id)
        }}>删除该会话</button>
        <div style={{ height: 20 }} />
      </div>
    </>
  )
}