import React, { useRef, useState } from 'react'
import { Badge, SearchBar, TabBar } from 'antd-mobile'
import * as S from '../store.js'
import { dedupeHits, folderLabel, searchNote } from '../live-adapter.js'
import { Icon } from '../icons.jsx'
import { Avatar, Banner, Cell, Card, EmptyBox, Hint, MeAvatar, Skeleton, SrcTags, ThreadAvatar, showSheet, threadSheet } from '../ui.jsx'

/* ---------- 邮箱范围下拉 ---------- */
function ScopeDD({ anchorRef, rootRef }) {
  const state = S.getState()
  const un = ts => ts.reduce((s, t) => s + (t.muted ? 0 : t.unread), 0)
  const [pos, setPos] = useState({ top: 58, left: 12 })
  React.useEffect(() => {
    const a = anchorRef.current, r = rootRef.current
    if (a && r) {
      const ar = a.getBoundingClientRect(), rr = r.getBoundingClientRect()
      setPos({ top: Math.round(ar.bottom - rr.top + 6), left: Math.round(Math.max(12, ar.left - rr.left - 6)) })
    }
    const onKey = e => { if (e.key === 'Escape') { S.ui.scopeDD = false; S.emit(); anchorRef.current?.focus() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const item = (id, name, mail, color, cnt, on) => (
    <button key={id} className={'dd-item' + (on ? ' on' : '')} onClick={() => S.setScope(id)}>
      <span className="dot" style={{ background: color }} />
      <span className="dd-body"><span className="dd-name">{name}</span><span className="dd-mail">{mail}</span></span>
      {cnt ? <span className="cnt">{cnt > 99 ? '99+' : cnt}</span> : null}
      <span className="chk">{on ? <Icon name="check" size={15} strokeWidth={2.6} /> : null}</span>
    </button>
  )
  return (
    <div className="dd-wrap">
      <div className="dd-scrim" onClick={() => { S.ui.scopeDD = false; S.emit() }} />
      <div className="dd-panel" style={{ top: pos.top, left: pos.left }}>
        <div className="dd-head">切换邮箱 · 邮件 / 通讯录 / 发现 同步</div>
        {item('all', '全部邮箱', '汇总所有邮箱的会话与联系人', 'linear-gradient(135deg,var(--primary-2),var(--amber))', un(state.threads), state.filter === 'all')}
        {state.accounts.map(a => item(a.id, S.acctLabel(a) + ' 邮箱', a.email, a.color, un(state.threads.filter(t => t.account === a.id)), state.filter === a.id))}
        <div className="dd-foot">切换后：会话、通讯录来源、RSS 订阅与广告按该邮箱过滤；待办与游戏成绩按邮箱分别记录。</div>
      </div>
    </div>
  )
}

/* ---------- 会话列表 ---------- */
function ThreadRow({ t }) {
  const lp = useRef({ timer: null, fired: false })
  const m = S.lastMsg(t) || { subject: '', body: t.draft || '', ts: t.draftTs || Date.now(), from: 'me', attachments: [] }
  const name = S.threadName(t)
  const ac = S.acctOf(t)
  const sender = t.type === 'group' && m.from !== 'me' ? (S.contact(m.from)?.name + '：') : ''
  const down = () => { lp.current.fired = false; lp.current.timer = setTimeout(() => { lp.current.fired = true; threadSheet(t.id) }, 520) }
  const cancel = () => clearTimeout(lp.current.timer)
  return (
    <div className={'thread' + (t.pinned ? ' pinned' : '')}
      onClick={() => { if (lp.current.fired) { lp.current.fired = false; return } S.openChat(t.id) }}
      onPointerDown={down} onPointerUp={cancel} onPointerMove={cancel} onPointerCancel={cancel}
      onContextMenu={e => { e.preventDefault(); threadSheet(t.id) }}>
      <div className="tavatar">
        <ThreadAvatar t={t} />
        {t.unread ? (t.muted ? <Badge content={null} dot /> : <Badge content={t.unread > 99 ? '99+' : t.unread} />) : null}
      </div>
      <div className="tbody">
        <div className="trow">
          <span className="tname">
            {t.pinned && <Icon name="pin" size={13} className="pin-ic" />}
            <span className="tn-text">{name}</span>
            {t.type === 'group' && <span className="tn-count">({t.members.length})</span>}
            <SrcTags ids={[t.account]} />
          </span>
          <span className="ttime">{S.fmtList(m.ts)}</span>
        </div>
        <div className="trow">
          <span className="tmsg">
            {t.draft
              ? <span className="draft">[草稿] {t.draft}</span>
              : sender + (m.subject === '(无主题)' ? '' : m.subject + ' · ') + m.body.split('\n')[0]}
          </span>
          {t.muted && <Icon name="bellOff" size={13} className="mute-ic" />}
        </div>
      </div>
      <button className="more-btn" aria-label="会话操作" onClick={e => { e.stopPropagation(); threadSheet(t.id) }}>
        <Icon name="dots" size={18} />
      </button>
    </div>
  )
}
/* ---------- 服务端搜索命中（live）：一条命中是一封邮件，不是一条会话 ---------- */
function HitRow({ hit }) {
  const busy = S.ui.openingHit === hit.messageId
  const who = hit.fromName || hit.from || '未知'
  const folder = folderLabel(hit.folder)
  const notes = [folder, hit.hasAttachments ? '有附件' : '', hit.synced ? '' : '不在最近 30 天同步范围内，单独取回']
    .filter(Boolean).join(' · ')
  return (
    <div className={'thread hit-row' + (busy ? ' busy' : '')} onClick={() => S.openSearchHit(hit)}>
      <div className="tavatar"><Avatar c={S.contact(hit.from) || { name: who, color: '#9AA69E' }} size={44} /></div>
      <div className="tbody">
        <div className="trow">
          <span className="tname"><span className="tn-text">{hit.subject || '(无主题)'}</span><SrcTags ids={[hit.account]} /></span>
          <span className="ttime">{hit.ts ? S.fmtList(hit.ts) : ''}</span>
        </div>
        <div className="trow">
          <span className="tmsg">{who}：{hit.snippet || (hit.synced ? '(正文里没有这个词)' : '(点开取全文)')}</span>
          {!hit.seen && <Badge content={null} dot />}
        </div>
        {!!notes && <div className="hit-note">{busy ? '正在取回这一封…' : notes}</div>}
      </div>
    </div>
  )
}

function ChatsTab() {
  const live = S.mode() === 'live'
  const state = S.getState()
  const banner = live && state.accounts.length && S.ui.sync === 'offline'
    ? <Banner text="与本地邮件服务断开，已缓存内容可阅读" action="重试" onAction={S.liveRetry} />
    : live && state.accounts.length && S.ui.sync === 'reauth'
      ? <Banner tone="err" text="邮箱授权已过期，新邮件暂停同步" action="去重新授权" onAction={() => S.push('accounts')} />
      : null
  if (live && !state.accounts.length) return (
    <EmptyBox title="尚未绑定邮箱" desc="绑定真实邮箱后，邮件会以会话形式出现在这里" action={{ label: '绑定第一个邮箱', onClick: () => S.push('bindLive') }} />
  )
  if (live && S.ui.sync === 'syncing' && !state.threads.length) return <>{banner}<Skeleton /></>
  const q = S.ui.search.trim().toLowerCase()
  const snoozeN = (state.snoozed || []).filter(s => s.until > Date.now()).length
  const list = S.sortThreads(S.scopedThreads()).filter(t => !S.isSnoozed(t.id)).filter(t => !q || S.threadName(t).toLowerCase().includes(q) || t.messages.some(m => m.subject.toLowerCase().includes(q) || m.body.toLowerCase().includes(q)))
  // live + 有关键词：会话按名称/草稿的本地匹配留着（服务端搜的是邮件，搜不到人名和没发出去的草稿），
  // 邮件正文与更早的历史交给服务端搜索，两段并列且命中去重
  if (live && q) {
    const hits = dedupeHits(S.ui.searchHits, list)
    const note = S.ui.searchErr ? <div className="hit-note err">{S.ui.searchErr}</div>
      : S.ui.searchSource ? <div className="hit-note">{searchNote(S.ui.searchSource)} · 命中 {(S.ui.searchHits || []).length} 封</div> : null
    return <>
      {banner}
      {!!list.length && <>
        <div className="hit-sec">会话匹配</div>
        <Card>{list.map(t => <ThreadRow key={t.id} t={t} />)}</Card>
      </>}
      <div className="hit-sec">邮件搜索{S.ui.searching ? ' · 搜索中…' : ''}</div>
      {note}
      {!!hits.length && <Card>{hits.map(h => <HitRow key={`${h.account}|${h.folder}|${h.uid}`} hit={h} />)}
        {S.ui.searchHasMore && <button className="load-more" disabled={S.ui.searching} onClick={S.searchMore}>{S.ui.searching ? '加载中…' : '更多结果'}</button>}
      </Card>}
      {!hits.length && !S.ui.searching && !list.length && (
        <EmptyBox title="没有搜到邮件"
          desc={S.ui.searchErr || '换个关键词试试（服务端会搜整个邮箱，含 30 天之前的历史邮件）'}
          action={{ label: '清空搜索', onClick: () => S.setSearch('') }} />
      )}
      {!hits.length && !S.ui.searching && !!list.length && !S.ui.searchErr && (
        <div className="hit-note">邮箱里没有其它邮件包含「{S.ui.search.trim()}」</div>
      )}
    </>
  }
  if (!list.length) return <>{banner}{q
    ? <EmptyBox title="没有匹配的会话" desc="换个关键词试试，或清空搜索看看全部会话" action={{ label: '清空搜索', onClick: () => { S.ui.search = ''; S.emit() } }} />
    : <EmptyBox title={state.filter === 'all' ? '全部邮箱暂无会话' : S.scopeLabel() + '暂无会话'} desc="试试右上角「＋」写一封新邮件" />}</>
  const more = live && S.canLoadMoreThreads()
  return <>{banner}
    {snoozeN > 0 && <button className="load-more" style={{ marginTop: 10, marginBottom: 6 }} onClick={() => S.push('snoozed')}>🕐 已延后 {snoozeN} 个会话 · 到点自动回来</button>}
    <Card style={{ marginTop: snoozeN > 0 ? 0 : 10 }}>{list.map(t => <ThreadRow key={t.id} t={t} />)}
    {more && <button className="load-more" disabled={S.ui.loadingMore} onClick={S.loadMoreThreads}>{S.ui.loadingMore ? '加载中…' : '加载更多会话'}</button>}
  </Card></>
}

/* ---------- 通讯录 ---------- */
function ContactsTab() {
  const q = S.ui.search.trim().toLowerCase()
  const all = S.scopedContacts().filter(c => !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
  const groups = {}
  ;[...all].sort((a, b) => S.pinyinGroup(a.name).localeCompare(S.pinyinGroup(b.name)) || a.name.localeCompare(b.name, 'zh'))
    .forEach(c => { (groups[S.pinyinGroup(c.name)] = groups[S.pinyinGroup(c.name)] || []).push(c) })
  const letters = Object.keys(groups)
  const st = S.scopedStrangers().length
  const jump = L => document.getElementById('letter-' + L)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="scroll">
        <Card style={{ marginTop: 10 }}>
          <Cell icon={<Icon name="inbox" size={20} />} iconBg="var(--grad-inbox)" iconColor="#4A2E00" title="陌生发件人" sub="有地址就能通信 · 存入通讯录便于查找"
            extra={st ? <Badge content={st > 99 ? '99+' : st} /> : null} onClick={() => S.push('newFriends')} />
          <Cell icon={<Icon name="group" size={20} />} iconBg="linear-gradient(135deg,var(--primary),var(--primary-deep))" iconColor="var(--on-primary)" title="群聊" sub={'群发邮件形成的会话 · ' + S.scopeLabel()} onClick={() => S.push('groups')} />
          <Cell icon={<Icon name="tag" size={20} />} iconBg="var(--grad-tag)" title="标签" sub="按标签与星标分组" onClick={() => S.push('tags')} />
        </Card>
        {letters.length ? letters.map(L => (
          <React.Fragment key={L}>
            <div className="idx-letter" id={'letter-' + L}>{L}</div>
            <Card style={{ marginTop: 0 }}>
              {groups[L].map(c => (
                <Cell key={c.id} onClick={() => S.push('contactDetail', { id: c.id })}>
                  <Avatar c={c} size={40} />
                  <div className="cbody">
                    <div className="ctitle">{c.name}{c.star && <Icon name="star" size={13} style={{ color: 'var(--amber)' }} />}<SrcTags ids={S.accountsOf(c)} /></div>
                    <div className="csub">{c.email}</div>
                  </div>
                </Cell>
              ))}
            </Card>
          </React.Fragment>
        )) : q
          ? <EmptyBox title="没有匹配的联系人" desc="换个关键词试试，或清空搜索看看全部联系人" action={{ label: '清空搜索', onClick: () => { S.ui.search = ''; S.emit() } }} />
          : <EmptyBox title={S.scopeLabel() + '暂无已存入联系人'} desc="陌生发件人存入后会出现在这里" />}
        <div className="list-foot">{S.scopedContacts().length} 位联系人{S.getState().filter === 'all' ? '' : ' · ' + S.scopeLabel()} · 邮箱无需加好友，有地址即可发信</div>
      </div>
      <div className="index-rail">{letters.map(L => <button key={L} onClick={() => jump(L)}>{L}</button>)}</div>
    </div>
  )
}

/* ---------- 发现 ---------- */
function DiscoverTab() {
  const cells = [
    ['rss', 'rss', 'RSS 订阅', '把订阅源变成你的朋友圈', 'var(--grad-rss)', S.rssUnread(), '#4A2E00'],
    ['ads', 'ad', '广告', '按邮箱投递的赞助商邮件', 'var(--grad-ads)', 0],
    ['games', 'game', '游戏', '翻邮票、拼手速 · 成绩按邮箱', 'var(--grad-games)', 0],
    ['minis', 'mini', '小程序', '轻工具 · 待办按邮箱记录', 'linear-gradient(135deg,var(--primary),var(--primary-deep))', 0, 'var(--on-primary)'],
    ['files', 'file', '文件', '所有邮件的附件 · 集中查看与保存', 'linear-gradient(135deg,#5B7BD5,#9DB8F0)', 0],
  ]
  return (
    <>
      <Card style={{ marginTop: 10 }}>
        {cells.map(([v, ic, t, s, g, b, icolor]) => (
          <Cell key={v} icon={<Icon name={ic} size={20} />} iconBg={g} iconColor={icolor || '#fff'} title={t} sub={s} extra={b ? <Badge content={b > 99 ? '99+' : b} /> : null} onClick={() => S.push(v)} />
        ))}
      </Card>
      <Hint line={`当前邮箱：${S.scopeLabel()} · 内容按邮箱过滤，点顶部标题可切换`}
        title="发现页说明"
        full={`当前邮箱：${S.scopeLabel()}（点顶部标题可切换）。RSS 文章来自该邮箱的订阅邮件，广告按邮箱投递；游戏成绩与邮件待办按邮箱分别记录，汇率与天气为全邮箱通用工具；「文件」汇集全部邮件附件，点击即可预览或保存。`} />
    </>
  )
}

/* ---------- 我 ---------- */
function MeTab() {
  const state = S.getState()
  const m = state.me
  return (
    <>
      <Card style={{ marginTop: 10 }}>
        <div className="me-card" onClick={() => S.push('profile')}>
          <MeAvatar size={62} />
          <div className="cbody">
            <div className="mname">{m.name}</div>
            <div className="mid">邮信号：{m.mailId}</div>
            <div className="msig">{m.signature}</div>
          </div>
          <span className="qr"><Icon name="qr" size={17} /><Icon name="right" size={14} /></span>
        </div>
      </Card>
      <Card>
        <Cell icon={<Icon name="mail" size={20} />} iconBg="var(--grad-tag)" title="绑定邮箱"
          sub={`${state.accounts.length} 个账号 · 主账号 ${state.accounts.find(a => a.primary)?.email || '未设置'}`} onClick={() => S.push('accounts')} />
        <Cell icon={<Icon name="clock" size={20} />} iconBg="linear-gradient(135deg,#C08A2D,#E8C26A)" iconColor="#4A2E00" title="稍后处理"
          sub={(state.snoozed || []).filter(s => s.until > Date.now()).length ? `${(state.snoozed || []).filter(s => s.until > Date.now()).length} 个会话在等 · 到点自动回来` : '长按会话即可延后'} onClick={() => S.push('snoozed')} />
        <Cell icon={<Icon name="chart" size={20} />} iconBg="linear-gradient(135deg,#0E7C66,#3FB89A)" title="每周邮件周报"
          sub={S.ui.weekly ? `最近一期 ${S.fmtList(S.ui.weekly.end)} · 收到 ${S.ui.weekly.received} / 发出 ${S.ui.weekly.sent}` : '每周五 18:00 汇总近 7 天'} onClick={() => S.push('weekly')} />
        <Cell icon={<Icon name="bolt" size={20} />} iconBg="linear-gradient(135deg,#6D4AC4,#9B7BE8)" title="AI 一屏速览"
          sub={(state.settings.ai && state.settings.ai.enabled) ? '已开启 · 近 24h 来信一屏读完' : '默认关闭 · 开启后近 24h 来信一屏读完'} onClick={() => S.push('aiDigest')} />
        {S.mode() === 'live' && (
          <Cell icon={<Icon name="trash" size={20} />} iconBg="var(--grad-inbox)" iconColor="#4A2E00" title="回收站"
            sub="删除的邮件在邮箱服务商那边 · 可恢复或彻底删除" onClick={() => S.push('trash')} />
        )}
        <Cell icon={<Icon name="gear" size={20} />} iconBg="var(--grad-settings)" title="设置" sub="通知 · 外观风格 · 字号 · 签名" onClick={() => S.push('settings')} />
        <Cell icon={<Icon name="info" size={20} />} iconBg="var(--grad-about)" iconColor="#4A2E00" title="关于邮信" onClick={() => S.push('about')} />
      </Card>
    </>
  )
}

/* ---------- 主界面 ---------- */
export default function Main({ params }) {
  S.useStore()
  const tab = params.tab || 'chats'
  const state = S.getState()
  const sc = S.scopeAcct()
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const searchRef = useRef(null)
  const titles = { chats: '邮件', contacts: '通讯录', discover: '发现', me: '我' }
  const syncText = S.mode() === 'live' ? ({ syncing: '同步中', offline: '离线', reauth: '需重新授权' }[S.ui.sync] || '') : ''
  const badges = { chats: S.totalUnread(), contacts: S.scopedStrangers().length, discover: S.rssUnread(), me: 0 }
  const plusMenu = async () => {
    const key = await showSheet('邮件', [
      { key: 'compose', text: '写邮件' },
      { key: 'group', text: '发起群发（多选收件人）' },
      { key: 'search', text: '搜索邮件' },
    ])
    if (key === 'compose') { S.ui.draft = { to: [], cc: [], subject: '', body: '', attachments: [], from: null }; S.ui.rawTo = ''; S.push('compose') }
    else if (key === 'group') S.openPicker('newGroup')
    else if (key === 'search') searchRef.current?.focus()
  }
  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, position: 'relative' }}>
      <div className="main-head">
        <div className="row">
          <span className="head-left">
            {tab === 'me' ? <h2>{titles[tab]}</h2> : (
              <button ref={triggerRef} className="scope-trigger" aria-label="切换邮箱" aria-expanded={S.ui.scopeDD}
                onClick={() => { S.ui.scopeDD = !S.ui.scopeDD; S.emit() }}>
                <h2>{titles[tab]}</h2>
                <Icon name="caret" size={13} className="caret" strokeWidth={2.6} />
                <span className="scope-pill" title={S.scopeLabel()}>
                  <span className="dot" style={{ background: sc ? sc.color : 'linear-gradient(135deg,var(--primary-2),var(--amber))' }} />
                  <span className="pl">{S.scopeLabel()}{syncText ? ' · ' + syncText : ''}</span>
                </span>
              </button>
            )}
          </span>
          <div className="acts">
            {tab === 'chats' && <button className="navbtn" aria-label="更多" onClick={plusMenu}><Icon name="plus" size={21} strokeWidth={2.2} /></button>}
            {tab === 'contacts' && <button className="navbtn" aria-label="保存邮箱地址" onClick={() => S.push('newFriends')}><Icon name="plus" size={21} strokeWidth={2.2} /></button>}
          </div>
        </div>
        {(tab === 'chats' || tab === 'contacts') && (
          <div className="main-search">
            <SearchBar ref={searchRef} placeholder={tab === 'chats' ? '搜索会话、邮件主题或正文' : '搜索联系人、邮箱'}
              value={S.ui.search} onChange={v => S.setSearch(v)} />
          </div>
        )}
      </div>
      {tab === 'contacts'
        ? <ContactsTab />
        : <div className="scroll">{tab === 'chats' ? <ChatsTab /> : tab === 'discover' ? <DiscoverTab /> : <MeTab />}</div>}
      <TabBar activeKey={tab} onChange={k => S.setTab(k)}>
        <TabBar.Item key="chats" icon={<Icon name="chats" size={24} />} title="邮件" badge={badges.chats ? <Badge content={badges.chats > 99 ? '99+' : badges.chats} /> : null} />
        <TabBar.Item key="contacts" icon={<Icon name="contacts" size={24} />} title="通讯录" badge={badges.contacts ? <Badge content={badges.contacts > 99 ? '99+' : badges.contacts} /> : null} />
        <TabBar.Item key="discover" icon={<Icon name="discover" size={24} />} title="发现" badge={badges.discover ? <Badge content={badges.discover > 99 ? '99+' : badges.discover} style={{ '--color': 'var(--primary)', '--adm-color-text-light-solid': 'var(--on-primary)' }} /> : null} />
        <TabBar.Item key="me" icon={<Icon name="me" size={24} />} title="我" />
      </TabBar>
      {S.ui.scopeDD && <ScopeDD anchorRef={triggerRef} rootRef={rootRef} />}
    </div>
  )
}