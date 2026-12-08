import React from 'react'
import * as S from '../store.js'
import { BrandLogo, Postmark } from '../icons.jsx'
import { confirmDialog } from '../ui.jsx'

export default function Login() {
  // PC 客户端：不给演示数据入口，首启即「起名 → 绑定真实邮箱」
  const pc = typeof window !== 'undefined' && !!window.mailmsg
  if (pc) return (
    <div className="view login" style={{ position: 'absolute', inset: 0 }}>
      <div className="lhero">
        <BrandLogo size={92} />
        <Postmark size={84} />
      </div>
      <h1>邮信</h1>
      <div className="lbrand-en">MAILMESSAGE</div>
      <div className="slogan">每一封邮件，都是一条消息<br />群发邮件，自动成为群聊</div>
      <button className="lbtn primary" onClick={() => S.beginPcSetup()}>开始使用 · 绑定我的邮箱</button>
      <div className="lfoot">真实邮箱 · 邮件经这台设备上的本地服务收发，凭据与正文只存在本机</div>
    </div>
  )
  const live = S.mode() === 'live' // 远程解锁后落到的就是这一屏：live 下别再说「演示」，也不给清空数据的入口
  return (
    <div className="view login" style={{ position: 'absolute', inset: 0 }}>
      <div className="lhero">
        <BrandLogo size={92} />
        <Postmark size={84} />
      </div>
      <h1>邮信</h1>
      <div className="lbrand-en">MAILMESSAGE</div>
      <div className="slogan">每一封邮件，都是一条消息<br />群发邮件，自动成为群聊</div>
      <button className="lbtn primary" onClick={() => S.enterDemo(false)}>{live ? '进入邮箱' : '进入演示'}</button>
      {!live && <button className="lbtn ghost" onClick={async () => {
        if (await confirmDialog({ title: '重新开始？', content: '将清空本机演示数据并恢复初始种子内容。', okText: '清空并进入', danger: true })) S.enterDemo(true)
      }}>重新开始（清空数据）</button>}
      <div className="lfoot">{live ? '真实邮箱 · 邮件经这台设备上的邮件服务收发，正文只存在本机浏览器' : 'H5 演示 · 数据仅保存在本机浏览器'}</div>
    </div>
  )
}
