import React, { useEffect, useState } from 'react'
import { Dialog, Input, Selector } from 'antd-mobile'
import * as S from '../store.js'
import { AD_TAG, weappPath, weappTemplate } from '../adapters.js'
import { Icon } from '../icons.jsx'
import { Cell, Card, EmptyBox, Hint, NavTextBtn, NotFound, PageNav, SrcTags, promptDialog } from '../ui.jsx'

/* ---------- RSS ---------- */
export function Rss() {
  S.useStore()
  const feeds = S.scopedFeeds()
  // 与服务端 CONFLICT 同口径（去尾斜杠）：已订阅的源不再出现在下方推荐列表
  const subscribed = new Set(feeds.map(f => String(f.url || '').replace(/\/$/, '')).filter(Boolean))
  const recs = S.RSS_PRESETS.filter(p => !subscribed.has(p.url.replace(/\/$/, '')))
  const add = async () => {
    const v = await promptDialog({ title: '订阅新源', defaultValue: 'https://example.com/feed.xml', okText: '订阅' })
    if (v != null) S.rssAdd(v)
  }
  return (
    <>
      <PageNav title="RSS 订阅" sub={S.scopeLabel() + ' · 订阅邮件'} right={<NavTextBtn onClick={add}>订阅</NavTextBtn>} />
      <div className="scroll">
        {feeds.length ? (
          <Card style={{ marginTop: 10 }}>
            {feeds.map(f => {
              const un = f.articles.filter(a => !a.read).length
              return (
                <Cell key={f.id} onClick={() => S.push('feed', { id: f.id })}
                  icon={<span style={{ fontSize: 15, fontWeight: 800 }}>{f.icon}</span>} iconBg={f.color}>
                  <div className="cbody">
                    <div className="ctitle">{f.name} <SrcTags ids={[f.account]} /></div>
                    <div className="csub">{f.lastError ? `同步失败 · ${f.lastError}` : `${f.desc || f.url} · ${f.articles.length} 篇`}{f.lastSync ? ` · ${S.fmtAgo(Date.now() - f.lastSync)}更新` : ''}</div>
                  </div>
                  {un ? <span className="adm-badge-content" style={{ position: 'static', transform: 'none', minWidth: 18, height: 18, borderRadius: 9, display: 'inline-grid', placeItems: 'center', padding: '0 5px', background: 'var(--red)', color: 'var(--on-red)', fontSize: 11, fontWeight: 600 }}>{un}</span> : null}
                </Cell>
              )
            })}
          </Card>
        ) : <EmptyBox title={S.scopeLabel() + '暂无订阅源'} desc="从下方推荐源挑一个，或点右上角「订阅」输入地址" />}
        {recs.length ? (
          <>
            <div className="sec-label">推荐源（点开即订阅）</div>
            <Card>
              {recs.map(p => (
                <Cell key={p.url} onClick={() => S.rssAdd(p.url, p.name)}
                  icon={<span style={{ fontSize: 14, fontWeight: 800 }}>{p.name[0]}</span>}
                  iconBg={S.AV_COLORS[S.RSS_PRESETS.indexOf(p) % S.AV_COLORS.length]}
                  title={p.name} sub={p.desc} />
              ))}
            </Card>
          </>
        ) : null}
        <Hint line={`订阅以摘要邮件投递 · 新订阅归入当前邮箱（${S.scopeLabel()}）`} title="RSS 订阅说明"
          full="订阅源以「摘要邮件」的形式投递到对应邮箱，阅读文章会自动标记对应邮件为已读；新订阅归入当前邮箱。抓取经本机服务完成：客户端会自动使用系统代理，部分境外源仍需本机网络可直连。" />
      </div>
    </>
  )
}
export function Feed({ params }) {
  S.useStore()
  const f = S.getState().feeds.find(x => x.id === params.id)
  if (!f) return <NotFound what="订阅源" />
  const fa = S.getState().accounts.find(a => a.id === f.account)
  return (
    <>
      <PageNav title={f.name} sub={`${f.desc || f.url}${fa ? ' · ' + S.acctLabel(fa) + ' 邮箱' : ''}`}
        right={<NavTextBtn onClick={() => S.syncFeed(f.id)}>刷新</NavTextBtn>} />
      <div className="scroll">
        {f.lastError ? <Hint line={`上次同步失败：${f.lastError}（可点右上角「刷新」重试）`} /> : null}
        <Card style={{ marginTop: 10 }}>
          {f.articles.map(a => (
            <div className="feed-item" key={a.id} onClick={() => S.openArticle(f.id, a.id)}>
              <h4>{!a.read && <span className="unread-dot" />}<span>{a.title}</span></h4>
              <p>{a.summary}</p>
              <div className="meta">{a.ts ? S.fmtAgo(Date.now() - a.ts) : (a.time ? S.fmtAgo(a.time) : '')} · {a.link ? <a href={a.link} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>查看原文 ↗</a> : null} · {a.read ? '已读' : '未读'}</div>
            </div>
          ))}
        </Card>
      </div>
    </>
  )
}
export function Article({ params }) {
  S.useStore()
  const f = S.getState().feeds.find(x => x.id === params.fid)
  const a = f?.articles.find(x => x.id === params.aid)
  if (!a) return <NotFound what="文章" />
  return (
    <>
      <PageNav title={f.name} right={<NavTextBtn onClick={S.pop}>读完</NavTextBtn>} />
      <div className="scroll">
        <div className="article">
          <h2>{a.title}</h2>
          <div className="meta">{f.name}{a.ts ? ' · ' + S.fmtAgo(Date.now() - a.ts) : ''} · 约 {Math.ceil(a.body.join('').length / 400)} 分钟读完</div>
          {a.body.map((p, i) => <p key={i}>{p}</p>)}
          {a.link ? <p><a className="btn sm" href={a.link} target="_blank" rel="noopener noreferrer">查看原文 ↗</a></p> : null}
          <Hint line="本文为订阅源摘要投递，阅读后已自动标记为已读" title="订阅邮件"
            full={`本文投递自订阅源「${f.name}」，阅读后已自动标记为已读。摘要之外的完整内容请前往原文查看。`} />
        </div>
      </div>
    </>
  )
}

