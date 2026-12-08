import React, { useEffect, useRef, useState } from 'react'
import { Input, Popup, TextArea } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { Avatar, MeAvatar, NotFound, PageNav, SrcTags, promptDialog } from '../ui.jsx'

// 附件条目：live 附件带 part 号（服务端 BODYSTRUCTURE 编号）→ 可点开，图片就地预览、其余存到本机；
// demo 附件与旧解析兜底条目没有 part，保持原样展示（点击无处可取）
function Attachment({ m, a }) {
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const urlRef = useRef('')
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])
  if (!a.part) return <div className="mattach"><Icon name="clip" size={14} /><span className="aname">{a.name}</span><span>{a.size}</span></div>
  const open = async () => {
    if (busy) return
    setBusy(true)
    try {
      const next = URL.createObjectURL(await S.openAttachment(m, a))
      if (/^image\//.test(String(a.type || '').toLowerCase())) {
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = next; setUrl(next)
      } else {
        const link = document.createElement('a')
        link.href = next; link.download = a.name || 'attachment'
        document.body.appendChild(link); link.click(); link.remove()
        setTimeout(() => URL.revokeObjectURL(next), 30000) // 立即释放会掐断尚未落盘的下载
        S.toast('已保存到下载目录：' + a.name)
      }
    } catch (e) { S.toast(e.hint || e.message || '附件下载失败') }
    finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" className="mattach link" disabled={busy} onClick={open} aria-label={`下载附件 ${a.name}`}>
        <Icon name="clip" size={14} /><span className="aname">{a.name}</span><span style={{ flex: 'none' }}>{busy ? '取件中…' : a.size || '下载'}</span>
      </button>
      {url && <img className="att-preview" src={url} alt={a.name} />}
    </>
  )
}

function MailDetail({ t, m, onClose, onReply }) {
  const state = S.getState()
  const macct = state.accounts.find(a => a.id === (m.account || t.account)) || S.primaryAcct()
  const fromName = m.from === 'me' ? state.me.name : (S.contact(m.from)?.name || '?')
  const fromEmail = m.from === 'me' ? macct.email : S.contact(m.from)?.email || ''
  const toList = t.type === 'single'
    ? (m.from === 'me' ? [S.contact(t.peer)] : [{ name: state.me.name, email: macct.email }])
    : t.members.map(id => S.contact(id)).filter(Boolean)
  return (
    <div className="mail-detail">
      <div className="mdhead">
        <div className="mdsubject">{m.subject}</div>
        <div className="mdrow"><span className="k">发件人</span><span className="v">{fromName} &lt;{fromEmail}&gt;</span></div>
        <div className="mdrow"><span className="k">收件人</span><span className="v">{toList.map(c => c?.name).join('、')}{t.type === 'group' ? `（${toList.length} 人群发）` : ''}</span></div>
        {m.cc?.length > 0 && <div className="mdrow"><span className="k">抄送</span><span className="v">{m.cc.map(id => S.contact(id)?.name || id).join('、')}</span></div>}
        <div className="mdrow"><span className="k">{m.from === 'me' ? '发件邮箱' : '收件邮箱'}</span><span className="v"><SrcTags ids={[macct.id]} /> {macct.email}</span></div>
        <div className="mdrow"><span className="k">时间</span><span className="v">{S.fmtFull(m.ts)}</span></div>
      </div>
      <div className="mdbody">{m.body}{m.from === 'me' && !m.body.endsWith(state.me.signature) ? `\n\n——\n${state.me.signature}` : ''}</div>
      {m.attachments.length > 0 && (
        <div className="mdattach">
          {m.attachments.map((a, i) => <Attachment m={m} a={a} key={i} />)}
        </div>
      )}
      <div className="mdfoot">
        <button className="mm-btn ghost" onClick={onClose}>关闭</button>
        <button className="mm-btn primary" onClick={onReply}>回复</button>
      </div>
    </div>
  )
}

