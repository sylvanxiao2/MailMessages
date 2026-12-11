import React, { useEffect, useState } from 'react'
import * as S from './store.js'
import { Icon } from './icons.jsx'
import { ToastHost } from './ui.jsx'
import Login from './views/Login.jsx'
import SetupName from './views/SetupName.jsx'
import Main from './views/Main.jsx'
import Chat from './views/Chat.jsx'
import Compose from './views/Compose.jsx'
import Picker from './views/Picker.jsx'
import ChatInfo from './views/ChatInfo.jsx'
import { ContactDetail, Strangers, Groups, Tags } from './views/ContactsViews.jsx'
import { Rss, Feed, Article, Ads, Games, Memory, Reaction, GameFrame, Minis, Todo, Fx, Weather, Adapters, Files } from './views/DiscoverViews.jsx'
import { Profile, EditProfile, Accounts, AddAccount, BindLive, HelpAuthCode, Settings, Signature, About, Trash, Snoozed, Weekly, AiDigest, OpenSource, ConnectPC } from './views/MeViews.jsx'
import { GateLogin, RemoteAccess } from './views/Remote.jsx'
import { isGated } from './gate.js'

const VIEWS = {
  login: Login, setupName: SetupName, main: Main, chat: Chat, compose: Compose, picker: Picker, chatInfo: ChatInfo,
  contactDetail: ContactDetail, newFriends: Strangers, groups: Groups, tags: Tags,
  rss: Rss, feed: Feed, article: Article, ads: Ads, games: Games, memory: Memory, reaction: Reaction, game: GameFrame,
  minis: Minis, todo: Todo, fx: Fx, weather: Weather, adapters: Adapters, files: Files,
  profile: Profile, editProfile: EditProfile, accounts: Accounts, addAccount: AddAccount, bindLive: BindLive,
  settings: Settings, signature: Signature, about: About, remoteAccess: RemoteAccess, trash: Trash,
  helpAuthCode: HelpAuthCode, snoozed: Snoozed, weekly: Weekly, aiDigest: AiDigest, openSource: OpenSource,
  connectPc: ConnectPC,
}

function StatusBar() {
  const [time, setTime] = useState(() => S.fmtClock(Date.now()))
  useEffect(() => { const t = setInterval(() => setTime(S.fmtClock(Date.now())), 20000); return () => clearInterval(t) }, [])
  return (
    <div className="statusbar">
      <span>{time}</span>
      <span className="sicons">
        <svg width="16" height="11" viewBox="0 0 16 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="1" /><rect x="4.5" y="5" width="3" height="6" rx="1" /><rect x="9" y="2.5" width="3" height="8.5" rx="1" /><rect x="13.5" y="0" width="3" height="11" rx="1" opacity=".35" /></svg>
        <svg width="15" height="11" viewBox="0 0 15 11" fill="currentColor"><path d="M7.5 9.2 9.6 11a13 13 0 0 0-4.2 0zM3.4 6.4a7 7 0 0 1 8.2 0l-1.5 1.7a4.8 4.8 0 0 0-5.2 0zM.5 3.3a11 11 0 0 1 14 0l-1.5 1.7a8.8 8.8 0 0 0-11 0z" /></svg>
        <svg width="23" height="11" viewBox="0 0 23 11"><rect x=".5" y=".5" width="19" height="10" rx="3" fill="none" stroke="currentColor" opacity=".4" /><rect x="2" y="2" width="13" height="7" rx="1.6" fill="currentColor" /><rect x="20.5" y="3.5" width="2" height="4" rx="1" fill="currentColor" opacity=".4" /></svg>
      </span>
    </div>
  )
}