/* ---------- 广告 ---------- */
const seenImpressions = new Set() // 远端曝光按素材去重，一次会话只上报一次
export function Ads() {
  S.useStore()
  const remote = S.adapterRemote('ads')
  const list = S.adList()
  useEffect(() => { if (remote) S.loadRemote('ads') }, [remote])
  useEffect(() => {
    if (!remote) return
    list.forEach(a => { if (!seenImpressions.has(a.id)) { seenImpressions.add(a.id); S.adReport('impression', a) } })
  })
  return (
    <>
      <PageNav title="广告" sub={remote ? `${S.providerLabel('ads')} · ${list.length} 条投放` : '赞助商邮件 · ' + S.scopeLabel()} />
      <div className="scroll">
        {remote && S.ui.remote.loading === 'ads' && <div className="ad-note">正在拉取投放…</div>}
        {remote && S.ui.remote.error.ads && !S.ui.remote.loading && <div className="ad-note error">{S.ui.remote.error.ads}</div>}
        {list.length ? list.map(a => (
          <div className="ad-card" key={a.id}>
            <div className="ad-cover" style={{ background: a.grad }}><span className="adtag">{AD_TAG}</span><span className="adbrand">{a.brand}</span></div>
            <div className="ad-body">
              <h4>{a.title} <SrcTags ids={[a.account]} /></h4>
              <p>{a.desc}</p>
              <div className="ad-acts">
                {a.landing
                  ? <a className="mm-btn primary" href={a.landing} target="_blank" rel="noopener noreferrer" onClick={() => S.adReport('click', a)}>{a.cta}</a>
                  : <button className="mm-btn primary" onClick={() => Dialog.alert({ title: a.brand + ' · ' + a.title, content: <div className="hint-full">{a.detail}</div>, confirmText: '知道了', getContainer: S.getOverlayRoot })}>{a.cta}</button>}
                <button className="mm-btn ghost" onClick={() => S.adDismiss(a.id)}>不感兴趣</button>
              </div>
            </div>
          </div>
        )) : <EmptyBox title={remote ? '暂无可用投放' : S.scopedAds().length ? '广告都被你划走了' : S.scopeLabel() + '暂无广告'} desc={remote ? '请在 设置 → 三方接入 检查广告接口地址与素材字段' : S.scopedAds().length ? '世界清净了' : '该邮箱暂时没有赞助商邮件'} />}
        <div style={{ height: 14 }} />
      </div>
    </>
  )
}

