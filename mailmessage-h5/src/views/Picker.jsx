import React from 'react'
import { SearchBar } from 'antd-mobile'
import * as S from '../store.js'
import { Icon } from '../icons.jsx'
import { Avatar, Cell, EmptyBox, NavTextBtn, PageNav, SrcTags } from '../ui.jsx'

export default function Picker() {
  S.useStore()
  const { mode, sel, query } = S.ui.picker
  const list = S.savedContacts().filter(c => !query || c.name.includes(query) || c.email.toLowerCase().includes(query.toLowerCase()))
  const rawOk = S.isEmail(query.trim())
  const title = { to: '选择收件人', cc: '选择抄送人', addMember: '添加群成员', newGroup: '发起群发' }[mode]
  const toggle = id => {
    S.ui.picker.sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]
    S.emit()
  }
  const pickRaw = () => {
    const id = S.commitRcpt(query.trim(), S.composeAcct().id)
    if (!id) return
    if (!sel.includes(id)) S.ui.picker.sel.push(id)
    S.ui.picker.query = ''; S.emit()
  }
  return (
    <>
      <PageNav title={title} sub="通讯录跨邮箱通用 · 标签为来源邮箱"
        right={<NavTextBtn onClick={() => S.pickerDone()}>确定({sel.length})</NavTextBtn>} />
      <div style={{ padding: '8px 12px', background: 'var(--surface)', boxShadow: 'var(--shadow-card)' }}>
        <SearchBar placeholder="搜索姓名，或直接输入邮箱地址" value={query} onChange={v => { S.ui.picker.query = v; S.emit() }} />
      </div>
      <div className="scroll">
        {rawOk && (
          <Card0>
            <Cell icon={<Icon name="plus" size={20} />} iconBg="linear-gradient(135deg,var(--primary),var(--primary-deep))" iconColor="var(--on-primary)"
              title={'按地址添加 ' + query.trim()} sub="无需存入通讯录，直接作为收件人" onClick={pickRaw} />
          </Card0>
        )}
        {list.length ? (
          <Card0>
            {list.map(c => (
              <Cell key={c.id} onClick={() => toggle(c.id)}>
                <span className={'pick-circle' + (sel.includes(c.id) ? ' on' : '')}>
                  {sel.includes(c.id) && <Icon name="check" size={12} strokeWidth={3} />}
                </span>
                <Avatar c={c} size={38} />
                <div className="cbody">
                  <div className="ctitle">{c.name} <SrcTags ids={S.accountsOf(c)} /></div>
                  <div className="csub">{c.email}</div>
                </div>
              </Cell>
            ))}
          </Card0>
        ) : !rawOk && <EmptyBox title="没有匹配的联系人" desc="在上方输入完整邮箱地址即可直接添加" />}
      </div>
    </>
  )
}
function Card0({ children }) { return <div className="mm-card" style={{ marginTop: 10 }}>{children}</div> }