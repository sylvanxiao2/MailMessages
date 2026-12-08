import React, { useState } from 'react'
import { ActionSheet, Avatar as AntAvatar, Dialog, Empty, Input, NavBar, Tag } from 'antd-mobile'
import { Icon, Postmark } from './icons.jsx'
import * as S from './store.js'

export const rgba = (hex, a) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/* ---------- 头像 ---------- */
export function Avatar({ c, size = 44, emoji, onClick, radius }) {
  const color = c?.color || '#9AA69E'
  const label = emoji || c?.name?.[0] || '?'
  return (
    <AntAvatar
      onClick={onClick}
      fallback={<span style={{ fontSize: Math.max(10, Math.round(size * .42)), fontWeight: 600, color: '#fff', lineHeight: 1 }}>{label}</span>}
      style={{
        '--size': size + 'px',
        background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 62%, #000))`,
        borderRadius: radius ?? (size >= 60 ? 18 : 11),
        flex: 'none',
        boxShadow: 'inset 0 -8px 14px rgba(0,0,0,.12)',
        cursor: onClick ? 'pointer' : 'default',
      }}
    />
  )
}
export function MeAvatar({ size = 44, onClick }) {
  const me = S.getState().me
  return <Avatar c={{ color: me.avatarColor, name: me.name }} emoji={me.avatarEmoji} size={size} onClick={onClick} />
}
export function ThreadAvatar({ t, size = 48 }) {
  if (t.type === 'single') return <Avatar c={S.contact(t.peer)} size={size} />
  const ms = t.members.slice(0, 4).map(id => S.contact(id))
  const cell = Math.floor((size - 5) / 2)
  return (
    <div className="gavatar" style={{ width: size, height: size }}>
      {ms.map((c, i) => <Avatar key={i} c={c} size={cell} radius={5} />)}
    </div>
  )
}

/* ---------- 来源标签：10px 浅色底 + 账号色文字 ---------- */
export function SrcTags({ ids }) {
  const accounts = S.getState().accounts
  return ids.map(id => {
    const a = accounts.find(x => x.id === id)
    if (!a) return null
    return (
      <Tag key={id} className="src-tag" style={{
        '--background-color': rgba(a.color, .13),
        '--text-color': `color-mix(in srgb, ${a.color} 60%, var(--ink))`,
        '--border-color': 'transparent',
        '--border-radius': '5px',
        fontSize: 10, fontWeight: 700, padding: '1.5px 6px', lineHeight: '14px',
      }}>{S.acctLabel(a)}</Tag>
    )
  })
}

/* ---------- 通用行 / 卡片 / 分组 ---------- */
export function Cell({ icon, iconBg, iconColor = '#fff', title, sub, extra, onClick, children, className = '' }) {
  return (
    <div className={'mm-cell ' + className} onClick={onClick} role={onClick ? 'button' : undefined}>
      {icon && <span className="cicon" style={{ background: iconBg, color: iconColor }}>{icon}</span>}
      {children}
      {(title || sub) && (
        <div className="cbody">
          {title && <div className="ctitle">{title}</div>}
          {sub && <div className="csub">{sub}</div>}
        </div>
      )}
      {extra}
      {onClick && <Icon name="right" size={15} className="arrow" />}
    </div>
  )
}
export function Card({ children, className = '', style }) {
  return <div className={'mm-card ' + className} style={style}>{children}</div>
}
export function SecLabel({ children }) { return <div className="sec-label">{children}</div> }

/* ---------- 说明折叠：一行提示 + ? 弹层 ---------- */
export function Hint({ line, full, title = '说明' }) {
  return (
    <div className="mm-hint">
      <span className="hint-line">{line}</span>
      <button className="hint-q" aria-label={title} onClick={() => Dialog.alert({ title, content: <div className="hint-full">{full}</div>, confirmText: '知道了', getContainer: S.getOverlayRoot })}>
        <Icon name="help" size={16} />
      </button>
    </div>
  )
}

/* ---------- 空状态（邮戳 motif） ---------- */
export function EmptyBox({ title, desc, action }) {
  return (
    <div className="mm-empty">
      <Empty image={<Postmark size={92} />} description={null} />
      <div className="e-title">{title}</div>
      {desc && <div className="e-desc">{desc}</div>}
      {action && <button className="mm-btn ghost small e-act" onClick={action.onClick}>{action.label}</button>}
    </div>
  )
}

/* ---------- live：加载骨架 / 状态横幅 ---------- */
export function Skeleton({ rows = 4 }) {
  return (
    <div className="mm-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div className="sk-row" key={i}>
          <span className="sk-avatar" />
          <span className="sk-lines"><span className="sk-line w60" /><span className="sk-line w90" /></span>
        </div>
      ))}
    </div>
  )
}
export function Banner({ text, action, onAction, tone }) {
  return (
    <div className={'mm-banner' + (tone === 'err' ? ' err' : '')} role="status">
      <span className="b-text">{text}</span>
      {action && <button className="b-act" onClick={onAction}>{action}</button>}
    </div>
  )
}

/* ---------- 资源不存在（带返回出口） ---------- */
export function NotFound({ what = '内容' }) {
  return (
    <>
      <PageNav title="邮信" />
      <div className="scroll">
        <EmptyBox title={what + '不存在或已被删除'} desc="它可能刚刚被删除或解绑转移了" action={{ label: '返回上一页', onClick: S.pop }} />
      </div>
    </>
  )
}