/* ---------- 游戏 ---------- */
function bestLine(g, state) {
  if (g.best === 'mem') { const b = state.bestMem[state.filter]; return b ? `本邮箱最佳 ${b.moves} 次 · ${b.time} →` : g.cta }
  if (g.best === 'react') { const b = state.bestReact[state.filter]; return b != null ? `本邮箱最佳 ${b} ms →` : g.cta }
  const b = S.bestGame(g.id)
  return b != null ? `本邮箱最佳 ${b} 分 →` : g.cta
}
export function Games() {
  S.useStore()
  const state = S.getState()
  const remote = S.adapterRemote('games')
  const list = S.gameList()
  useEffect(() => { if (remote) S.loadRemote('games') }, [remote])
  return (
    <>
      <PageNav title="游戏" sub={remote ? `${S.providerLabel('games')} · ${list.length} 款` : S.scopeLabel() + ' · 附件里的小世界'} />
      <div className="scroll">
        {remote && S.ui.remote.loading === 'games' && <div className="ad-note">正在拉取游戏列表…</div>}
        {remote && S.ui.remote.error.games && !S.ui.remote.loading && <div className="ad-note error">{S.ui.remote.error.games}</div>}
        {list.map((g, i) => (
          <button className="game-card" key={g.id} style={i === 0 ? { background: g.grad, marginTop: 12 } : { background: g.grad }} onClick={() => S.openGame(g)}>
            {/^https?:/i.test(g.icon) ? <img className="gicon" src={g.icon} alt="" /> : <Icon name={g.icon} size={40} className="gicon" />}
            <h4>{g.title}</h4>
            <p>{g.desc}</p>
            <span className="gplay">{bestLine(g, state)}</span>
          </button>
        ))}
        {!list.length && <EmptyBox title="暂无可用游戏" desc="请在 设置 → 三方接入 检查游戏列表接口" />}
        {(() => {
          const hasLink = list.some(g => g.kind === 'link')
          return <Hint line={hasLink ? `页面类游戏在系统浏览器打开 · 内嵌成绩按邮箱保存（当前：${S.scopeLabel()}）` : `成绩按邮箱分别保存（当前：${S.scopeLabel()}）`} title="游戏成绩"
            full="成绩按邮箱分别保存在本机，切换邮箱即切换纪录，随时可以重开一局。来自第三方列表的页面类游戏会在系统浏览器中打开。" />
        })()}
      </div>
    </>
  )
}
// 第三方 H5 游戏：iframe 内嵌运行，平台按 postMessage({source:'mailgame',game,score}) 回传成绩
export function GameFrame({ params }) {
  S.useStore()
  const g = S.gameById(params.id)
  useEffect(() => {
    const onMsg = e => { if (S.gameScore(e.data)) S.toast('新纪录已保存') }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [params.id])
  if (!g) return <NotFound what="游戏" />
  return (
    <>
      <PageNav title={g.title} sub="第三方小游戏" />
      <div className="game-frame"><iframe title={g.title} src={g.url} sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="no-referrer" allow="fullscreen" /></div>
    </>
  )
}
export function Memory() {
  S.useStore()
  if (!S.ui.mem) S.initMemory()
  const mem = S.ui.mem
  const [, setTick] = useState(0)
  useEffect(() => {
    if (mem.won) return
    const t = setInterval(() => setTick(x => x + 1), 500)
    return () => clearInterval(t)
  }, [mem.won, mem.start])
  const state = S.getState()
  const best = state.bestMem[state.filter]
  return (
    <>
      <PageNav title="邮票翻翻乐" right={<NavTextBtn onClick={S.startMemory}>重开</NavTextBtn>} />
      <div className="game-hud">
        <div className="hitem"><div className="hval">{mem.moves}</div><div className="hlab">翻牌次数</div></div>
        <div className="hitem"><div className="hval">{mem.matched}/8</div><div className="hlab">已配对</div></div>
        <div className="hitem"><div className="hval">{mem.won ? mem.finalTime : Math.floor((Date.now() - mem.start) / 1000) + 's'}</div><div className="hlab">用时</div></div>
      </div>
      <div className="scroll">
        {mem.won && (
          <div className="win-banner">
            <h3>全部配对成功！</h3>
            <p>{mem.moves} 次翻牌 · 用时 {mem.finalTime} —— 这速度，堪比邮件秒回。</p>
            <p style={{ fontSize: 12, opacity: .9 }}>{S.scopeLabel()}最佳：{best ? best.moves + ' 次 · ' + best.time : '—'}</p>
          </div>
        )}
        <div className="mem-board">
          {mem.cards.map((c, i) => (
            <button key={i} className={'mem-card' + (c.flipped || c.matched ? ' flipped' : '') + (c.matched ? ' matched' : '')} onClick={() => S.flipCard(i)}>
              <div className="mem-face mem-back"><Icon name="mail" size={24} /></div>
              <div className="mem-face mem-front">{c.emoji}</div>
            </button>
          ))}
        </div>
        <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--ink-3)', padding: '0 16px 20px' }}>点击卡片翻开，找出所有相同的邮票对。</div>
      </div>
    </>
  )
}
export function Reaction() {
  S.useStore()
  useEffect(() => () => S.reactCancel(), [])
  const r = S.ui.react
  const state = S.getState()
  const best = state.bestReact[state.filter] ?? null
  const txt = {
    idle: <>点击任意处开始<br /><small>变绿后立刻点击！</small></>,
    wait: <>等待绿色…<br /><small>别急，还没到时候</small></>,
    go: <>点！！！</>,
    result: <>{r.ms} ms<br /><small>{S.reactComment(r.ms)}<br />点击再来一次</small></>,
    early: <>太早啦！<br /><small>还没变绿就点了，点击重试</small></>,
  }[r.phase]
  return (
    <>
      <PageNav title="眼疾手快" sub={(best != null ? `最佳纪录 ${best} ms · ` : '') + S.scopeLabel()} />
      <div className="scroll">
        <button className={'react-zone ' + r.phase} onClick={S.reactTap}>{txt}</button>
        <Hint line="参考：普通人约 250ms，电竞选手约 180ms" title="反应速度参考"
          full="参考：普通人约 250ms，电竞选手约 180ms。邮信邮件投递平均耗时：1.2 秒——你比服务器快多了。" />
      </div>
    </>
  )
}

