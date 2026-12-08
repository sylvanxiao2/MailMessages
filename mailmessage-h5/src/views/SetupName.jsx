import React, { useState } from 'react'
import { Input } from 'antd-mobile'
import * as S from '../store.js'
import { BrandLogo } from '../icons.jsx'

/* PC 首启第一步：给自己起个名字。名字会出现在会话列表、「我」页与发信署名里，只存本机 */
const DEFAULT_NAME = '林小邮'
const DEFAULT_SIG = '把每封邮件，都当作一次见面。'
export default function SetupName() {
  const m = S.getState().me
  // 种子默认值只是占位，首启视为未填写，让用户真的起一个名字
  const [name, setName] = useState(m.name === DEFAULT_NAME ? '' : m.name)
  const [sig, setSig] = useState(m.signature === DEFAULT_SIG ? '' : m.signature)
  return (
    <div className="view login" style={{ position: 'absolute', inset: 0 }}>
      <div className="lhero">
        <BrandLogo size={72} />
      </div>
      <h1>先起个名字</h1>
      <div className="lbrand-en">你发出的邮件与「我」页将使用这个名字</div>
      <div className="form-block" style={{ width: '100%', marginTop: 18 }}>
        <div className="form-row"><label>昵称</label><Input className="field" value={name} onChange={setName} maxLength={12} placeholder="怎么称呼你？" /></div>
        <div className="form-row"><label>签名</label><Input className="field" value={sig} onChange={setSig} maxLength={40} placeholder="选填，一句话介绍自己" /></div>
      </div>
      <button className="lbtn primary" onClick={() => S.setupNamed(name, sig)}>下一步 · 绑定我的邮箱</button>
      <div className="lfoot">只保存在这台设备的本机存储 · 之后可随时在「我 · 个人资料」修改</div>
    </div>
  )
}