/* ---------- 子页 NavBar ---------- */
export function PageNav({ title, sub, right, onBack }) {
  return (
    <NavBar className="mm-navbar" backArrow={<Icon name="back" size={21} strokeWidth={2.2} />} onBack={onBack || S.pop} right={right}>
      <div className="nav-title">{title}{sub && <small>{sub}</small>}</div>
    </NavBar>
  )
}
export function NavTextBtn({ children, onClick, danger, disabled }) {
  return <button className={'nav-text-btn' + (danger ? ' danger' : '')} disabled={disabled} onClick={onClick}>{children}</button>
}

/* ---------- 弹层助手（容器限定在手机框内） ---------- */
export function confirmDialog({ title, content = '', okText = '确定', danger = false }) {
  return new Promise(resolve => {
    Dialog.show({
      getContainer: S.getOverlayRoot,
      title, content, closeOnAction: true,
      actions: [[{ key: 'cancel', text: '取消' }, { key: 'ok', text: okText, bold: true, danger }]],
      onAction: a => resolve(a.key === 'ok'),
      onClose: () => resolve(false),
    })
  })
}
function PromptInput({ defaultValue, placeholder, maxLength, onChange, onEnter }) {
  return <Input autoFocus defaultValue={defaultValue} placeholder={placeholder} maxLength={maxLength} onChange={onChange} onEnterPress={onEnter} className="dlg-input" />
}
export function promptDialog({ title, defaultValue = '', placeholder = '', okText = '确定', maxLength }) {
  return new Promise(resolve => {
    let value = defaultValue
    const handler = Dialog.show({
      getContainer: S.getOverlayRoot,
      title,
      content: <PromptInput defaultValue={defaultValue} placeholder={placeholder} maxLength={maxLength} onChange={v => value = v} onEnter={() => { handler.close(); resolve(value) }} />,
      closeOnAction: true,
      actions: [[{ key: 'cancel', text: '取消' }, { key: 'ok', text: okText, bold: true }]],
      onAction: a => resolve(a.key === 'ok' ? value : null),
      onClose: () => resolve(null),
    })
  })
}
export function showSheet(title, items) {
  return new Promise(resolve => {
    ActionSheet.show({
      getContainer: S.getOverlayRoot,
      extra: title, cancelText: '取消', closeOnAction: true,
      actions: items.map(i => ({ key: i.key, text: i.text, danger: i.danger })),
      onAction: a => resolve(a.key),
      onClose: () => resolve(null),
    })
  })
}

/* ---------- Toast + 撤销（每个动作独立） ---------- */
export function ToastHost() {
  S.useStore()
  return (
    <div className="toast-root">
      {S.ui.toasts.map(t => (
        <div className="mm-toast" key={t.id}>
          <span>{t.msg}</span>
          {t.undo && <button className="undo" onClick={() => S.undoToast(t.id)}>撤销</button>}
        </div>
      ))}
    </div>
  )
}

/* ---------- 会话操作面板（⋯ / 长按共用） ---------- */
export async function threadSheet(id) {
  const t = S.thread(id); if (!t) return
  const key = await showSheet(S.threadName(t), [
    { key: 'pin', text: t.pinned ? '取消置顶' : '置顶会话' },
    { key: 'read', text: t.unread ? '标为已读' : '标为未读' },
    { key: 'mute', text: t.muted ? '关闭免打扰' : '消息免打扰' },
    { key: 'snooze', text: S.isSnoozed(id) ? '延后中 · 重新安排' : '稍后处理' },
    { key: 'clear', text: '清空聊天记录' },
    { key: 'del', text: '删除会话', danger: true },
  ])
  if (key === 'pin') S.toggleThread(id, 'pinned')
  else if (key === 'read') S.markReadToggle(id)
  else if (key === 'mute') S.toggleThread(id, 'muted')
  else if (key === 'snooze') await snoozeSheet(id)
  else if (key === 'clear') {
    const live = S.mode() === 'live'
    if (await confirmDialog({
      title: '清空聊天记录？',
      content: live
        ? `只清掉本机上这个会话的历史显示，邮箱里的 ${t.messages.length} 封邮件不会被删除；收到该会话的新邮件时，旧邮件会随同步重新出现。`
        : `将删除该会话的 ${t.messages.length} 封邮件，可在提示中撤销。`,
      okText: '清空', danger: true,
    })) S.clearChat(id)
  } else if (key === 'del') {
    const live = S.mode() === 'live'
    if (await confirmDialog({
      title: '删除该会话？',
      content: live
        ? `「${S.threadName(t)}」的邮件会在邮箱里被删除（一般进该邮箱的回收站），提示条里可撤销。`
        : `「${S.threadName(t)}」将从列表移除，可撤销。`,
      okText: '删除', danger: true,
    })) S.delThread(id)
  }
}
/** 选时间档：今晚/明早/周六/下周一。toast 带「撤销」，误点也能救 */
export async function snoozeSheet(id) {
  const key = await showSheet('稍后处理到', S.SNOOZE_SLOTS.map(s => ({ key: s.key, text: s.text })))
  if (!key) return
  const r = S.snoozeThread(id, key)
  if (r) S.toast(`已延后 · ${r.label} 回来`, () => { S.restoreSnoozed(id) })
}