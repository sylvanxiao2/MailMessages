import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  AD_TAG, localAds, remoteAds, report, mapRemoteAd, mapJdGoods, extractJdList,
  localGames, remoteGames, mapRemoteGame, mapItchRssFields, parseGameScore,
  localMinis, remoteMinis, mapRemoteMini, isWeChat, weappUsable, weappPath, weappTemplate,
} from './adapters.js'

test('本地 provider 契约与 demo 文案锁死（改一处即回归）', () => {
  const state = { ads: [{ id: 'ad1' }, { id: 'ad2' }] }
  assert.deepEqual(localAds.list({ state, scoped: [state.ads[0]], remote: [] }), [{ id: 'ad1' }]) // 本地按邮箱范围过滤
  assert.deepEqual(localGames.list().map(g => [g.kind, g.play, g.title, g.cta]), [
    ['local', 'memory', '邮票翻翻乐', '开始游戏 →'],
    ['local', 'reaction', '眼疾手快', '开始挑战 →'],
  ])
  assert.equal(localGames.list()[0].desc, '16 张盖着邮戳的卡片，翻开找出 8 对相同的邮票。考验记忆力的时候到了。')
  assert.deepEqual(localMinis.list().map(m => [m.kind, m.view, m.title, m.desc]), [
    ['internal', 'todo', '邮件待办', '把邮件变成任务 · 按邮箱'],
    ['internal', 'fx', '汇率换算', '海淘附件必备 · 通用'],
    ['internal', 'weather', '今日天气', '决定要不要徒步 · 通用'],
  ])
  assert.deepEqual(localMinis.list().map(m => m.color), ['var(--on-primary)', null, '#4A2E00']) // fx 无 color → 内联样式只有 background
  // 本地不联网、不上报
  assert.equal(localAds.report('impression', { id: 'ad1' }), undefined)
  assert.equal(localAds.dismiss({ id: 'ad1' }), undefined)
})

test('远端 provider 读已映射数组，本地 provider 不读它', () => {
  const remote = [mapRemoteAd({ pid: 'p1', title: 'T', desc: 'D' })]
  const ctx = { state: { ads: [{ id: 'ad1' }] }, scoped: [], remote }
  assert.deepEqual(remoteAds({}).list(ctx), remote)
  assert.equal(remoteAds({ label: '联盟 A' }).label, '联盟 A')
  assert.equal(remoteAds({}).label, '第三方广告')
  assert.deepEqual(remoteGames({}).list({ state: {}, remote: ['g'] }), ['g'])
  assert.deepEqual(remoteMinis({}).list({ state: {}, remote: ['m'] }), ['m'])
})