/* ---------- 小程序 ---------- */
export function Minis() {
  S.useStore()
  const remote = S.adapterRemote('minis')
  const left = S.scopedTodos().filter(t => !t.done).length
  const list = S.miniList()
  const ready = S.weappReady()
  useEffect(() => { if (remote) { S.loadRemote('minis'); S.wxSetup() } }, [remote])
  return (
    <>
      <PageNav title="小程序" sub={remote ? `${S.providerLabel('minis')} · ${list.length} 个` : '用完即走 · 待办按邮箱'} />
      <div className="scroll">
        {remote && S.ui.remote.loading === 'minis' && <div className="ad-note">正在拉取小程序列表…</div>}
        {remote && S.ui.remote.error.minis && !S.ui.remote.loading && <div className="ad-note error">{S.ui.remote.error.minis}</div>}
        {remote && S.ui.wx.reason && <div className="ad-note error">{S.ui.wx.reason}</div>}
        <div className="mini-grid">
          {list.map(m => m.kind === 'weapp' && ready ? (
            <wx-open-launch-weapp key={m.id} className="mini-item mini-launch" appid={m.appId} path={weappPath(m)}>
              <script type="text/wxtag-template" dangerouslySetInnerHTML={{ __html: weappTemplate(m) }} />
            </wx-open-launch-weapp>
          ) : (
            <button className="mini-item" key={m.id} onClick={() => S.openMini(m)}>
              <span className="micon" style={m.color ? { background: m.grad, color: m.color } : { background: m.grad }}>
                {/^https?:/i.test(m.icon) ? <img src={m.icon} alt="" /> : <Icon name={m.icon} size={22} />}
              </span>
              <div className="mname">{m.title}</div><div className="mdesc">{m.desc}</div>
            </button>
          ))}
        </div>
        <div className="sec-label">最近使用</div>
        <Card style={{ marginTop: 0 }}>
          <Cell icon={<Icon name="todo" size={19} />} iconBg="var(--primary-soft)" iconColor="var(--primary-deep)"
            title="邮件待办" sub={`${left} 项未完成 · ${S.scopeLabel()}`} onClick={() => S.push('todo')} />
        </Card>
      </div>
    </>
  )
}
export function Todo() {
  S.useStore()
  const [text, setText] = useState('')
  const list = S.scopedTodos()
  const left = list.filter(t => !t.done).length
  const add = () => { if (S.todoAdd(text)) setText('') }
  return (
    <>
      <PageNav title="邮件待办" sub={`${left} 项未完成 · ${S.scopeLabel()}`} />
      <div className="mm-card" style={{ marginTop: 10 }}>
        <div className="todo-add">
          <Input value={text} onChange={setText} maxLength={60} placeholder="添加待办，回车确认" onEnterPress={add} />
          <button className="mm-btn primary small" onClick={add}>添加</button>
        </div>
      </div>
      <div className="scroll">
        {list.length ? (
          <Card>
            {list.map(t => (
              <div className={'todo-item' + (t.done ? ' done' : '')} key={t.id}>
                <button className="todo-check" aria-label={t.done ? '标记未完成' : '完成'} onClick={() => S.todoToggle(t.id)}>{t.done && <Icon name="check" size={12} strokeWidth={3} />}</button>
                <span className="ttext">{t.text}{S.getState().filter === 'all' && <SrcTags ids={[t.account]} />}</span>
                <button className="tdel" aria-label="删除" onClick={() => S.todoDel(t.id)}><Icon name="trash" size={16} /></button>
              </div>
            ))}
          </Card>
        ) : <EmptyBox title={S.getState().filter === 'all' ? '还没有待办' : S.scopeLabel() + '还没有待办'} desc="在上方添加一条，把邮件变成任务" />}
      </div>
    </>
  )
}
/* 演示汇率只保留给 demo 模式（完全离线）；live 的真实汇率由本机服务从 open.er-api.com 获取 */
const RATES = { USD: 7.12, EUR: 7.78, JPY: 0.047, GBP: 9.05, HKD: 0.91 }
const CUR_NAMES = { USD: '美元', EUR: '欧元', JPY: '日元', GBP: '英镑', HKD: '港币' }
function FxDemo() {
  S.useStore()
  const state = S.getState()
  const cur = state.fxSel || 'USD', amt = state.fxAmt ?? 100
  return (
    <>
      <PageNav title="汇率换算" sub="小程序 · 离线汇率 · 全邮箱通用" />
      <div className="scroll">
        <div className="form-block">
          <div className="form-row"><label>金额</label>
            <Input className="field" type="number" value={String(amt)} onChange={v => { state.fxAmt = Math.max(0, parseFloat(v) || 0); S.save() }} min={0} />
          </div>
          <div className="form-row" style={{ alignItems: 'flex-start' }}>
            <label style={{ paddingTop: 8 }}>币种</label>
            <div className="field">
              <Selector value={[cur]} onChange={v => { if (v[0]) { state.fxSel = v[0]; S.save() } }}
                options={Object.keys(RATES).map(k => ({ label: `${k} ${CUR_NAMES[k]}`, value: k }))} />
            </div>
          </div>
        </div>
        <div className="fx-result">
          <div className="fv">¥ {(amt * RATES[cur]).toFixed(2)}</div>
          <div className="fl">{amt} {cur} ≈ 人民币（1 {cur} = {RATES[cur]} CNY）</div>
        </div>
        <div className="sec-label">参考汇率</div>
        <Card style={{ marginTop: 0 }}>
          {Object.entries(RATES).map(([k, v]) => <div className="fx-row" key={k}><span>1 {k}</span><span className="r">¥ {v.toFixed(v < 1 ? 3 : 2)}</span></div>)}
        </Card>
        <div style={{ height: 16 }} />
      </div>
    </>
  )
}
export function Fx() {
  S.useStore()
  const state = S.getState()
  const live = S.mode() === 'live'
  useEffect(() => { if (live) S.loadFx() }, [])
  if (!live) return <FxDemo />
  const fx = state.fxData || {}
  const rates = fx.rates || null
  const cur = state.fxSel || 'USD', amt = state.fxAmt ?? 100
  const list = rates ? Object.keys(rates) : []
  return (
    <>
      <PageNav title="汇率换算" sub={rates ? `open.er-api.com · ${S.fmtAgo(Date.now() - fx.ts)}更新` : '小程序 · 全邮箱通用'} />
      <div className="scroll">
        {fx.error ? <div className="ad-note error">{fx.error}</div> : null}
        <div className="form-block">
          <div className="form-row"><label>金额</label>
            <Input className="field" type="number" value={String(amt)} onChange={v => { state.fxAmt = Math.max(0, parseFloat(v) || 0); S.save() }} min={0} />
          </div>
          <div className="form-row" style={{ alignItems: 'flex-start' }}>
            <label style={{ paddingTop: 8 }}>币种</label>
            <div className="field">
              <Selector value={[cur]} onChange={v => { if (v[0]) { state.fxSel = v[0]; S.save() } }}
                options={list.map(k => ({ label: `${k} ${CUR_NAMES[k] || ''}`, value: k }))} />
            </div>
          </div>
        </div>
        {rates && rates[cur] != null ? (
          <>
            <div className="fx-result">
              <div className="fv">¥ {(amt * rates[cur]).toFixed(2)}</div>
              <div className="fl">{amt} {cur} ≈ 人民币（1 {cur} = {rates[cur]} CNY）</div>
            </div>
            <div className="sec-label">参考汇率（1 外币 = ? 人民币）</div>
            <Card style={{ marginTop: 0 }}>
              {list.map(k => <div className="fx-row" key={k}><span>1 {k}</span><span className="r">¥ {rates[k].toFixed(rates[k] < 1 ? 3 : 2)}</span></div>)}
            </Card>
            <Hint line="参考汇率来自 open.er-api.com（每日更新），非银行牌价，实际以银行为准" title="汇率说明"
              full={`汇率数据来自 open.er-api.com（每日更新的参考汇率，最近更新：${fx.updated || '未知'}），仅供换算参考，实际兑换以银行牌价为准。数据经本机服务代理获取，不经过任何云端账号。`} />
          </>
        ) : <EmptyBox title={fx.error ? '暂时无法获取汇率' : '正在获取汇率…'} desc="首次获取约需几秒；离线或失败时会在这里提示" />}
      </div>
    </>
  )
}