// 表情面板：常用四组，点哪个插哪个（不用分类切换，一屏看完）
const EMOJI_GROUPS = [
  { name: '笑脸', items: ['😀', '😄', '😂', '🙂', '😉', '😍', '🤔', '😅', '😭', '😡', '😴', '🤝'] },
  { name: '手势', items: ['👍', '👎', '🙏', '👏', '✌️', '🤞', '💪', '👋', '🫶', '✊', '👌', '🫡'] },
  { name: '心意', items: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💕', '💔', '✨', '🌟'] },
  { name: '事物', items: ['📮', '✉️', '📬', '📦', '🕊️', '📯', '🏤', '🐱', '🐶', '🐼', '🦊', '🎉'] },
]

export default function Chat({ params }) {
  S.useStore()
  const t = S.thread(params.id)
  const scrollRef = useRef(null)
  const replyRef = useRef(null)
  const fileRef = useRef(null)
  const lastSubject = ((t && S.lastMsg(t))?.subject || '').replace(/^(Re:\s*)+/i, '')
  const [subject, setSubject] = useState('Re: ' + lastSubject)
  const [body, setBody] = useState('')
  const [detail, setDetail] = useState(null)
  const [replyAll, setReplyAll] = useState(false)
  // 本次回复要带的附件（live：内存字节；demo：假条目）。发信成功或手动移除即清
  const [atts, setAtts] = useState([])
  const [emojiOpen, setEmojiOpen] = useState(false)
  // 从「文件」页带着 msg id 跳进来：滚动定位 + 短暂高亮
  const [hiMsg, setHiMsg] = useState('')
  useEffect(() => {
    if (!params.msg) return
    setHiMsg(String(params.msg))
    const t = setTimeout(() => setHiMsg(''), 4000)
    return () => clearTimeout(t)
  }, [params.msg])
  const live = S.mode() === 'live'
  const msgCount = t?.messages.length || 0
  const typing = S.ui.typingThread === params.id
  useEffect(() => { const s = scrollRef.current; if (s) s.scrollTop = s.scrollHeight }, [msgCount, typing, params.id])
  useEffect(() => {
    const el = hiMsg && document.getElementById('mm-' + CSS.escape(hiMsg))
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [hiMsg, msgCount])
  useEffect(() => { setSubject('Re: ' + ((S.lastMsg(S.thread(params.id))?.subject || '').replace(/^(Re:\s*)+/i, ''))) }, [params.id])
  if (!t) return <NotFound what="会话" />
  const state = S.getState()
  const name = S.threadName(t)
  const ac = S.acctOf(t)
  const sub = typing ? '正在输入…' : `${t.type === 'group' ? t.members.length + ' 位成员 · ' : ''}${ac ? S.acctLabel(ac) + ' 邮箱 · ' + ac.email : ''}`
  const unsaved = S.threadMembers(t).map(S.contact).filter(c => c && !c.saved)
  // live 才有「回复全部」：demo 的回信是往会话里塞一条，发给谁不影响；真实邮件发错范围就是发错人
  const tg = S.mode() === 'live' ? S.replyTargets(t.id) : null
  const rcpt = tg ? (replyAll ? tg.all : tg.one) : null
  const canAll = !!tg && tg.all.to.length + tg.all.cc.length > tg.one.to.length
  const rcTitle = rcpt ? `收件人：${rcpt.to.join('、') || '（无）'}${rcpt.cc.length ? ` ｜抄送：${rcpt.cc.join('、')}` : ''}` : ''
  const send = async () => {
    if (S.ui.sending) return
    if (await S.sendReply(t.id, subject, body, replyAll, atts)) { setBody(''); setReplyAll(false); setAtts([]) }
  }
  // 选文件：live 读字节进内存（上限 10MB×10，与写信同口径）；demo 直接挂演示条目
  const pickFiles = async files => {
    const list = Array.from(files || []); if (!list.length) return
    let next = [...atts]
    let total = next.reduce((s, a) => s + (a.bytes || 0), 0)
    for (const f of list) {
      if (next.length >= S.ATT_LIMITS.maxCount) { S.toast(`一次最多添加 ${S.ATT_LIMITS.maxCount} 个附件`); break }
      if (total + f.size > S.ATT_LIMITS.maxBytes) { S.toast(`附件总大小超过 ${S.fmtSize(S.ATT_LIMITS.maxBytes)} 上限，后面的附件未添加`); break }
      if (live) {
        const e = await S.fileToEntry(f)
        if (e) { next.push(e); total += e.bytes || 0 }
      } else {
        next.push(S.demoAttach(next.length)); total += 3 * 1024 * 1024
      }
    }
    setAtts(next)
  }
  const dropAtt = i => {
    const next = [...atts]; const [a] = next.splice(i, 1)
    S.dropFileEntry(a); setAtts(next)
  }
  // 在光标处插入 emoji；取不到原生 textarea（极端情况）就追加到末尾
  const insertEmoji = e => {
    const ta = replyRef.current?.nativeElement || replyRef.current
    const pos = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : body.length
    const next = body.slice(0, pos) + e + body.slice(pos)
    setBody(next)
    requestAnimationFrame(() => {
      if (!ta || typeof ta.focus !== 'function') return
      ta.focus()
      try { ta.setSelectionRange(pos + e.length, pos + e.length) } catch { /* 部分内核不支持则忽略 */ }
    })
  }
  let lastTs = 0
  return (
    <>
      <PageNav title={name} sub={sub} right={<button className="navbtn" aria-label="会话信息" onClick={() => S.push('chatInfo', { id: t.id })}><Icon name="dots" size={20} /></button>} />
      {t.draft && t.draftData && (
        <div className="draft-bar">
          <span className="dtxt"><Icon name="edit" size={15} /><span className="dtext">[草稿] {t.draft}</span></span>
          <button className="mm-btn primary small" onClick={() => S.resumeDraft(t.id)}>继续编辑</button>
        </div>
      )}
      <div className="scroll chat-scroll" ref={scrollRef}>
        {unsaved.length > 0 && (
          <div className="stranger-bar">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Icon name="inbox" size={15} />
              {t.type === 'single' ? `发件人 ${unsaved[0].name} 不在通讯录，不影响收发邮件` : `${unsaved.length} 位成员不在通讯录`}
            </span>
            {t.type === 'single'
              ? <button className="mm-btn primary small" onClick={async () => {
                  const v = await promptDialog({ title: '存入通讯录', defaultValue: unsaved[0].name, okText: '存入' })
                  if (v != null) S.saveSender(unsaved[0].id, v)
                }}>存入通讯录</button>
              : <button className="mm-btn primary small" onClick={() => S.push('chatInfo', { id: t.id })}>查看成员</button>}
          </div>
        )}
        {t.messages.map(m => {
          const div = m.ts - lastTs > 20 * S.MIN
          lastTs = m.ts
          const mine = m.from === 'me'
          const c = mine ? null : S.contact(m.from)
          return (
            <React.Fragment key={m.id}>
              {div && <div className="time-div"><span>{S.fmtDiv(m.ts)}</span></div>}
              <div id={'mm-' + m.id} className={'msg' + (mine ? ' me' : '') + (hiMsg === m.id ? ' hl' : '')}>
                {mine
                  ? <MeAvatar size={38} onClick={() => S.push('profile')} />
                  : <Avatar c={c} size={38} onClick={() => S.push('contactDetail', { id: m.from })} />}
                <button className="mbubble" onClick={() => setDetail(m)}>
                  {!mine && t.type === 'group' && <div className="mfrom">{c?.name || '?'} · {c?.email || ''}</div>}
                  <div className="msubject">{m.subject}</div>
                  <div className="mbody">{m.body}</div>
                  {m.attachments.map((a, i) => <div className="mattach" key={i}><Icon name="clip" size={14} /><span className="aname">{a.name}</span><span style={{ flex: 'none' }}>{a.size}</span></div>)}
                </button>
                <span className="mtime">{S.fmtClock(m.ts)}</span>
              </div>
            </React.Fragment>
          )
        })}
        {typing && <div className="typing">对方正在写邮件…</div>}
      </div>
      <div className="inputbar">
        {atts.length > 0 && (
          <div className="attach-row">
            {atts.map((a, i) => (
              <span className="attach-chip" key={i}><Icon name="clip" size={13} /> {a.name} · {a.size}
                <button className="rm" aria-label="移除附件"
                  onClick={() => dropAtt(i)}><Icon name="close" size={11} strokeWidth={2.4} /></button>
              </span>
            ))}
            <span className="attach-hint">{atts.length}/{S.ATT_LIMITS.maxCount} · 单个不超过 {S.fmtSize(S.ATT_LIMITS.maxBytes)}</span>
          </div>
        )}
        <div className="reply-subject">
          <span className="rs-label">主题</span>
          <Input value={subject} onChange={setSubject} maxLength={60} aria-label="回复主题" />
          {canAll && (
            <button type="button" className={'ra-toggle' + (replyAll ? ' on' : '')} aria-pressed={replyAll}
              title={rcTitle} onClick={() => setReplyAll(v => !v)}>回复全部</button>
          )}
        </div>
        <div className="inputrow">
          <button type="button" className="ibtn" aria-label="添加图片/附件/文档" onClick={() => fileRef.current?.click()}><Icon name="clip" size={21} /></button>
          <input ref={fileRef} type="file" multiple hidden aria-label="选择附件文件"
            onChange={e => { pickFiles(e.target.files); e.target.value = '' }} />
          <TextArea ref={replyRef} value={body} onChange={setBody} rows={1} autoSize={{ minRows: 1, maxRows: 4 }}
            placeholder={rcTitle ? `${rcTitle} 写邮件回复…` : `写邮件回复 ${name}…`} onEnterPress={send} />
          <button type="button" className={'ibtn' + (emojiOpen ? ' on' : '')} aria-label="表情" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(v => !v)}><Icon name="smile" size={21} /></button>
          <button className="sendbtn" disabled={!body.trim() || S.ui.sending || (S.mode() === 'live' && S.ui.sync === 'offline')} onClick={send}>{S.ui.sending ? <span className="mm-spinner" /> : null}{S.ui.sending ? '发送中' : '发送'}</button>
        </div>
      </div>
      <Popup visible={!!detail} onMaskClick={() => setDetail(null)} position="bottom" getContainer={S.getOverlayRoot}
        bodyStyle={{ height: '82%', borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' }}>
        {detail && <MailDetail t={t} m={detail} onClose={() => setDetail(null)} onReply={() => { setDetail(null); setTimeout(() => replyRef.current?.focus(), 220) }} />}
      </Popup>
      <Popup visible={emojiOpen} onMaskClick={() => setEmojiOpen(false)} position="bottom" getContainer={S.getOverlayRoot}
        bodyStyle={{ borderTopLeftRadius: 18, borderTopRightRadius: 18, overflow: 'hidden' }}>
        <div className="emoji-panel">
          {EMOJI_GROUPS.map(g => (
            <div className="emoji-group" key={g.name}>
              <div className="eg-name">{g.name}</div>
              <div className="emoji-grid">
                {g.items.map(e => <button type="button" key={e} className="emoji-cell" aria-label={`表情 ${e}`} onClick={() => insertEmoji(e)}>{e}</button>)}
              </div>
            </div>
          ))}
          <div className="emoji-tip">点击表情插入到回复正文 · 图片与文件请用左侧回形针</div>
        </div>
      </Popup>
    </>
  )
}