test('mapRemoteAd：字段补齐、缺字段丢弃、landing 透传', () => {
  assert.equal(mapRemoteAd(null), null)
  assert.equal(mapRemoteAd({ title: '只有标题' }), null)
  assert.equal(mapRemoteAd({ desc: '只有描述' }), null)
  const a = mapRemoteAd({ pid: 'p@1', title: '限时', desc: '五折', source: '联盟A' })
  assert.equal(a.id, 'r-p@1')
  assert.equal(a.account, null) // 远端素材不归属任何邮箱 → SrcTags 不渲染来源标签
  assert.equal(a.brand, '联盟A')
  assert.equal(a.cta, '查看详情')
  assert.equal(a.detail, '五折')
  assert.equal(a.landing, '')
  assert.ok(!('tag' in a)) // 合规标识由渲染层固定，素材字段无法覆盖
  assert.equal(AD_TAG, '广告')
  const b = mapRemoteAd({ id: 7, title: 'x', desc: 'y', clickUrl: 'https://ad.example/l', button: '去买', color: '#FF0000' })
  assert.equal(b.id, 'r-7')
  assert.equal(b.landing, 'https://ad.example/l')
  assert.equal(b.cta, '去买')
  assert.match(b.grad, /#FF0000/)
})

test('mapRemoteGame：仅接受 https 嵌入地址', () => {
  assert.equal(mapRemoteGame({ title: 'T', url: 'http://g.example/a' }), null)
  assert.equal(mapRemoteGame({ title: 'T', url: 'javascript:alert(1)' }), null)
  assert.equal(mapRemoteGame({ url: 'https://g.example/a' }), null)
  const g = mapRemoteGame({ id: 'a', title: 'T', url: 'https://g.example/a', desc: 'D' })
  assert.equal(g.kind, 'embed')
  assert.equal(g.id, 'g-a')
  assert.equal(g.best, 'score')
})

test('mapRemoteGame：page=true 输出浏览器打开型，允许 http；脏 url 丢弃', () => {
  const l = mapRemoteGame({ id: 'p', title: '商店页', url: 'http://s.example/g', page: true, desc: 'D' })
  assert.equal(l.kind, 'link')
  assert.equal(l.cta, '在浏览器打开 →')
  assert.ok(!('best' in l)) // 页面型不参与成绩体系
  assert.equal(mapRemoteGame({ title: 'X', url: 'javascript:alert(1)', page: true }), null)
  assert.equal(mapRemoteGame({ title: 'X', url: '', page: true }), null)
  assert.equal(mapRemoteGame({ title: 'X', kind: 'link', url: 'https://ok.example' }).kind, 'link') // 平台自带 kind=link 也认
})

test('mapItchRssFields：RSS 字段归一为页面型，剥标签/剥 HTML/逐条丢弃', () => {
  assert.equal(mapItchRssFields(null), null)
  assert.equal(mapItchRssFields({ plainTitle: '无链接' }), null)
  assert.equal(mapItchRssFields({ plainTitle: '脏链', link: 'javascript:alert(1)' }), null)
  const g = mapItchRssFields({
    plainTitle: '异星农场 [DEMO] [Free] [Windows]',
    imageurl: 'https://img.itch.zone/aW1hLnBuZw==/315x250%23c/x.png',
    link: 'https://foo.itch.io/farm',
    description: '<p>种田模拟 <b>好玩</b></p>',
  })
  assert.equal(g.kind, 'link')
  assert.equal(g.title, '异星农场', '方括号标签全部剥掉')
  assert.equal(g.icon, 'https://img.itch.zone/aW1hLnBuZw==/315x250%23c/x.png')
  assert.equal(g.desc, '种田模拟 好玩', '描述剥 HTML 并压空白')
})

test('parseGameScore：只认本协议的回传，脏数据一律忽略', () => {
  assert.equal(parseGameScore(null), null)
  assert.equal(parseGameScore({ source: 'other', score: 10 }), null)
  assert.equal(parseGameScore({ source: 'mailgame', score: 'abc' }), null)
  assert.equal(parseGameScore({ source: 'mailgame', score: Infinity }), null)
  assert.deepEqual(parseGameScore({ source: 'mailgame', game: 'g-a', score: '120' }), { game: 'g-a', score: 120 })
  assert.equal(parseGameScore({ source: 'mailgame', game: 'g-b', score: 1 }, 'g-a'), null) // 指定游戏时不匹配即丢
})

test('mapRemoteMini：必须有 AppID，path 补 .html', () => {
assert.equal(mapRemoteMini({ title: 'T' }), null)
assert.equal(mapRemoteMini({ appId: 'wx1' }), null)
const m = mapRemoteMini({ appId: 'wx1', title: 'T', page: 'pages/index/index' })
assert.equal(m.kind, 'weapp')
assert.equal(m.id, 'w-wx1')
assert.equal(weappPath(m), 'pages/index/index.html')
assert.equal(weappPath({ page: 'pages/a.html' }), 'pages/a.html')
assert.equal(weappPath({ page: '' }), '')
assert.match(m.hint, /微信/)
})

test('mapJdGoods：宽容字段提取，佣金小数/百分比归一，缺标题丢弃', () => {
assert.equal(mapJdGoods(null), null)
assert.equal(mapJdGoods({ skuName: '', price: 9.9 }), null)
const a = mapJdGoods({ goodsName: '无线耳机', skuId: '1001', shopName: '自营', commissionInfo: { shareRatio: 0.052 }, price: 199, clickURL: 'https://item.jd.com/1001.html' })
assert.equal(a.title, '无线耳机')
assert.equal(a.desc, '自营 · 佣金 5.2% · ¥199')
assert.equal(a.landing, 'https://item.jd.com/1001.html')
assert.equal(a.id, 'jd-1001')
const b = mapJdGoods({ name: ' Percent果 ', shareRatio: 8, jdPrice: '39.9' }) // 顶层比例字段、百分比数值
assert.equal(b.desc, '佣金 8% · ¥39.9')
assert.equal(b.brand, '京东')
})

test('extractJdList：兼容 resultJson.data.list / list / result.list', () => {
assert.deepEqual(extractJdList(null), [])
assert.deepEqual(extractJdList({ resultJson: { data: { list: [1, 2] } } }), [1, 2])
assert.deepEqual(extractJdList({ list: [3] }), [3])
assert.deepEqual(extractJdList({ result: { list: [4] } }), [4])
assert.deepEqual(extractJdList({ data: {} }), [])
})

test('微信开放标签可用性判定', () => {
  assert.equal(isWeChat('Mozilla/5.0 (iPhone) MicroMessenger/8.0.30'), true)
  assert.equal(isWeChat('Mozilla/5.0 (iPhone) Safari/604'), false)
  assert.equal(isWeChat(undefined), false)
  assert.equal(weappUsable({ ready: true, appId: 'wx1' }), true)
  assert.equal(weappUsable({ ready: true }), false) // 无 appId 不渲染开放标签
  assert.equal(weappUsable(null), false)
})

test('weappTemplate：素材字段进模板前转义（拼 HTML，不转义即 XSS）', () => {
  const html = weappTemplate({ title: '</div><img src=x onerror=alert(1)>', desc: '"a" & b' })
  assert.ok(!html.includes('<img src=x'))
  assert.ok(html.includes('&lt;/div&gt;&lt;img'))
  assert.ok(html.includes('&quot;a&quot; &amp; b'))
  assert.equal((html.match(/<div/g) || []).length, 3) // style 注释里的类名不产生标签：容器 + 两行文案
})

test('report：无上报地址不发请求；有地址带事件与代码位；异常吞掉', async () => {
  const calls = []
  globalThis.fetch = async u => { calls.push(u); return { ok: true } }
  report('impression', { pid: 'p1' }, {})
  assert.deepEqual(calls, [])
  report('click', { pid: 'p/1' }, { reportUrl: 'https://r.example/gif' })
  assert.deepEqual(calls, ['https://r.example/gif?e=click&pid=p%2F1'])
  report('dislike', { pid: '' }, { reportUrl: 'https://r.example/gif' }) // 无代码位无法计费归因
  assert.equal(calls.length, 1)
  globalThis.fetch = async () => { throw new Error('offline') }
  assert.doesNotThrow(() => report('click', { pid: 'p1' }, { reportUrl: 'https://r.example/gif' })) // 广告失败不得影响读信
})