/* WMO 天气码（Open-Meteo weather_code）→ emoji + 中文描述 */
const wmoOf = c => {
  if (c === 0) return ['☀️', '晴']
  if (c <= 2) return ['⛅', '多云']
  if (c === 3) return ['☁️', '阴']
  if (c === 45 || c === 48) return ['🌫️', '雾']
  if (c >= 51 && c <= 57) return ['🌦️', '毛毛雨']
  if (c >= 61 && c <= 67) return ['🌧️', '雨']
  if (c >= 71 && c <= 77) return ['🌨️', '雪']
  if (c >= 80 && c <= 82) return ['🌦️', '阵雨']
  if (c >= 85 && c <= 86) return ['🌨️', '阵雪']
  if (c >= 95) return ['⛈️', '雷暴']
  return ['🌡️', '未知']
}
const dayLabel = date => {
  const d = new Date(date + 'T00:00:00'), t = new Date()
  t.setHours(0, 0, 0, 0)
  const diff = Math.round((d.getTime() - t.getTime()) / 86400e3)
  if (diff === 0) return '今天'
  if (diff === 1) return '明天'
  if (diff > 1 && diff < 7) return '周' + '日一二三四五六'[d.getDay()]
  return `${d.getMonth() + 1}/${d.getDate()}`
}
function WeatherDemo() {
  return (
    <>
      <PageNav title="今日天气" sub="小程序 · 离线数据 · 全邮箱通用" />
      <div className="scroll">
        <div className="wx-hero">
          <div className="wcity"><Icon name="location" size={15} /> 杭州 · 西湖区</div>
          <div className="wtemp">18°</div>
          <div className="wdesc">晴转多云 · 西北风 3 级 · 湿度 46% · 适合徒步与寄信</div>
        </div>
        <div className="wx-days">
          {[['今天', '☀️', '12~19°'], ['明天', '⛅', '11~18°'], ['周三', '🌤️', '10~17°'], ['周四', '🌧️', '9~14°'], ['周五', '☀️', '8~16°']].map(([d, i, t]) => (
            <div className="wx-day" key={d}><div className="d">{d}</div><div className="i">{i}</div><div className="t">{t}</div></div>
          ))}
        </div>
        <Hint line="周六晴，12~19°——西径山徒步的好天气" title="徒步建议"
          full="周六晴，12~19°——西径山徒步的好天气，记得给徒步群发封确认邮件。" />
      </div>
    </>
  )
}
export function Weather() {
  S.useStore()
  const live = S.mode() === 'live'
  useEffect(() => { if (live) S.loadWeather() }, [])
  if (!live) return <WeatherDemo />
  const w = S.getState().weather || {}
  const d = w.data
  const changeCity = async () => {
    const v = await promptDialog({ title: '切换城市', defaultValue: w.city || '杭州', okText: '查看' })
    if (v == null) return
    const ok = await S.setWeatherCity(v)
    const err = S.getState().weather.error
    S.toast(ok ? `已切换到 ${S.getState().weather.city}` : (err || '没有找到该城市'))
  }
  const [, ct] = wmoOf(d?.current?.code ?? -1)
  const today = d?.days && d.days[0]
  const tip = d ? `${ct}，${Math.round(today.lo)}~${Math.round(today.hi)}°` : ''
  return (
    <>
      <PageNav title="今日天气" sub={d ? `数据来源 Open-Meteo · ${S.fmtAgo(Date.now() - d.ts)}更新` : '小程序 · 全邮箱通用'}
        right={<NavTextBtn onClick={changeCity}>城市</NavTextBtn>} />
      <div className="scroll">
        {w.error ? <div className="ad-note error">{w.error}</div> : null}
        {!d && !w.error ? <div className="ad-note">正在获取天气…</div> : null}
        {d ? (
          <>
            <div className="wx-hero">
              <div className="wcity"><Icon name="location" size={15} /> {d.city.name}{[d.city.admin1, d.city.country].filter(Boolean).length ? ` · ${[d.city.admin1, d.city.country].filter(Boolean).join(' · ')}` : ''}</div>
              <div className="wtemp">{Math.round(d.current.t)}°</div>
              <div className="wdesc">{ct} · 体感 {Math.round(d.current.feels)}° · 湿度 {d.current.humidity}% · 风速 {Math.round(d.current.wind)} km/h</div>
            </div>
            <div className="wx-days">
              {d.days.slice(0, 5).map(x => { const [i, t] = wmoOf(x.code); return (
                <div className="wx-day" key={x.date}><div className="d">{dayLabel(x.date)}</div><div className="i">{i}</div><div className="t">{Math.round(x.lo)}~{Math.round(x.hi)}°</div></div>
              ) })}
            </div>
            <Hint line={tip ? `今日${tip} · 点右上角「城市」可切换` : '点右上角「城市」可切换所在城市'} title="天气数据来源"
              full="天气数据来自 Open-Meteo（开放气象数据，转载需署名），由本机服务每 10 分钟刷新一次。实际出行请以气象部门发布为准。" />
          </>
        ) : null}
      </div>
    </>
  )
}