function SideCaption() {
  return (
    <aside className="side-caption">
      <div className="brand">
        <div className="logo"><Icon name="mail" size={26} /></div>
        <h1>邮信<small>MAILMESSAGE H5</small></h1>
      </div>
      <p>一个「以邮件为消息」的微信：每封邮件就是一条聊天气泡，群发邮件自动成为群聊。右侧手机内是可完整操作的 H5 应用（React + Ant Design Mobile）。</p>
      <ul>
        <li><b>邮箱切换</b> · 顶部标题下拉，邮件 / 通讯录 / 发现同步</li>
        <li><b>邮件</b> · 会话列表 / 写信 / 群发 / 邮件详情</li>
        <li><b>通讯录</b> · 来源标签 / 陌生发件人 / 群聊 / 标签</li>
        <li><b>发现</b> · RSS 订阅 / 广告 / 游戏 / 小程序</li>
        <li><b>我</b> · 个人资料 / 绑定邮箱 / 设置</li>
        <li><b>三种外观</b> · 纸感浅色 / 深色玻璃 / 清新渐变，设置中随时切换</li>
      </ul>
      <div className="tip">试试：点顶部「邮件 ⌄」下拉切换到 QQ 邮箱，会话、通讯录与发现页会同步过滤；右上角「＋」写一封多收件人邮件会自动变成群聊；会话右侧「⋯」可置顶、免打扰、清空或删除（可撤销）。</div>
    </aside>
  )
}

function AppShell({ v, View, dir }) {
  return (
    <div key={S.ui.stack.length + ':' + v.name + ':' + (v.params.id || v.params.tab || '')}
      className={'view ' + (dir === 'push' ? 'view-push' : dir === 'pop' ? 'view-pop' : '')}>
      <View params={v.params} />
    </div>
  )
}

// PC 客户端壳（window.mailmsg 存在）且窗口够宽：标记 body.pc 让样式去手机框；宽屏时主界面与聊天双栏
function usePcDesktop() {
  const test = () => typeof window !== 'undefined' && !!window.mailmsg && window.innerWidth >= 960
  const [split, setSplit] = useState(test)
  useEffect(() => {
    document.body.classList.toggle('pc', !!window.mailmsg)
    const onResize = () => setSplit(test())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return split
}

// 延后会话到点自动回来；新信提前恢复在 live 的 alertIncoming / demo 的模拟来信里做
function useSnoozeRelease() {
useEffect(() => {
const release = () => {
const woke = S.releaseDueSnoozed()
if (!woke.length) return
S.toast(`📬 ${woke.length} 个延后的会话回来了`)
woke.forEach(t => S.systemNotify({ title: '稍后处理 · 已到期', body: `「${S.threadName(t)}」回到邮件列表`, threadId: t.id }))
}
release() // 冷启动先扫一次
const t = setInterval(release, 30000)
return () => clearInterval(t)
}, [])
}

// 周报：跨周且没发过就发；错过时间（应用关着）下次启动/周期检查时补
function useWeeklyReport() {
useEffect(() => {
const tick = () => S.runWeeklyReport()
tick()
const t = setInterval(tick, 10 * 60 * 1000)
return () => clearInterval(t)
}, [])
}

export default function App() {
  S.useStore()
  const state = S.getState()
  const v = S.topView()
  const stack = S.ui.stack
  const View = VIEWS[v.name] || Login
  const dir = S.ui.navDir
  const pcSplit = usePcDesktop()
  const under = stack.length >= 2 ? stack[stack.length - 2] : null
  // 远程门禁整屏接管：口令没输对之前，业务视图一个都不渲染（连挂载带来的请求都不发）
  const gated = S.mode() === 'live' && isGated(S.ui.gate)
  useSnoozeRelease()
  useWeeklyReport()
  const split = pcSplit && v.name === 'chat' && under && under.name === 'main'
  const renderView = view => {
    const V = VIEWS[view.name] || Login
    return <div className="view"><V params={view.params} /></div>
  }
  return (
    <>
      <div className="ambient" />
      <div className="stage">
        <SideCaption />
        <div className="phone" style={{ '--msg-font': (13.5 + state.settings.font * 1.5) + 'px' }}>
          <StatusBar />
          <div className="app-root" ref={el => { S.ui.overlayRoot = el }}>
            {gated ? <GateLogin /> : split ? (
              <div className="split">
                <div className="pane-list">{renderView(under)}</div>
                <div className="pane-chat">{renderView(v)}</div>
              </div>
            ) : <AppShell v={v} View={View} dir={dir} />}
            <ToastHost />
          </div>
        </div>
      </div>
    </>
  )
}