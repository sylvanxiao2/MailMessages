import React, { useEffect, useState } from 'react'
import { Dialog, Input, Selector } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { Cell, Card, EmptyBox, Hint, NavTextBtn, NotFound, PageNav, SrcTags, promptDialog } from '../ui.jsx'

/* ---------- RSS ---------- */
export function Rss() {
  S.useStore()
  const feeds = S.scopedFeeds()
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
                    <div className="csub">{f.desc} · {f.articles.length} 篇文章</div>
                  </div>
                  {un ? <span className="adm-badge-content" style={{ position: 'static', transform: 'none', minWidth: 18, height: 18, borderRadius: 9, display: 'inline-grid', placeItems: 'center', padding: '0 5px', background: 'var(--red)', color: 'var(--on-red)', fontSize: 11, fontWeight: 600 }}>{un}</span> : null}
                </Cell>
              )
            })}
          </Card>
        ) : <EmptyBox title={S.scopeLabel() + '暂无订阅源'} desc="点右上角「订阅」添加一个" />}
        <Hint line={`订阅以摘要邮件投递 · 新订阅归入当前邮箱（${S.scopeLabel()}）`} title="RSS 订阅说明"
          full="订阅源以「摘要邮件」的形式投递到对应邮箱，阅读文章会自动标记对应邮件为已读；新订阅归入当前邮箱。" />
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
      <PageNav title={f.name} sub={`${f.desc} · ${fa ? S.acctLabel(fa) + ' 邮箱' : ''}`} />
      <div className="scroll">
        <Card style={{ marginTop: 10 }}>
          {f.articles.map(a => (
            <div className="feed-item" key={a.id} onClick={() => S.openArticle(f.id, a.id)}>
              <h4>{!a.read && <span className="unread-dot" />}<span>{a.title}</span></h4>
              <p>{a.summary}</p>
              <div className="meta">{S.fmtList(Date.now() - a.time)} · {a.read ? '已读' : '未读'}</div>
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
          <div className="meta">{f.name} · {S.fmtFull(Date.now() - a.time)} · 约 {Math.ceil(a.body.join('').length / 400)} 分钟读完</div>
          {a.body.map((p, i) => <p key={i}>{p}</p>)}
          <Hint line={`本文投递自订阅邮件，已自动标记为已读`} title="订阅邮件"
            full={`本文投递自订阅邮件《${a.title}》，已自动标记为已读。`} />
        </div>
      </div>
    </>
  )
}

/* ---------- 广告 ---------- */
export function Ads() {
  S.useStore()
  const state = S.getState()
  const list = S.scopedAds().filter(a => !state.dismissedAds.includes(a.id))
  return (
    <>
      <PageNav title="广告" sub={'赞助商邮件 · ' + S.scopeLabel()} />
      <div className="scroll">
        {list.length ? list.map(a => (
          <div className="ad-card" key={a.id}>
            <div className="ad-cover" style={{ background: a.grad }}><span className="adtag">广告</span><span className="adbrand">{a.brand}</span></div>
            <div className="ad-body">
              <h4>{a.title} <SrcTags ids={[a.account]} /></h4>
              <p>{a.desc}</p>
              <div className="ad-acts">
                <button className="mm-btn primary" onClick={() => Dialog.alert({ title: a.brand + ' · ' + a.title, content: <div className="hint-full">{a.detail}</div>, confirmText: '知道了', getContainer: S.getOverlayRoot })}>{a.cta}</button>
                <button className="mm-btn ghost" onClick={() => S.adDismiss(a.id)}>不感兴趣</button>
              </div>
            </div>
          </div>
        )) : <EmptyBox title={S.scopedAds().length ? '广告都被你划走了' : S.scopeLabel() + '暂无广告'} desc={S.scopedAds().length ? '世界清净了' : '该邮箱暂时没有赞助商邮件'} />}
        <div style={{ height: 14 }} />
      </div>
    </>
  )
}

/* ---------- 游戏 ---------- */
export function Games() {
  S.useStore()
  const state = S.getState()
  const bm = state.bestMem[state.filter], br = state.bestReact[state.filter]
  return (
    <>
      <PageNav title="游戏" sub={S.scopeLabel() + ' · 附件里的小世界'} />
      <div className="scroll">
        <button className="game-card" style={{ background: 'linear-gradient(135deg,#07824F,#0B7A7A)', marginTop: 12 }} onClick={S.startMemory}>
          <Icon name="stamp" size={40} className="gicon" />
          <h4>邮票翻翻乐</h4>
          <p>16 张盖着邮戳的卡片，翻开找出 8 对相同的邮票。考验记忆力的时候到了。</p>
          <span className="gplay">{bm ? `本邮箱最佳 ${bm.moves} 次 · ${bm.time} →` : '开始游戏 →'}</span>
        </button>
        <button className="game-card" style={{ background: 'linear-gradient(135deg,#3B5BDB,#6741D9)' }} onClick={() => S.push('reaction')}>
          <Icon name="bolt" size={40} className="gicon" />
          <h4>眼疾手快</h4>
          <p>屏幕变绿的一瞬间立刻点击！测测你的反应速度，和邮件投递比一比谁更快。</p>
          <span className="gplay">{br != null ? `本邮箱最佳 ${br} ms →` : '开始挑战 →'}</span>
        </button>
        <Hint line={`成绩按邮箱分别保存（当前：${S.scopeLabel()}）`} title="游戏成绩"
          full="成绩按邮箱分别保存在本机，切换邮箱即切换纪录，随时可以重开一局。" />
      </div>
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
  const left = S.scopedTodos().filter(t => !t.done).length
  return (
    <>
      <PageNav title="小程序" sub="用完即走 · 待办按邮箱" />
      <div className="scroll">
        <div className="mini-grid">
          <button className="mini-item" onClick={() => S.push('todo')}>
            <span className="micon" style={{ background: 'linear-gradient(135deg,var(--primary),var(--primary-deep))' }}><Icon name="todo" size={22} /></span>
            <div className="mname">邮件待办</div><div className="mdesc">把邮件变成任务 · 按邮箱</div>
          </button>
          <button className="mini-item" onClick={() => S.push('fx')}>
            <span className="micon" style={{ background: 'linear-gradient(135deg,#4C7DFF,#2C5FD9)' }}><Icon name="fx" size={22} /></span>
            <div className="mname">汇率换算</div><div className="mdesc">海淘附件必备 · 通用</div>
          </button>
          <button className="mini-item" onClick={() => S.push('weather')}>
            <span className="micon" style={{ background: 'linear-gradient(135deg,#FFB020,#FF8A3D)', color: '#4A2E00' }}><Icon name="weather" size={22} /></span>
            <div className="mname">今日天气</div><div className="mdesc">决定要不要徒步 · 通用</div>
          </button>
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
const RATES = { USD: 7.12, EUR: 7.78, JPY: 0.047, GBP: 9.05, HKD: 0.91 }
const CUR_NAMES = { USD: '美元', EUR: '欧元', JPY: '日元', GBP: '英镑', HKD: '港币' }
export function Fx() {
  S.useStore()
  const state = S.getState()
  const cur = state.fxSel || 'USD', amt = state.fxAmt ?? 100
  return (
    <>
      <PageNav title="汇率换算" sub="小程序 · 演示汇率 · 全邮箱通用" />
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
export function Weather() {
  return (
    <>
      <PageNav title="今日天气" sub="小程序 · 演示数据 · 全邮箱通用" />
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