/* ---------- 三方接入（广告 / 游戏 / 小程序数据源） ---------- */
const ADAPTER_KINDS = [
{ key: 'ads', name: '广告', fields: [['url', '素材接口（返回 JSON 数组；京粉可留空）'], ['mode', '预设', 'select'], ['key', 'appkey（京粉必填）'], ['secret', 'secretkey（京粉，仅在本机使用）'], ['pid', '代码位 ID / siteID'], ['reportUrl', '曝光/点击上报地址']] },
{ key: 'games', name: '游戏', fields: [['url', '游戏列表接口（JSON 数组或 itch RSS，如 https://itch.io/games/price-free.xml）'], ['mode', '预设', 'select'], ['key', '接口密钥（仅私有 JSON 源需要）']] },
  { key: 'minis', name: '小程序', fields: [['url', '小程序列表接口（含 AppID）'], ['jsConfigUrl', '微信 JS-SDK 签名接口（默认 /api/wechat/config）']] },
]
export function Adapters() {
  S.useStore()
  const [draft, setDraft] = useState(() => JSON.parse(JSON.stringify(S.adaptersOf())))
  const nameOf = k => (ADAPTER_KINDS.find(x => x.key === k) || {}).name || k
  const patch = (k, f, v) => setDraft(d => ({ ...d, [k]: { ...d[k], [f]: v } }))
  const commit = k => {
    const c = draft[k]
    S.setAdapter(k, { provider: c.provider, url: c.url.trim(), pid: (c.pid || '').trim(), reportUrl: (c.reportUrl || '').trim(), jsConfigUrl: (c.jsConfigUrl || '').trim(), label: (c.label || '').trim(), mode: c.mode || '', key: (c.key || '').trim(), secret: (c.secret || '').trim() })
    S.toast(c.provider === 'remote' ? `已切换第三方${nameOf(k)}数据源` : `已切回本地${nameOf(k)}数据`)
  }
  return (
    <>
      <PageNav title="三方接入" sub="广告 / 游戏 / 小程序数据源" />
      <div className="scroll">
        <Hint line="默认全部走本地数据，不联网" title="接入说明"
          full="发现页的广告、游戏与小程序都通过统一的 provider 契约取数：默认使用内置数据源（完全离线）。开通联盟/平台账号后，在此填入列表接口即可切换；素材字段不完整的条目会被逐条丢弃，邮件收发不受影响。微信内跳转小程序需要认证服务号签名，签名接口只回传 AppID 与签名值，绝不涉及邮箱凭据。" />
        {ADAPTER_KINDS.map(k => {
          const c = draft[k.key]
          return (
            <div key={k.key}>
              <div className="sec-label">{nameOf(k.key)}数据源</div>
              <div className="form-block">
                <div className="form-row" style={{ alignItems: 'flex-start' }}>
                  <label style={{ paddingTop: 8 }}>来源</label>
                  <div className="field">
                    <Selector value={[c.provider]} onChange={v => v[0] && patch(k.key, 'provider', v[0])}
                      options={[{ label: '本地内置', value: 'local' }, { label: '第三方接口', value: 'remote' }]} />
                  </div>
                </div>
                {c.provider === 'remote' && k.fields.map(([f, ph, ctl]) => ctl === 'select' ? (
                  <div className="form-row" key={f}>
                    <label>预设</label>
                    <div className="field">
                      <Selector value={[c[f] || '']} onChange={v => v[0] != null && patch(k.key, f, v[0])}
                        options={k.key === 'ads'
                          ? [{ label: '通用（JSON 素材数组，直连接口）', value: '' }, { label: '京粉（京东联盟 CPS · 需 appkey+secretkey，仅电脑版可用）', value: 'jd' }]
                          : [{ label: '通用（JSON：https 直开嵌入 / 页面跳转由条目决定）', value: '' }, { label: 'itch.io RSS（免费 / 最新 / 精选 · 免密钥）', value: 'itch' }]} />
                    </div>
                  </div>
                ) : (
                  <div className="form-row" key={f}>
                    <label>{f === 'url' ? '接口' : f === 'pid' ? '代码位' : f === 'reportUrl' ? '上报' : f === 'jsConfigUrl' ? '签名' : f === 'key' ? '密钥' : f === 'secret' ? '密钥(secret)' : '名称'}</label>
                    <Input className="field" value={c[f] || ''} onChange={v => patch(k.key, f, v)} placeholder={ph} enterKeyHint="done" />
                  </div>
                ))}
                {c.provider === 'remote' && S.ui.remote.loading === k.key && <div className="ad-note">正在拉取…</div>}
                {c.provider === 'remote' && S.ui.remote.error[k.key] && S.ui.remote.loading !== k.key && <div className="bind-err">{S.ui.remote.error[k.key]}<span className="hint">请核对接口地址与返回字段</span></div>}
                <div className="form-row">
                  <label>备注</label>
                  <Input className="field" value={c.label || ''} onChange={v => patch(k.key, 'label', v)} placeholder="显示在页签上的来源名称（可选）" />
                </div>
                <div style={{ padding: '10px 14px 14px' }}>
                  <button className="mm-btn primary small" onClick={() => commit(k.key)}>保存</button>
                  {c.provider === 'remote' && <button className="mm-btn ghost small" style={{ marginLeft: 8 }} onClick={() => S.loadRemote(k.key)}>重新拉取</button>}
                </div>
              </div>
            </div>
          )
        })}
        <div style={{ height: 16 }} />
      </div>
    </>
  )
}

