import React from 'react'
import * as S from '../store.js'
import { BrandLogo, Postmark } from '../icons.jsx'
import { confirmDialog } from '../ui.jsx'

export default function Login() {
  return (
    <div className="view login" style={{ position: 'absolute', inset: 0 }}>
      <div className="lhero">
        <BrandLogo size={92} />
        <Postmark size={84} />
      </div>
      <h1>邮信</h1>
      <div className="lbrand-en">MAILMESSAGE</div>
      <div className="slogan">每一封邮件，都是一条消息<br />群发邮件，自动成为群聊</div>
      <button className="lbtn primary" onClick={() => S.enterDemo(false)}>进入演示</button>
      <button className="lbtn ghost" onClick={async () => {
        if (await confirmDialog({ title: '重新开始？', content: '将清空本机演示数据并恢复初始种子内容。', okText: '清空并进入', danger: true })) S.enterDemo(true)
      }}>重新开始（清空数据）</button>
      <div className="lfoot">H5 演示 · 数据仅保存在本机浏览器</div>
    </div>
  )
}