/* ---------- 文件（全部邮件附件集中展示） ---------- */
const EXT_KINDS = [
  ['图片', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'heic']],
  ['文档', ['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'pages']],
  ['表格', ['xls', 'xlsx', 'csv', 'numbers']],
  ['幻灯片', ['ppt', 'pptx', 'key']],
  ['压缩包', ['zip', 'rar', '7z', 'tar', 'gz']],
]
function fileKind(att) {
  const ext = String(att?.name || '').split('.').pop().toLowerCase()
  if (/^image\//.test(String(att?.type || ''))) return '图片'
  for (const [k, exts] of EXT_KINDS) if (exts.includes(ext)) return k
  return '其它'
}
/** 把所有会话的附件汇成一页：找两周前那份合同不用逐条翻会话。
    下载与聊天内同一通道（S.openAttachment 按需取字节）；无 part 的是 demo/旧数据条目，只展示不可取。 */
export function Files() {
  S.useStore()
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('全部')
  const rows = S.allAttachments()
  const kinds = ['全部', ...EXT_KINDS.map(([k]) => k), '其它']
  const filtered = rows.filter(({ att }) =>
    (kind === '全部' || fileKind(att) === kind) &&
    (!q.trim() || String(att.name || '').toLowerCase().includes(q.trim().toLowerCase())))
  const open = async (msg, att) => {
    if (!att.part) { S.toast('该附件不含真实文件，绑定邮箱后可在这里下载真实附件'); return }
    try {
      const url = URL.createObjectURL(await S.openAttachment(msg, att))
      if (/^image\//.test(String(att.type || '').toLowerCase())) window.open(url, '_blank') // 图片另开预览，不落地
      else {
        const link = document.createElement('a')
        link.href = url; link.download = att.name || 'attachment'
        document.body.appendChild(link); link.click(); link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 30000) // 立即释放会掐断尚未落盘的下载
        S.toast('已保存到下载目录：' + att.name)
      }
    } catch (e) { S.toast(e.hint || e.message || '附件下载失败') }
  }
  return (
    <>
      <PageNav title="文件" sub={S.scopeLabel() + ' · 全部邮件附件'} />
      <div className="scroll">
        <div style={{ padding: '4px 12px 8px' }}>
          <Input className="field" value={q} onChange={setQ} placeholder="搜索文件名" enterKeyHint="search" clearable />
        </div>
        <div className="file-chips">
          {kinds.map(k => <button key={k} className={'fchip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{k}</button>)}
        </div>
        {!filtered.length
          ? <EmptyBox title="还没有符合条件的附件" desc={rows.length ? '换个关键词或类型试试' : '绑定邮箱后，所有邮件里的附件会自动汇集到这里'} />
          : filtered.map(({ att, msg, thread }, i) => (
            <div className="file-row" key={i} role="button" tabIndex={0}
              onClick={() => open(msg, att)}>
              <span className="file-ico"><Icon name="file" size={19} /></span>
<span className="file-meta">
<span className="file-name">{att.name || '未命名附件'}{att.part ? '' : '（示例）'}</span>
<span className="file-src">{S.threadName(thread)} · {String(msg.subject || '').slice(0, 24) || '(无主题)'} · {S.fmtFull(msg.ts)}</span>
<span className="file-src">{att.size || ''}</span>
</span>
<span className="file-acts">
<span className="file-goto" role="button" aria-label="回到这封邮件"
onClick={e => { e.stopPropagation(); S.push('chat', { id: thread.id, msg: msg.id }) }}>来源<Icon name="right" size={13} /></span>
<span className="file-act" aria-label={`保存 ${att.name}`}><Icon name="download" size={18} /></span>
</span>
            </div>
          ))}
        <div className="list-foot">{filtered.length}/{rows.length} 个附件{S.scopeLabel() ? ' · ' + S.scopeLabel() : ''} · 仅本机已同步的邮件；点击文件保存到下载目录，图片直接预览</div>
      </div>
    </>
  )
}