import { useSyncExternalStore } from 'react'
import { req, events, getMode, setMode, getToken, setToken, fetchAttachment, onGate } from './api.js'
import { GATE, gateStateOf, isGated } from './gate.js'
import { PERM, createInboundTracker, permState, planOf, shouldAlert } from './notify.js'
import { hydrate, keepLocalOnly, mergeOlderThreads, threadIdOfHit, refsOfThread, deleteNote, folderLabel } from './live-adapter.js'
import { replyRecipients } from './reply.js'
import {
  localAds, remoteAds, localGames, remoteGames, localMinis, remoteMinis,
  mapRemoteAd, mapJdGoods, extractJdList, mapRemoteGame, mapItchRssItem, mapRemoteMini, parseGameScore, isWeChat, weappUsable,
} from './adapters.js'

/* ================= 工具 ================= */
export const uid = () => Math.random().toString(36).slice(2, 10)
export const now = () => Date.now()
export const MIN = 6e4, HOUR = 36e5, DAY = 864e5
export const AV_COLORS = ['#0A8F5B', '#4C7DFF', '#E08900', '#8B5CF6', '#0EA5A5', '#D9534F', '#2C7BE5', '#C2571B', '#5B8C2A', '#B04A98']
export const THEMES = [
  { key: 'paper', name: '纸感浅色', desc: '邮政绿 × 邮票琥珀 · 温暖纸面' },
  { key: 'night', name: '深色玻璃', desc: '夜邮 · 墨绿玻璃与霓虹点缀' },
  { key: 'candy', name: '清新渐变', desc: '社交感 · 明亮渐变与大圆角' },
]
/* 内置 AI 模型预设（OpenAI Chat Completions 兼容；密钥只存本机，由用户在对应平台注册获取） */
export const AI_PROVIDERS = [
  { key: 'agnes', label: 'Agnes 3.0 Flash · agnes-3.0-flash', endpoint: 'https://api.agnes-ai.com/v1/chat/completions', model: 'agnes-3.0-flash', note: '爱思科技自研模型，注册即用：platform.agnes-ai.com' },
  { key: 'deepseek', label: 'DeepSeek · deepseek-chat', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', note: '深度求索：platform.deepseek.com' },
]
/** 当前配置命中哪个预设（endpoint+model 完全一致才算；手改过即视为自定义） */
export function aiProviderKey(ai) {
  const a = ai || state.settings.ai || {}
  return AI_PROVIDERS.find(p => p.endpoint === a.endpoint && p.model === a.model)?.key || 'custom'
}
export function fmtClock(ts) { const d = new Date(ts); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
export function fmtList(ts) {
  const d = new Date(ts), t = new Date(), diff = t - d
  if (d.toDateString() === t.toDateString()) return fmtClock(ts)
  const y = new Date(t - DAY); if (d.toDateString() === y.toDateString()) return '昨天'
  if (diff < 7 * DAY) return '周' + '日一二三四五六'[d.getDay()]
  return `${d.getMonth() + 1}/${d.getDate()}`
}
export function fmtFull(ts) { const d = new Date(ts); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${fmtClock(ts)}` }
/** 「多久以前」：入参是毫秒差值（不是时间戳）。用于同步时间与文章发布时间的相对展示 */
export function fmtAgo(ms) {
const m = Math.max(0, Number(ms) || 0)
if (m < 60e3) return '刚刚'
if (m < 3600e3) return `${Math.floor(m / 60e3)} 分钟前`
if (m < 86400e3) return `${Math.floor(m / 3600e3)} 小时前`
if (m < 7 * 86400e3) return `${Math.floor(m / 86400e3)} 天前`
if (m < 30 * 86400e3) return `${Math.floor(m / (7 * 86400e3))} 周前`
return `${Math.floor(m / (30 * 86400e3))} 个月前`
}
export function fmtDiv(ts) { const d = new Date(ts); return d.toDateString() === new Date().toDateString() ? fmtClock(ts) : fmtList(ts) + ' ' + fmtClock(ts) }
// 与 server/mapper.mjs 同口径（收信侧的附件体积由服务端格式化，发信侧选文件要在本地显示，两处必须长得一样）
export function fmtSize(b) {
  const n = Number(b)
  if (!Number.isFinite(n) || n <= 0) return ''
  return n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`
}
export function pinyinGroup(name) {
  const map = { '周': 'Z', '苏': 'S', '陈': 'C', '林': 'L', '何': 'H', '顾': 'G', '老': 'L', '秦': 'Q', '阿': 'A', '方': 'F', '唐': 'T', '韩': 'H', '邮': 'Y' }
  return map[name[0]] || '#'
}
export const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

/* ================= 种子数据（与 legacy 原型一致） ================= */
function seed() {
  const T = now()
  const contacts = [
    { id: 'c1', name: '周砚', email: 'zhouyan@163.com', color: AV_COLORS[0], tag: '同事', star: false, note: '产品组 · 版本负责人' },
    { id: 'c2', name: '苏晚', email: 'suwan@qq.com', color: AV_COLORS[3], tag: '朋友', star: true, note: '大学室友' },
    { id: 'c3', name: '陈默', email: 'chenmo@gmail.com', color: AV_COLORS[1], tag: '同事', star: false, note: '后端工程师' },
    { id: 'c4', name: '林之夏', email: 'linzhixia@outlook.com', color: AV_COLORS[4], tag: '朋友', star: false, note: '' },
    { id: 'c5', name: '何远', email: 'heyuan@126.com', color: AV_COLORS[6], tag: '同事', star: false, note: '测试组' },
    { id: 'c6', name: '顾青', email: 'guqing@qq.com', color: AV_COLORS[9], tag: '朋友', star: false, note: '徒步群群主' },
    { id: 'c7', name: '老白', email: 'laobai@163.com', color: AV_COLORS[7], tag: '朋友', star: true, note: '摄影搭子' },
    { id: 'c8', name: '秦悦', email: 'qinyue@gmail.com', color: AV_COLORS[2], tag: '同事', star: false, note: 'UI 设计' },
    { id: 'c9', name: '阿岚', email: 'alan@foxmail.com', color: AV_COLORS[8], tag: '朋友', star: false, note: '' },
    { id: 'c10', name: '方知远', email: 'fangzy@139.com', color: AV_COLORS[5], tag: '同事', star: false, note: '财务对接' },
  ]
  contacts.forEach(c => c.saved = true)
  contacts.push(
    { id: 'c11', name: '唐小棠', email: 'tangxt@qq.com', color: AV_COLORS[2], tag: '', star: false, note: '', saved: false },
    { id: 'c12', name: '韩江雪', email: 'hanjx@163.com', color: AV_COLORS[1], tag: '', star: false, note: '', saved: false },
  )
  const M = (from, subject, body, ago, att) => ({ id: uid(), from, subject, body, ts: T - ago, attachments: att || [] })
  const threads = [
    { id: 't2', type: 'group', name: '产品冲刺小组', members: ['c1', 'c3', 'c5', 'c8'], pinned: true, muted: false, unread: 5, draft: '', messages: [
      M('c1', '上线前检查清单（最终版）', '各位，这是上线前的最后检查清单：\n1. 邮件推送延迟压测报告\n2. 群发会话的成员上限验证\n3. 附件预览兼容性\n请今天 18:00 前回复确认各自负责项。', 5 * HOUR, [{ name: '上线检查清单v3.xlsx', size: '86 KB' }]),
      M('me', 'Re: 上线前检查清单（最终版）', '收到。推送压测我这边已完成，P99 延迟 1.2s，报告稍后同步到附件。', 4.6 * HOUR),
      M('c3', 'Re: 上线前检查清单（最终版）', '接口侧全部通过。群发上限建议先按 200 人灰度，超出的走分批投递。', 3.8 * HOUR),
      M('c8', 'Re: 上线前检查清单（最终版）', '设计走查完成，深色模式下气泡对比度已修复，截图见附件。', 2.5 * HOUR, [{ name: '深色模式走查截图.zip', size: '2.4 MB' }]),
      M('c5', 'Re: 上线前检查清单（最终版）', '测试组回归完毕，剩余 2 个低优先级缺陷不阻塞上线。明早可以发版。', 40 * MIN),
    ] },
    { id: 't1', type: 'single', peer: 'c1', pinned: false, muted: false, unread: 2, draft: '', messages: [
      M('c1', 'Q4 版本排期确认', '小邮，Q4 的排期表我更新了一版：邮件会话化改造放在 10 月，群发群聊化放在 11 月。你看下有没有冲突。', 26 * HOUR, [{ name: 'Q4排期表.pdf', size: '312 KB' }]),
      M('me', 'Re: Q4 版本排期确认', '看过了，10 月没问题。11 月建议避开大促封网期，往后挪一周更稳。', 25 * HOUR),
      M('c1', 'Re: Q4 版本排期确认', '有道理，那就定在 11 月第三周。我稍后把里程碑邮件发出来。', 3 * HOUR),
      M('c1', '里程碑邮件（已定稿）', '排期已按讨论调整，里程碑如下：\n· 10/24 会话化改造提测\n· 11/20 群聊化灰度\n· 12/05 全量发布\n无异议的话我就抄送全组了。', 2 * HOUR),
    ] },
    { id: 't3', type: 'single', peer: 'c2', pinned: false, muted: false, unread: 0, draft: '', messages: [
      M('c2', '周末去爬山吗？', '周六天气预报是大晴天！想去西径山看红叶，早上 8 点出发，中午山顶野餐。你来不来？', 2 * DAY),
      M('me', 'Re: 周末去爬山吗？', '来！我带相机和手冲壶，山顶喝咖啡看红叶，想想就舒服。', 2 * DAY - 2 * HOUR),
      M('c2', 'Re: 周末去爬山吗？', '完美～那我负责三明治和水果。对了，把老白也叫上？他上次说想拍延时。', 1.8 * DAY),
      M('me', 'Re: 周末去爬山吗？', '叫上了，他秒回。周六见！', 1.7 * DAY),
    ] },
    { id: 't4', type: 'group', name: '周末徒步群', members: ['c2', 'c4', 'c6', 'c9'], pinned: false, muted: true, unread: 3, draft: '', messages: [
      M('c6', '西径山徒步 · 集合通知', '本周六西径山徒步：8:00 地铁 3 号线西径山站 B 口集合，全程约 12km，爬升 600m，请穿防滑鞋。', 3 * DAY),
      M('c4', 'Re: 西径山徒步 · 集合通知', '收到！我带急救包和驱蚊液。', 3 * DAY - 3 * HOUR),
      M('c9', '装备清单最终版', '最终装备清单：登山杖、2L 水、能量胶、雨衣（山区天气多变）、头灯。缺的赶紧补。', 9 * HOUR, [{ name: '徒步装备清单.pdf', size: '158 KB' }]),
      M('c6', 'Re: 装备清单最终版', '补充：山顶风大，带件抓绒。周六见各位！', 7 * HOUR),
    ] },
    { id: 't6', type: 'single', peer: 'c7', pinned: false, muted: false, unread: 1, draft: '', messages: [
      M('me', '上次说的相机镜头', '老白，你上次推荐的那颗 35mm 定焦，双十一值得入吗？主要想拍红叶和人像。', 4 * DAY),
      M('c7', 'Re: 上次说的相机镜头', '值得。这颗头锐度够、色彩油润，拍红叶一绝。我找到一家店预售便宜 400，链接发你邮箱了。', 5 * HOUR),
    ] },
    { id: 't5', type: 'single', peer: 'c3', pinned: false, muted: false, unread: 0, draft: '', messages: [
      M('c3', '接口文档 v2.3 已更新', '群发邮件转群聊的接口文档更新到 v2.3：新增成员同步回调、投递状态回执两个章节，麻烦前端同学过目。', 6 * DAY, [{ name: 'API文档v2.3.pdf', size: '1.1 MB' }]),
      M('me', 'Re: 接口文档 v2.3 已更新', '看完了，回执字段够用。有一个小问题：分批投递的批次号在哪返回？', 5.8 * DAY),
      M('c3', 'Re: 接口文档 v2.3 已更新', '在响应头 X-Batch-Id 里，文档 4.2 节有写，我加个示例。', 5.5 * DAY),
    ] },
    { id: 't7', type: 'single', peer: 'c10', pinned: false, muted: false, unread: 0, draft: '', messages: [
      M('c10', '发票已寄出', '上月团建发票已开好转寄给你，顺丰单号 SF1398202611，预计明天到。', 8 * DAY),
      M('me', 'Re: 发票已寄出', '收到，谢谢方老师！', 7.9 * DAY),
    ] },
    { id: 't8', type: 'single', peer: 'c4', pinned: false, muted: false, unread: 0, draft: '', messages: [
      M('c4', '生日快乐！🎂', '小邮生日快乐！礼物已经寄出去了，是你念叨好久的那套邮票册，注意查收～', 12 * DAY),
      M('me', 'Re: 生日快乐！🎂', '啊啊啊太懂我了！等不及要拆，爱你！', 12 * DAY - 1 * HOUR),
    ] },
    { id: 't9', type: 'single', peer: 'c11', pinned: false, muted: false, unread: 1, draft: '', messages: [
      M('c11', '图标源文件已发你', '小邮你好，我是设计组的唐小棠。你要的会话气泡图标源文件在附件里，Sketch 和 Figma 双格式，有问题随时邮件我。', 4 * HOUR, [{ name: '邮信图标源文件.zip', size: '5.8 MB' }]),
    ] },
    { id: 't10', type: 'single', peer: 'c12', pinned: false, muted: false, unread: 1, draft: '', messages: [
      M('c12', '想请教西径山路线', '你好，我是徒步群里的韩江雪。看你在群里分享过西径山的轨迹，想请教下北坡线路的难度，方便的话回我一下～', 1 * DAY),
    ] },
  ]
  const acctMap = { t1: 'a1', t2: 'a1', t3: 'a2', t4: 'a2', t5: 'a3', t6: 'a2', t7: 'a1', t8: 'a3', t9: 'a2', t10: 'a1' }
  threads.forEach(t => { t.account = acctMap[t.id] || 'a1'; t.messages.forEach(m => m.account = t.account) })
  return {
    v: 1,
    me: { name: '林小邮', mailId: 'youxin_2026', signature: '把每封邮件，都当作一次见面。', avatarColor: AV_COLORS[0], avatarEmoji: '📮' },
    accounts: [
      { id: 'a1', email: 'linxiaoyou@163.com', provider: '网易邮箱', color: '#D9534F', primary: true },
      { id: 'a2', email: 'linxiaoyou@qq.com', provider: 'QQ邮箱', color: '#4C7DFF', primary: false },
      { id: 'a3', email: 'xiaoyou.lin@gmail.com', provider: 'Gmail', color: '#0EA5A5', primary: false },
    ],
    contacts, threads,
    ignored: [],
    filter: 'all',
    feeds: [
      { id: 'f1', account: 'a1', name: '少数派', icon: '少', color: '#D71920', desc: '高效工作，品质生活', articles: [
        { id: 'fa1', title: '把邮箱当聊天软件用，是一种怎样的体验？', summary: '邮件的仪式感与即时通讯的轻快，能否兼得？本文介绍一种「邮件即消息」的新范式。', time: 2 * HOUR, read: false, body: ['邮件诞生于 1971 年，比即时通讯早了二十多年。它庄重、完整、可追溯，却也因为「写信—等待—回信」的节奏，被很多人贴上了「慢」的标签。', '但如果把每封邮件渲染成一条聊天气泡，把群发自动折叠成一个群聊会话，邮件的「慢」就被重新定义了：你依然拥有完整的主题、正文与附件结构，却获得了微信式的浏览与回复体验。', '这正是「邮信」想做的事——不改变邮件协议本身，只改变它被阅读和回复的方式。主题成为气泡的标题，抄送成为群成员，Re: 成为引用回复。熟悉的一切都在，只是换了一副更轻盈的面孔。'] },
        { id: 'fa2', title: '本周看什么：5 部关于「书信」的电影', summary: '从《查令十字街 84 号》到《情书》，书信始终是电影里最动人的道具。', time: 1 * DAY, read: false, body: ['书信是电影里最古老的「即时通讯」。一封信的抵达，往往意味着一段关系的转折。', '《查令十字街 84 号》里，纽约女作家与伦敦书店老板通信二十年，纸页间的克制与深情，比任何见面都动人。', '《情书》则用一封寄往天国的信，串起两段被时间掩埋的青春。本周片单，适合配一杯热茶慢慢看。'] },
        { id: 'fa3', title: '派评 | 近期值得关注的 6 款 App', summary: '本周新品速递：一款邮件客户端、两款笔记工具，以及三个有趣的小玩具。', time: 3 * DAY, read: true, body: ['本周最值得关注的是一款主打「会话化邮箱」的客户端，它把邮件列表改造成了聊天界面，群发邮件自动聚合为群组。', '笔记工具方面，两款新品分别主打双向链接与手写识别，各有拥趸。', '小玩具部分则有一个把 RSS 订阅变成「朋友圈」的阅读器，思路清奇，值得一试。'] },
      ] },
      { id: 'f2', account: 'a2', name: '阮一峰的网络日志', icon: '阮', color: '#4C7DFF', desc: '科技爱好者周刊', articles: [
        { id: 'fb1', title: '科技爱好者周刊（第 322 期）：邮件的复兴', summary: '为什么越来越多年轻人重新开始写邮件？本期聊聊邮件文化的回潮。', time: 6 * HOUR, read: false, body: ['本期周刊的封面话题是「邮件的复兴」。一个有趣的现象：在即时通讯高度发达的今天， newsletters（邮件通讯）的订阅量反而连年上涨。', '原因并不复杂：邮件是一种「不被算法打扰」的订阅方式。没有推荐流，没有热搜，只有你主动选择的内容，安静地躺在收件箱里。', '工具部分推荐了一个开源的 RSS 转邮件服务，可以把任意订阅源变成每周一封的摘要邮件——这恰好也是「邮信」发现页 RSS 功能的灵感来源之一。'] },
        { id: 'fb2', title: '科技爱好者周刊（第 321 期）：群聊的边界', summary: '一个群到底应该有多少人？ Dunbar 数字在即时通讯时代还成立吗？', time: 7 * DAY, read: true, body: ['人类学家邓巴提出，人类稳定社交关系的上限约 150 人。群聊时代，这个数字正在被反复挑战。', '本期讨论了几种「大群治理」实践：话题分群、只读公告群、以及把群发降级为「广播会话」的产品设计。', '结论是：群的价值不在人数，而在信噪比。一个 500 人的沉默群，不如 5 个人的活跃群。'] },
        { id: 'fb3', title: '科技爱好者周刊（第 320 期）：附件的一生', summary: '从 uuencode 到云附件，邮件附件的进化史就是一部互联网带宽史。', time: 14 * DAY, read: true, body: ['1992 年，MIME 标准让邮件第一次可以携带图片。此后三十年，附件大小的上限从 2MB 一路涨到 2GB。', '本期回顾了附件技术的几次关键跃迁：Base64 编码、分卷压缩、云附件链接化。', '一个冷知识：今天你发出的每个「超大附件」，本质上都只是一封带着下载链接的普通邮件。'] },
      ] },
      { id: 'f3', account: 'a3', name: '36氪', icon: '36', color: '#12B76A', desc: '让一部分人先看到未来', articles: [
        { id: 'fc1', title: '「会话式邮箱」赛道升温，邮件正在被重新发明', summary: '多家厂商押注邮件体验改造，投资人：这是被低估的存量市场。', time: 10 * HOUR, read: false, body: ['据 36氪了解，近期至少有三家创业公司完成了「会话式邮箱」方向的天使轮融资。它们的共同点是把邮件列表改造为聊天界面，并打通群发与群聊。', '一位受访投资人表示，邮件是被低估的存量市场：全球活跃邮箱账号超过 40 亿，但体验二十年没有本质变化。', '不过也有观点认为，邮件的「正式感」恰恰是其护城河，过度聊天化可能削弱其在商务场景的价值。如何在轻快与庄重之间取得平衡，是这条赛道的核心命题。'] },
        { id: 'fc2', title: 'RSS 阅读器迎来第二春：订阅制内容回流', summary: '算法疲劳之下，主动订阅重新成为信息获取的主流方式之一。', time: 2 * DAY, read: false, body: ['多家 RSS 阅读器厂商向 36氪透露，过去一年新增用户同比翻倍，付费转化率显著提升。', '「用户开始厌倦被投喂，」一位产品经理说，「他们想自己决定看什么。」', '值得注意的是，新一代阅读器普遍加入了摘要生成与稍后读功能，试图在「主动订阅」与「阅读效率」之间找到新的平衡点。'] },
        { id: 'fc3', title: '小程序生态报告：工具类占比首次过半', summary: '最新报告显示，工具类小程序数量占比达 52%，轻应用成为主流形态。', time: 5 * DAY, read: true, body: ['最新发布的生态报告显示，工具类小程序数量占比首次超过一半，达到 52%。', '报告分析，「用完即走」的心智已经成熟，用户不再期待在超级 App 里完成所有事，而是按需唤起轻量工具。', '对开发者而言，这意味着更短的开发周期与更明确的场景切入——一个待办清单、一个汇率换算，都足以构成一个完整的产品。'] },
      ] },
    ],
    ads: [
      { id: 'ad1', account: 'a1', brand: '云岭咖啡', title: '云南高山手冲豆 · 双十一预售', desc: '海拔 1600m 水洗豆，柑橘与红糖风味。前 500 名下单送邮信定制挂耳包，顺丰冷链直达。', cta: '立即预订', grad: 'linear-gradient(135deg,#C2571B,#FFB020)', detail: '云岭咖啡 2026 产季预售：保山潞江坝水洗卡蒂姆，海拔 1600m，中浅烘焙。风味描述：柑橘、红糖、乌龙茶尾韵。250g 装预售价 ¥68（日常 ¥88），前 500 名赠邮信联名挂耳包 5 片。预计 11 月 25 日起按订单顺序烘焙发货。' },
      { id: 'ad2', account: 'a2', brand: 'AURORA 极光', title: 'K87 机械键盘 · 邮票限定配色', desc: 'Gasket 结构 / 三模连接 / 邮政绿×琥珀键帽，附赠一枚真实可用的纪念邮票。', cta: '了解详情', grad: 'linear-gradient(135deg,#4C7DFF,#8B5CF6)', detail: 'AURORA K87 邮票限定版：87 键 Gasket 结构，支持有线/2.4G/蓝牙三模，全键热插拔。键帽采用邮政绿与琥珀双色 PBT 热升华，随盒附赠「邮信首航」纪念邮票一枚（可实际寄递）。首发价 ¥499，限量 2000 把。' },
      { id: 'ad3', account: 'a3', brand: '山海旅行', title: '西径山红叶季 · 周末徒步团', desc: '专业领队 + 山顶野餐 + 延时摄影教学，2 天 1 晚，新手友好。', cta: '查看行程', grad: 'linear-gradient(135deg,#0A8F5B,#0EA5A5)', detail: '山海旅行「西径山红叶季」周末团：Day1 早 8:00 集合出发，徒步 12km 至山顶营地，野餐 + 摄影教学；Day2 清晨拍云海后下撤。费用 ¥398/人（含领队、保险、营地装备），新手友好，提供登山杖租赁。11 月每周六发团。' },
    ],
    todos: [
      { id: 'td1', account: 'a1', text: '回复周砚的里程碑邮件', done: false },
      { id: 'td2', account: 'a2', text: '给老白转账镜头定金', done: false },
      { id: 'td3', account: 'a3', text: '整理周六徒步装备', done: true },
    ],
    settings: { notify: true, sound: true, desktopNotif: false, theme: 'paper', font: 1, weeklyReport: true,
      // AI：默认关闭（opt-in）；provider 命中内置预设（agnes/deepseek），endpoint/key 仅存本机
      ai: { enabled: false, provider: 'deepseek', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', apiKey: '' } },
    dismissedAds: [],
    bestReact: {},
    bestMem: {},
    snoozed: [],
    // 发现页小工具：live 模式经本机服务取真实天气/汇率；demo 模式保留演示数据
    weather: { city: '杭州', data: null, ts: 0, error: '' },
    fxData: { rates: null, updated: '', quote: '', ts: 0, error: '' },
    entered: false,
  }
}

/* ================= 状态与订阅 ================= */
const KEY = 'mailmessage-h5-v1'
const LIVE_KEY = 'mailmessage-h5-live-v1'
/* live 与 demo 分库持久化：模式互不污染，demo 数据零变化 */
const keyFor = () => getMode() === 'live' ? LIVE_KEY : KEY
let state
try {
  const raw = localStorage.getItem(keyFor())
  state = raw ? JSON.parse(raw) : seed()
  if (state.v !== 1) state = seed()
  // live 首启不带 demo 种子业务数据（账号/联系人/会话/订阅等由后端 hydrate），仅保留 me/设置
  if (!raw && getMode() === 'live') { state.accounts = []; state.contacts = []; state.threads = []; state.feeds = []; state.ads = []; state.todos = []; state.ignored = [] }
} catch (e) { state = seed() }
if (!state.settings.theme) state.settings.theme = 'paper'

/* 补齐联系人归属与订阅/广告/待办的来源字段（与 legacy normalizeScope 一致） */
;(function normalizeScope() {
  // 旧存档兼容：小工具字段可能缺省。必须放最前——live 零账号时下面会提前 return，放后面永远补不上
  if (!state.weather || typeof state.weather !== 'object') state.weather = { city: '杭州', data: null, ts: 0, error: '' }
  if (!state.fxData || typeof state.fxData !== 'object') state.fxData = { rates: null, updated: '', quote: '', ts: 0, error: '' }
  const prim = state.accounts.find(a => a.primary) || state.accounts[0]
  if (!prim) { state.filter = 'all'; return } // live 可合法零账号（未绑定/全解绑）
  const home = id => state.accounts.some(a => a.id === id) ? id : prim.id
  state.contacts.forEach(c => {
    if (!c.account) {
      const t = state.threads.find(x => x.type === 'single' ? x.peer === c.id : x.members.includes(c.id))
      c.account = t ? home(t.account) : prim.id
    } else if (!state.accounts.some(a => a.id === c.account)) c.account = prim.id
  })
  const fa = { f1: 'a1', f2: 'a2', f3: 'a3' }, aa = { ad1: 'a1', ad2: 'a2', ad3: 'a3' }
  state.feeds.forEach((f, i) => { if (!f.account) f.account = home(fa[f.id] || state.accounts[i % state.accounts.length].id) })
  state.ads.forEach((a, i) => { if (!a.account) a.account = home(aa[a.id] || state.accounts[i % state.accounts.length].id) })
  state.todos.forEach((t, i) => { if (!t.account) t.account = home(state.accounts[i % state.accounts.length].id) })
  if (!state.bestReact) state.bestReact = {}
  if (!state.bestMem) state.bestMem = {}
  if (state.filter !== 'all' && !state.accounts.some(a => a.id === state.filter)) state.filter = 'all'
})()

let version = 0
const listeners = new Set()
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
export function useStore() { return useSyncExternalStore(subscribe, () => version) }
export function emit() { version++; listeners.forEach(fn => fn()) }
export function save() { try { localStorage.setItem(keyFor(), JSON.stringify(state)) } catch (e) {} emit() }
export function getState() { return state }
export const mode = () => getMode()

/* 运行时 UI 状态（不持久化） */
export const ui = {
  stack: [{ name: state.entered ? 'main' : 'login', params: { tab: 'chats' } }],
  navDir: 'none',
  typingThread: null,
  draft: { to: [], cc: [], subject: '', body: '', attachments: [], from: null },
  rawTo: '',
  picker: { mode: 'to', sel: [], query: '', threadId: null },
  mem: null,
  react: { phase: 'idle', ms: 0 },
  toasts: [],
  scopeDD: false,
  search: '',
  overlayRoot: null,
  sync: null, // live 同步状态：syncing/ready/offline/reauth（demo 不使用）
  gate: 'open', // live 远程门禁：open/locked/unconfigured/offline（demo 恒 open，不探测）
  sending: false, // live 发送中（Compose/Chat 按钮 disabled + spinner）
  // ④-A 服务端搜索 + 会话分页（均 live 独有，demo 恒为初值）
  searchHits: null, // 服务端命中列表；null = 没搜/搜不了
  searchSource: '', // imap=搜了整个邮箱 / cache=只搜了最近 30 天 / mixed=多邮箱不一致
  searchErr: '',
  searching: false,
  searchHasMore: false,
  openingHit: null, // 正在按 UID 取回的那一封（窗口外的命中点开时要转一圈网络）
  threadCursor: null, // {account, before, hasMore}：会话翻页游标只对其所属账号有效
  loadingMore: false,
  // ④-B 回收站（live 独有，demo 恒为初值）：清单来自服务端 GET /trash，正文按需取回后只展开在当前行
  trash: null, // null=未加载；{loading,folder,items,error}
  trashSeq: 0,
  trashDetail: {}, // messageId → 取回的会话（点开回收站的信才拉全文）
  trashBusy: null, // 正在取全文的那封的 messageId
  weekly: null, // 最近一期周报快照：{start,end,received,sent,pendingReply,attachments,sentAt}
  weeklyWeek: -1, // 已发送的期（weeklyIndex），防同周重复
  aiDigest: null, // AI 速览最近一次：{pending?,ts,title,body,count,error?}
  aiCompose: null, // 写信 AI 助手最近一次：{pending?,mode,ts,text,origin,error?}
  remote: { ads: [], games: [], minis: [], loading: null, error: { ads: '', games: '', minis: '' } }, // 三方素材（不持久化，避免陈旧投放）
  wx: { done: false, ready: false, pending: false, reason: '' }, // 微信 JS-SDK 开放标签就绪态
}
export const topView = () => ui.stack[ui.stack.length - 1]
export const getOverlayRoot = () => ui.overlayRoot || document.body

/* ================= 派生查询 ================= */
export const contact = id => state.contacts.find(c => c.id === id)
export const thread = id => state.threads.find(t => t.id === id)
export const lastMsg = t => t?.messages[t.messages.length - 1]
export const threadName = t => t.type === 'single' ? contact(t.peer)?.name || '未知' : t.name || t.members.map(id => contact(id)?.name || '?').join('、')
export const threadMembers = t => t.type === 'single' ? [t.peer] : t.members
export const savedContacts = () => state.contacts.filter(c => c.saved)
export const strangers = () => state.contacts.filter(c => !c.saved && !state.ignored.includes(c.id))
export const acctOf = t => state.accounts.find(a => a.id === t.account) || state.accounts[0]
export const primaryAcct = () => state.accounts.find(a => a.primary) || state.accounts[0]
export const scopeAcct = () => state.accounts.find(a => a.id === state.filter) || null
export const scopeLabel = () => state.filter === 'all' ? '全部邮箱' : acctLabel(scopeAcct()) + ' 邮箱'
export const inScope = id => state.filter === 'all' || id === state.filter
export const scopedThreads = () => state.threads.filter(t => inScope(t.account))
export const scopedFeeds = () => state.feeds.filter(f => inScope(f.account))
export const scopedAds = () => state.ads.filter(a => inScope(a.account))
export const scopedTodos = () => state.todos.filter(t => inScope(t.account))
export const totalUnread = () => scopedThreads().reduce((s, t) => s + (t.muted ? 0 : t.unread), 0)
export const rssUnread = () => scopedFeeds().reduce((s, f) => s + f.articles.filter(a => !a.read).length, 0)
export const sortThreads = list => [...list].sort((a, b) => (b.pinned - a.pinned) || ((lastMsg(b)?.ts ?? b.draftTs ?? 0) - (lastMsg(a)?.ts ?? a.draftTs ?? 0)))
export function accountsOf(c) {
  const ids = new Set([c.account])
  state.threads.forEach(t => { if (t.type === 'single' ? t.peer === c.id : t.members.includes(c.id)) ids.add(t.account) })
  return [...ids].filter(id => state.accounts.some(a => a.id === id))
}
export const scopedContacts = () => savedContacts().filter(c => accountsOf(c).some(inScope))
export const scopedStrangers = () => strangers().filter(c => accountsOf(c).some(inScope))
export const composeAcct = () => scopeAcct() || primaryAcct()
export function acctLabel(a) {
  if (!a) return ''
  const d = (a.email.split('@')[1] || '').toLowerCase()
  const m = { '163.com': '163', '126.com': '126', 'qq.com': 'QQ', 'foxmail.com': 'Foxmail', 'gmail.com': 'Gmail', 'outlook.com': 'Outlook', 'hotmail.com': 'Hotmail', '139.com': '139', 'yeah.net': 'Yeah', 'aliyun.com': '阿里' }
  return m[d] || d.split('.')[0]
}
export function detectProvider(email) {
  const d = email.split('@')[1]?.toLowerCase() || ''
  if (d.includes('qq') || d.includes('foxmail')) return ['QQ邮箱', '#4C7DFF']
  if (d.includes('163') || d.includes('126') || d.includes('yeah')) return ['网易邮箱', '#D9534F']
  if (d.includes('gmail')) return ['Gmail', '#0EA5A5']
  if (d.includes('outlook') || d.includes('hotmail') || d.includes('live')) return ['Outlook', '#2C7BE5']
  if (d.includes('139')) return ['139邮箱', '#5B8C2A']
  return ['企业邮箱', '#8B5CF6']
}

/* ================= 声音 ================= */
let actx = null
export function beep(kind) {
  if (!state.settings.sound) return
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)()
    const t = actx.currentTime
    const seq = kind === 'send' ? [[660, 0], [880, .09]] : kind === 'recv' ? [[520, 0], [392, .1]] : kind === 'match' ? [[784, 0], [1046, .08]] : [[440, 0]]
    seq.forEach(([f, dt]) => {
      const o = actx.createOscillator(), g = actx.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(.0001, t + dt); g.gain.exponentialRampToValueAtTime(.12, t + dt + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dt + .16)
      o.connect(g); g.connect(actx.destination); o.start(t + dt); o.stop(t + dt + .2)
    })
  } catch (e) {}
}

/* ================= 路由 ================= */
export function push(name, params = {}) { ui.stack.push({ name, params }); ui.navDir = 'push'; emit() }
export function pop() {
  if (ui.stack.length <= 1) return
  const top = topView()
  if (top.name === 'compose') {
    const raw = ui.rawTo.trim()
    if (raw && isEmail(raw)) { const id = commitRcpt(raw, composeAcct().id); if (id && !ui.draft.to.includes(id)) ui.draft.to.push(id) }
    ui.rawTo = ''
    if ((ui.draft.body.trim() || ui.draft.subject.trim()) && ui.draft.to.length) {
      const t = findOrCreateThread([...new Set([...ui.draft.to, ...ui.draft.cc])], composeAcct().id)
      const src = ui.draft.from ? thread(ui.draft.from) : null
      if (src && src !== t) { src.draft = ''; src.draftData = null }
      t.draft = (ui.draft.subject.trim() ? ui.draft.subject.trim() + ' · ' : '') + ui.draft.body.trim().split('\n')[0]
      t.draftData = { to: [...ui.draft.to], cc: [...ui.draft.cc], subject: ui.draft.subject, body: ui.draft.body, attachments: [...ui.draft.attachments] }
      t.draftTs = now()
      try { localStorage.setItem(keyFor(), JSON.stringify(state)) } catch (e) {}
    }
  }
  ui.stack.pop(); ui.navDir = 'pop'; emit()
}
export function resumeDraft(id) {
  const t = thread(id); if (!t?.draftData) return
  const d = t.draftData
  // live 的附件字节只在内存（见 pickFiles）：刷新后 fid 已取不到内容，气泡留着就是骗人，当场挑掉并说明
  const atts = (d.attachments || []).filter(a => !a.fid || uiFiles.has(a.fid))
  if (atts.length !== (d.attachments || []).length) toast('附件不随草稿保留，请重新添加')
  ui.draft = { to: [...d.to], cc: [...(d.cc || [])], subject: d.subject || '', body: d.body || '', attachments: atts, from: t.id }
  ui.rawTo = ''
  push('compose')
}
/* 换页/返回/切邮箱即清空关键词：旧关键词的服务端命中留在屏上就是在答上一个问题 */
let searchTimer = null
let searchSeq = 0 // 在途响应按序号作废：慢的那次回来不得盖掉新关键词的结果
function resetSearch() {
  clearTimeout(searchTimer)
  searchSeq++
  ui.search = ''
  ui.searchHits = null; ui.searchSource = ''; ui.searchErr = ''; ui.searching = false; ui.searchHasMore = false
}
export function goMain(tab) { ui.stack = [{ name: 'main', params: { tab } }]; ui.navDir = 'pop'; resetSearch(); emit() }
export function setTab(tab) {
  const top = topView()
  if (top.name === 'main') { top.params = { tab }; resetSearch(); emit(); return }
  // PC 宽屏双栏：栈顶是会话详情时，底部导航按「回主界面」处理（回到单栏所选模块，与会话返回同效）
  goMain(tab)
}

/* ================= Toast（每个动作独立，可撤销） ================= */
export function toast(msg, undoFn) {
  const id = uid()
  ui.toasts.push({ id, msg, undo: undoFn || null })
  emit()
  setTimeout(() => { ui.toasts = ui.toasts.filter(t => t.id !== id); emit() }, undoFn ? 5000 : 2400)
}
export function undoToast(id) {
  const t = ui.toasts.find(x => x.id === id)
  ui.toasts = ui.toasts.filter(x => x.id !== id)
  if (t?.undo) t.undo()
  emit()
}

/* ================= 业务动作 ================= */
// live 侧 hydrate 把联系人 id 归一成地址（消息按发件地址回查联系人），本地新建必须同规则：
// 随机 id 会在下一次后台刷新时被改写成地址，draft.to 里的旧 id 就悬空，收件人退化成随机串发给 SMTP
const rcptId = email => getMode() === 'live' ? String(email).toLowerCase() : uid()
export function commitRcpt(raw, account) {
  const v = (raw || '').trim().replace(/[,;，；]+$/, '')
  if (!v) return null
  if (!isEmail(v)) { toast('邮箱地址格式不正确：' + v); return null }
  let c = state.contacts.find(x => x.email.toLowerCase() === v.toLowerCase())
  if (!c) {
    c = { id: rcptId(v), name: v.split('@')[0], email: v, color: AV_COLORS[state.contacts.length % AV_COLORS.length], tag: '', star: false, note: '', saved: false, account: account || composeAcct().id }
    state.contacts.push(c); save()
  }
  return c.id
}
export function findOrCreateThread(ids, account) {
  const sorted = [...ids].sort()
  if (sorted.length === 1) {
    let t = state.threads.find(x => x.type === 'single' && x.peer === sorted[0])
    if (!t) { t = { id: uid(), type: 'single', peer: sorted[0], pinned: false, muted: false, unread: 0, draft: '', account: account || primaryAcct().id, messages: [] }; state.threads.unshift(t) }
    return t
  }
  let t = state.threads.find(x => x.type === 'group' && x.members.length === sorted.length && [...x.members].sort().join() === sorted.join())
  if (!t) {
    t = { id: uid(), type: 'group', name: '', members: sorted, pinned: false, muted: false, unread: 0, draft: '', account: account || primaryAcct().id, messages: [] }
    state.threads.unshift(t)
  }
  return t
}
const REPLIES = [
  '收到！我看完正文了，细节稍后回你一封长信。',
  '好嘞，就按你说的办。附件我存下来了。',
  '哈哈哈这封邮件我读了三遍，太有意思了。',
  '明白，我这边没问题，随时可以推进。',
  '稍等，我确认一下日程再回复你，今天内给准信。',
  '收到收到～另外下次群发记得把我也拉上！',
]
let replyTimer = null, typingTimer = null
export function simulateReply(t, delay) {
  if (getMode() === 'live') return
  clearTimeout(replyTimer); clearTimeout(typingTimer)
  const pool = threadMembers(t).filter(id => contact(id))
  if (!pool.length) return
  const who = pool[Math.floor(Math.random() * pool.length)]
  typingTimer = setTimeout(() => { ui.typingThread = t.id; emit() }, Math.max(0, delay - 1400))
  replyTimer = setTimeout(() => {
    ui.typingThread = null
    const last = lastMsg(t)
    const subj = last ? last.subject.replace(/^(Re:\s*)+/i, '') : '(无主题)'
    t.messages.push({ id: uid(), from: who, subject: 'Re: ' + subj, body: REPLIES[Math.floor(Math.random() * REPLIES.length)], ts: now(), attachments: [], account: t.account })
    const inChat = topView().name === 'chat' && topView().params.id === t.id
    if (!inChat) { t.unread++; if (state.settings.notify) toast(`📬 ${contact(who).name} 回信了（${acctLabel(acctOf(t))} 邮箱）：Re: ${subj}`) }
    beep('recv'); save()
  }, delay)
}
export function openChat(id) {
  const t = thread(id); if (!t) return
  if (getMode() === 'live' && t.unread) req(`/threads/${encodeURIComponent(id)}/read`, { method: 'POST' }).catch(() => { /* 离线时本地已读，回连后由服务端水位纠正 */ })
  t.unread = 0; save()
  push('chat', { id })
}
export function sendMail() {
  if (getMode() === 'live') return liveSendMail()
  const sendAcct = composeAcct()
  if (!ui.draft.to.length) { toast('请先填写收件邮箱地址'); return false }
  const subject = ui.draft.subject.trim() || '(无主题)'
  const body = (ui.draft.body.trim() || '（空正文）') + '\n\n——\n' + state.me.signature
  const t = findOrCreateThread([...new Set([...ui.draft.to, ...ui.draft.cc])], sendAcct.id)
  const src = ui.draft.from ? thread(ui.draft.from) : null
  if (src && src !== t) { src.draft = ''; src.draftData = null }
  const isNewGroup = t.type === 'group' && !t.name && !t.messages.length
  t.messages.push({ id: uid(), from: 'me', subject, body, ts: now(), attachments: [...ui.draft.attachments], cc: [...ui.draft.cc], account: sendAcct.id })
  t.draft = ''; t.draftData = null; t.unread = 0
  const wasGroup = t.type === 'group'
  const strangerN = threadMembers(t).map(contact).filter(c => c && !c.saved).length
  ui.draft = { to: [], cc: [], subject: '', body: '', attachments: [], from: null }
  ui.rawTo = ''
  save(); beep('send')
  ui.stack = [{ name: 'main', params: { tab: 'chats' } }, { name: 'chat', params: { id: t.id } }]
  ui.navDir = 'push'; emit()
  toast(wasGroup ? (isNewGroup ? `已创建群发会话（${t.members.length} 人群聊）` : '已发送到群聊') : `邮件已发送 ✉️（${acctLabel(sendAcct)} 邮箱）`)
  if (strangerN) setTimeout(() => toast(`📭 ${strangerN} 个地址未存通讯录，可在会话顶部一键存入`), 1200)
  simulateReply(t, 2600 + Math.random() * 1800)
  return true
}
// 视图侧只问两件事：这封「回复」和「回复全部」各发给谁（决定是否出开关、开关上写什么）
export function replyTargets(id) {
  const t = thread(id); if (!t) return null
  const own = state.accounts.find(a => a.id === t.account)?.email || primaryAcct()?.email
  const members = threadMembers(t).map(cid => contact(cid)?.email || cid)
  const last = lastMsg(t)
  return { one: replyRecipients(last, own, false, members), all: replyRecipients(last, own, true, members) }
}
export function sendReply(id, subject, body, all = false, atts = []) {
  if (getMode() === 'live') return liveReply(id, subject, body, all, atts)
  const t = thread(id); if (!t) return false
  if (!body.trim()) { toast('写点什么再发送吧'); return false }
  t.messages.push({ id: uid(), from: 'me', subject: subject.trim() || 'Re: (无主题)', body: body.trim() + '\n\n——\n' + state.me.signature, ts: now(), attachments: (atts || []).map(({ name, size }) => ({ name, size })), account: t.account })
  t.draft = ''
  save(); beep('send')
  simulateReply(t, 2600 + Math.random() * 2000)
  return true
}
export function toggleThread(id, key) {
  const t = thread(id); t[key] = !t[key]; save()
  toast(key === 'pinned' ? (t.pinned ? '已置顶' : '已取消置顶') : (t.muted ? '已开启免打扰' : '已关闭免打扰'))
}
export function markReadToggle(id) {
  const t = thread(id); if (!t) return
  if (getMode() === 'live') {
    if (t.unread) {
      t.unread = 0; save()
      req(`/threads/${encodeURIComponent(id)}/read`, { method: 'POST' }).catch(e => toast(e.hint || e.message || '标记已读失败'))
    } else {
      t.unread = 1; save() // 后端无「标记未读」接口：live 未读方向仅本地生效
    }
    return
  }
  t.unread = t.unread ? 0 : 1; save()
}
export function clearChat(id) {
  const t = thread(id)
  const backup = [...t.messages], bd = t.draft, bdd = t.draftData || null
  t.messages = []; t.draft = ''; t.draftData = null; save()
  const undo = () => { t.messages = backup; t.draft = bd; t.draftData = bdd; save() }
  // live 只清本机显示：真要删信得动服务商那边，那不该由「清空记录」这个入口触发
  toast(getMode() === 'live' ? '已清空本机记录 · 邮箱里的邮件未删除' : '聊天记录已清空', undo)
}
export function delThread(id) {
  const t = thread(id); const idx = state.threads.indexOf(t)
  if (getMode() !== 'live') {
    state.threads.splice(idx, 1); save()
    goMain('chats')
    toast('会话已删除', () => { state.threads.splice(Math.min(idx, state.threads.length), 0, t); save() })
    return
  }
  liveDeleteThread(t, idx)
}
/** live 删除落到服务商：会话里可能混着「本地乐观自发」（服务端还没有的信），那些不进引用清单。
 *  一条服务端引用都没有 → 只从本机移除，绝不能对着空引用发删除请求。 */
async function liveDeleteThread(t, idx) {
  const account = t.account
  const refs = refsOfThread(t)
  const putBack = () => { if (!thread(t.id)) state.threads.splice(Math.min(idx, state.threads.length), 0, t); save() }
  state.threads.splice(idx, 1); save()
  goMain('chats')
  if (!refs.length) { toast('会话已从本机移除（这些邮件还没有服务器副本）', putBack); return }
  try {
    const out = await req('/messages/delete', { method: 'POST', body: { account, refs } })
    if (out.partial) {
      putBack()
      liveFetchThreads(account, { silent: true }).catch(() => {})
    }
    const movedRefs = (out.moved || []).map(r => ({ ...r, account }))
    const undo = movedRefs.length ? () => {
      if (!state.accounts.some(a => a.id === account)) { toast('原账户已解绑，请在邮箱网页端处理'); return }
      putBack()
      req('/messages/restore', { method: 'POST', body: { account, refs: movedRefs } })
        .then(back => {
          if (back.partial) toast(`撤销部分完成：${back.error || '剩余邮件请刷新回收站后重试'}`)
          return liveFetchThreads(account, { silent: true }).catch(() => {})
        })
        .catch(e => { toast(e.hint || e.message || '撤销失败，请在回收站里恢复'); putBack() })
    } : null
    toast(out.partial ? `部分完成：${out.error || '部分邮件未完成，请刷新后重试'}` : deleteNote(out) || '已删除', undo)
  } catch (e) {
    putBack() // 服务商没删掉就得把会话放回去：列表空了而信还在，比删除失败更误导人
    toast(e.hint || e.message || '删除失败，邮件仍在原处')
  }
}
/* ---------- ④-B 回收站（live 独有）：删掉的信在服务商那边，清单也得住服务商问 ---------- */
export async function loadTrash() {
  if (getMode() !== 'live') return
  const a = liveAcct()
  if (!a) { ui.trash = { loading: false, account: null, folder: null, items: [], error: '尚未绑定邮箱' }; emit(); return }
  const seq = ++ui.trashSeq
  ui.trash = { loading: true, account: a.id, folder: null, items: [], error: '' }
  ui.trashDetail = {}
  emit()
  try {
    const data = await req('/trash?' + new URLSearchParams({ account: a.id }))
    if (seq !== ui.trashSeq || (liveAcct() || {}).id !== a.id) return
    ui.trash = { loading: false, account: a.id, folder: data.folder || null, items: data.items || [], error: '' }
  } catch (e) {
    if (seq !== ui.trashSeq || (liveAcct() || {}).id !== a.id) return
    ui.trash = { loading: false, account: a.id, folder: null, items: [], error: e.hint || e.message || '回收站读取失败，请稍后重试' }
  }
  emit()
}
/** 回收站的信点开才取全文（清单只有信头）。取回的信不并入会话列表——它还在回收站里，
 *  混进收件箱等于「删掉的信自己走回来了」，所以只展开在当前这一行下面看。 */
export async function openTrashHit(hit) {
  if (getMode() !== 'live' || !hit) return
  const account = hit.account
  if (!account || account !== (liveAcct() || {}).id || account !== (ui.trash || {}).account) { toast('邮件引用已过期，请刷新回收站后重试'); return }
  if (ui.trashDetail[hit.messageId]) { const { [hit.messageId]: _drop, ...rest } = ui.trashDetail; ui.trashDetail = rest; emit(); return }
  const seq = ui.trashSeq
  ui.trashBusy = hit.messageId; emit()
  try {
    const data = await req(`/messages/open?${new URLSearchParams({ account, folder: String(hit.folder || ''), uid: String(hit.uid) })}`)
    if (seq !== ui.trashSeq || account !== (liveAcct() || {}).id || account !== (ui.trash || {}).account) return
    ui.trashDetail = { ...ui.trashDetail, [hit.messageId]: (data && data.thread) || { messages: [] } }
  } catch (e) {
    if (seq !== ui.trashSeq || account !== (liveAcct() || {}).id || account !== (ui.trash || {}).account) return
    ui.trashDetail = { ...ui.trashDetail, [hit.messageId]: { error: e.hint || e.message || '这封信取回失败，请在邮箱网页端查看' } }
  } finally {
    if (seq === ui.trashSeq) { ui.trashBusy = null; emit() }
  }
}
const trashReload = (account = liveAcct()) => { loadTrash(); if (account) liveFetchThreads(account.id, { silent: true }).catch(() => {}) }
const ownedTrashAccount = ref => {
  const account = ref && ref.account
  if (!account || account !== (liveAcct() || {}).id || account !== (ui.trash || {}).account) {
    toast('邮件引用已过期或不属于当前账户，请刷新回收站后重试')
    return null
  }
  return account
}
export async function restoreTrash(ref) {
  const account = ownedTrashAccount(ref)
  if (!account) return
  try {
    const refs = (Array.isArray(ref.refs) && ref.refs.length ? ref.refs : [ref]).map(r => ({ ...r, account }))
    await req('/messages/restore', { method: 'POST', body: { account, refs } })
    const where = ref.folder && ref.folder !== (ui.trash && ui.trash.folder) ? folderLabel(ref.folder) : '收件箱或已发送'
    toast('已恢复到' + where)
    trashReload(state.accounts.find(a => a.id === account))
  } catch (e) { toast(e.hint || e.message || '恢复失败，请稍后重试') }
}
export async function purgeTrash(ref) {
  const account = ownedTrashAccount(ref)
  if (!account) return
  try {
    const refs = (Array.isArray(ref.refs) && ref.refs.length ? ref.refs : [ref])
      .filter(r => r.folder === (ui.trash && ui.trash.folder))
      .map(r => ({ ...r, account }))
    await req('/messages/purge', { method: 'POST', body: { account, refs } })
    toast('已彻底删除')
    trashReload(state.accounts.find(a => a.id === account))
  } catch (e) { toast(e.hint || e.message || '彻底删除失败，请稍后重试') }
}
export function saveGroupName(id, v) {
  const t = thread(id); t.name = v.trim(); save()
  toast(t.name ? '群聊名称已保存' : '已清除群名，将显示成员姓名')
}
export function saveSender(id, name) {
  const c = contact(id); if (!c) return
  c.name = (name || '').trim() || c.name; c.saved = true; save(); beep('match')
  toast(`已存入通讯录：${c.name}`)
}
export function ignoreSender(id) {
  state.ignored.push(id); save()
  toast('已忽略，邮件仍保留在列表', () => { state.ignored = state.ignored.filter(x => x !== id); save() })
}
export function addByEmail(v) {
  v = v.trim()
  if (!isEmail(v)) { toast('请输入有效的邮箱地址'); return false }
  const ex = state.contacts.find(c => c.email.toLowerCase() === v.toLowerCase())
  if (ex) {
    if (ex.saved) { toast('该邮箱已在通讯录中'); return false }
    ex.saved = true; save(); toast(`已存入通讯录：${ex.name}`); return true
  }
  const name = v.split('@')[0]
  state.contacts.push({ id: rcptId(v), name, email: v, color: AV_COLORS[state.contacts.length % AV_COLORS.length], tag: '', star: false, note: '', saved: true, account: (scopeAcct() || primaryAcct()).id })
  save(); toast(`已存入通讯录：${name}`); return true
}
export function setScope(id) {
  state.filter = id; save()
  ui.scopeDD = false; resetSearch()
  if (topView().name !== 'main') goMain('chats'); else emit()
  if (getMode() === 'live' && id !== 'all' && state.accounts.some(a => a.id === id)) {
    liveFetchThreads(id).then(() => { liveSyncUi(); emit() }).catch(() => { liveStatus[id] = 'offline'; liveSyncUi(); emit() })
  }
}
export function openPicker(mode, threadId = null) {
  ui.picker = { mode, threadId, query: '', sel: mode === 'to' ? [...ui.draft.to] : mode === 'cc' ? [...ui.draft.cc] : [] }
  push('picker')
}
export function pickerDone() {
  const { mode, sel, threadId } = ui.picker
  if (mode === 'to' || mode === 'cc') { ui.draft[mode] = [...sel]; pop(); return true }
  if (mode === 'newGroup') {
    if (sel.length < 2) { toast('群发至少选择 2 位收件人'); return false }
    ui.draft = { to: [...sel], cc: [], subject: '', body: '', attachments: [], from: null }
    ui.rawTo = ''
    ui.stack[ui.stack.length - 1] = { name: 'compose', params: {} }; ui.navDir = 'push'; emit(); return true
  }
  if (mode === 'addMember') {
    const t = thread(threadId)
    const add = sel.filter(id => !t.members.includes(id))
    if (!add.length) { toast('没有新成员可添加'); return false }
    t.members.push(...add); save(); pop(); toast(`已添加 ${add.length} 位成员到群聊`); return true
  }
  return true
}
export function demoAttach(idx = ui.draft.attachments.length) {
  const pool = [{ name: '会议纪要.pdf', size: '236 KB' }, { name: '现场照片.zip', size: '3.8 MB' }, { name: '报价单.xlsx', size: '54 KB' }, { name: '语音留言.mp3', size: '1.2 MB' }]
  return { ...pool[idx % pool.length] }
}
export function addAttach() {
  ui.draft.attachments.push(demoAttach()); emit(); toast('已添加示例附件')
}
// 推荐订阅源：全部实测 HTTP 200 且返回 XML（RSS/Atom），按移动阅读场景挑选；死链一律不入表
export const RSS_PRESETS = [
  { name: '少数派', url: 'https://sspai.com/feed', desc: '数字生活与效率工具 · 中文' },
  { name: '爱范儿', url: 'https://www.ifanr.com/feed', desc: '科技产品与新潮玩 · 中文' },
  { name: 'InfoQ 中文', url: 'https://www.infoq.cn/feed', desc: '开发者资讯 · 中文' },
  { name: '小众软件', url: 'https://www.appinn.com/feed/', desc: '免费/开源小工具 · 中文' },
  { name: '机核', url: 'https://www.gcores.com/rss', desc: '游戏文化与电台 · 中文' },
  { name: '阮一峰的网络日志', url: 'https://www.ruanyifeng.com/blog/atom.xml', desc: '周刊·技术科普 · 中文' },
  // HN 官方域名在国内多数网络直连不可达；这里用第三方镜像 hnrss.org（同为 RSS、内容一致）
  { name: 'Hacker News', url: 'https://hnrss.org/frontpage', desc: '技术与创业热帖 · 英文（镜像源）' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', desc: '深度科技新闻 · 英文' },
  { name: 'IEEE Spectrum', url: 'https://spectrum.ieee.org/feeds', desc: '工程与前沿科技 · 英文' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', desc: '科技·文化·评测 · 英文' },
]
/* 服务端 feed 记录 → 本地视图结构。icon/color 纯展示派生，不持久化在服务端；
   正文段落按摘要切分（订阅只承诺「摘要投递」，原文一键跳转，不做全文镜像） */
const parasOf = summary => {
const t = String(summary || '').trim()
if (!t) return ['（该源没有摘要，请点底部链接阅读原文）']
const out = []
for (let i = 0; i < t.length; i += 180) out.push(t.slice(i, i + 180))
return out.length <= 6 ? out : [...out.slice(0, 6), `……（节选，全文见原文链接）`]
}
const feedFromApi = (f, idx) => {
const host = String(f.url).replace(/^https?:\/\//, '').split('/')[0]
const name = f.name || host
return {
id: f.id, account: f.account || '', url: f.url, name,
icon: name[0].toUpperCase(), color: AV_COLORS[(idx == null ? state.feeds.length : idx) % AV_COLORS.length],
desc: f.desc || '', lastSync: f.lastSync || 0, lastError: f.lastError || '',
articles: (f.articles || []).map(a => ({ id: a.id, title: a.title, summary: a.summary || '', link: a.link || '', ts: a.ts, read: !!a.read, body: parasOf(a.summary) })),
}
}
/** live：把服务端订阅全量接进本地（服务端是唯一事实源；本地不产生订阅数据） */
async function liveFetchFeeds() {
const data = await req('/feeds')
state.feeds = (data.feeds || []).map((f, i) => feedFromApi(f, i))
}
export async function rssAdd(v, name) {
if (!/^https?:\/\/.+\..+/.test(v || '')) { toast('请输入有效的订阅地址'); return false }
const host = v.replace(/^https?:\/\//, '').split('/')[0]
if (getMode() === 'live') {
try {
const data = await req('/feeds', { method: 'POST', body: { url: v, name: name || undefined, account: (scopeAcct() || primaryAcct() || { id: '' }).id } })
state.feeds.push(feedFromApi(data.feed, state.feeds.length)); save()
toast(`已订阅 ${data.feed.name}（${scopeLabel()}）`)
return true
} catch (e) { toast(e.hint || e.message || '订阅失败，请确认地址可访问'); return false }
}
state.feeds.push({ id: uid(), account: (scopeAcct() || primaryAcct() || { id: '' }).id, url: v, name: name || host, icon: (name || host)[0].toUpperCase(), color: AV_COLORS[state.feeds.length % AV_COLORS.length], desc: name ? '精选推荐源' : '自定义订阅源', articles: [
{ id: uid(), title: `欢迎订阅 ${host}`, summary: '这是该订阅源投递的第一封摘要邮件。', time: 0, read: false, body: [`你已成功订阅 ${host}。`, '此后该源的更新将以摘要邮件的形式投递到这里，阅读即标记已读。'] },
] })
save(); toast(`已订阅 ${name || host}（${scopeLabel()}）`); return true
}
export async function syncFeed(id) {
const f = state.feeds.find(x => x.id === id)
if (!f) return
try {
const r = await req(`/feeds/${encodeURIComponent(id)}/sync`, { method: 'POST' })
await liveFetchFeeds(); save()
toast(r.error ? `同步失败：${r.error}` : (r.added ? `新增 ${r.added} 篇` : '已是最新'))
} catch (e) { toast(e.hint || e.message || '同步失败，请稍后重试') }
}
export function openArticle(fid, aid) {
const f = state.feeds.find(x => x.id === fid), a = f?.articles.find(x => x.id === aid)
if (!a) return
a.read = true; save()
if (getMode() === 'live') req(`/feeds/${encodeURIComponent(fid)}/read`, { method: 'POST', body: { aid } }).catch(() => { /* 已读上报失败只是计数差，不打断阅读 */ })
push('article', { fid, aid })
}

/* ---- 发现页小工具：今日天气 / 汇率换算（仅 live 联网；失败保留上次数据并在页面上提示） ---- */
export async function loadWeather(force) {
if (getMode() !== 'live') return
// 兜底：字段因旧存档缺失时先补齐再取用，绝不把 TypeError 抛成静默死亡
const w = state.weather && typeof state.weather === 'object' ? state.weather : (state.weather = { city: '杭州', data: null, ts: 0, error: '' })
if (!force && w.data && Date.now() - w.ts < 10 * MIN) return
try {
const data = await req('/tools/weather?city=' + encodeURIComponent(w.city))
state.weather = { ...w, city: (data.city && data.city.name) || w.city, data, ts: Date.now(), error: '' }
save()
} catch (e) { state.weather = { ...w, error: e.hint || e.message || '获取失败，请稍后重试' }; emit() }
}
export async function setWeatherCity(city) {
const v = String(city || '').trim().slice(0, 40)
if (!v) return false
const prev = state.weather
state.weather = { ...prev, city: v, data: null, error: '' }
await loadWeather(true)
// 失败且原来有可用数据：城市与预报回滚到上一座，只把错误提示留在页面上
if (state.weather.error && prev.data) state.weather = { ...prev, error: state.weather.error }
return !state.weather.error
}
export async function loadFx(force) {
if (getMode() !== 'live') return
const f = state.fxData && typeof state.fxData === 'object' ? state.fxData : (state.fxData = { rates: null, updated: '', quote: '', ts: 0, error: '' })
if (!force && f.rates && Date.now() - f.ts < 60 * MIN) return
try {
const data = await req('/tools/fx')
state.fxData = { ...f, rates: data.rates || null, updated: data.updated || '', quote: data.quote || '', ts: Date.now(), error: '' }
save()
} catch (e) { state.fxData = { ...f, error: e.hint || e.message || '获取失败，请稍后重试' }; emit() }
}
export function adDismiss(id) {
  providerOf('ads').dismiss(adRawOf(id))
  state.dismissedAds.push(id); save()
  toast('已减少此类广告', () => { state.dismissedAds = state.dismissedAds.filter(x => x !== id); save() })
}
/* ---- 游戏 ---- */
export function initMemory() {
  const emojis = ['📮', '✉️', '📯', '🏤', '📦', '🕊️', '📬', '🖋️']
  const deck = [...emojis, ...emojis].map(e => ({ emoji: e, flipped: false, matched: false }))
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[deck[i], deck[j]] = [deck[j], deck[i]] }
  ui.mem = { cards: deck, first: null, lock: false, moves: 0, matched: 0, start: now(), won: false, finalTime: '' }
}
export function startMemory() { initMemory(); if (topView().name === 'memory') emit(); else push('memory') }
export function flipCard(i) {
  const mem = ui.mem, c = mem.cards[i]
  if (mem.lock || c.flipped || c.matched || mem.won) return
  c.flipped = true; beep('tap')
  if (mem.first == null) { mem.first = i; emit(); return }
  mem.moves++
  const a = mem.cards[mem.first], b = c
  if (a.emoji === b.emoji) {
    a.matched = b.matched = true; mem.matched++; mem.first = null; beep('match')
    if (mem.matched === 8) {
      mem.won = true; mem.finalTime = Math.floor((now() - mem.start) / 1000) + 's'
      const k = state.filter, prev = state.bestMem[k]
      if (!prev || mem.moves < prev.moves || (mem.moves === prev.moves && parseInt(mem.finalTime) < parseInt(prev.time))) state.bestMem[k] = { moves: mem.moves, time: mem.finalTime }
      save()
    }
    emit()
  } else {
    mem.lock = true; emit()
    setTimeout(() => { a.flipped = b.flipped = false; mem.first = null; mem.lock = false; emit() }, 750)
  }
}
let reactTimeout = null, reactStart = 0
export function reactTap() {
  const r = ui.react
  clearTimeout(reactTimeout)
  if (r.phase === 'idle' || r.phase === 'result' || r.phase === 'early') {
    r.phase = 'wait'; emit()
    reactTimeout = setTimeout(() => { r.phase = 'go'; reactStart = now(); beep('tap'); emit() }, 1200 + Math.random() * 2300)
  } else if (r.phase === 'wait') { r.phase = 'early'; emit() }
  else if (r.phase === 'go') {
    r.ms = now() - reactStart
    const k = state.filter, prev = state.bestReact[k]
    state.bestReact[k] = prev == null ? r.ms : Math.min(prev, r.ms)
    save(); r.phase = 'result'; beep('match')
  }
}
export const reactComment = ms => ms < 180 ? '职业级手速！' : ms < 250 ? '相当敏捷！' : ms < 350 ? '正常发挥～' : '刚才是不是走神了？'
export function reactCancel() { clearTimeout(reactTimeout); ui.react = { phase: 'idle', ms: 0 } }
export function setContactTag(id, v) {
  const c = contact(id); if (!c) return
  c.tag = (v || '').trim(); save()
  toast(c.tag ? `标签已保存：${c.tag}` : '已清除标签，归入未分组')
}
/* ---- 待办 ---- */
export function todoAdd(v) {
  v = v.trim(); if (!v) { toast('先写点内容'); return false }
  state.todos.unshift({ id: uid(), account: (scopeAcct() || primaryAcct()).id, text: v, done: false }); save(); toast('已添加待办'); return true
}
export function todoToggle(id) { const t = state.todos.find(x => x.id === id); t.done = !t.done; save() }
export function todoDel(id) {
  const idx = state.todos.findIndex(x => x.id === id); const [t] = state.todos.splice(idx, 1); save()
  toast('待办已删除', () => { state.todos.splice(Math.min(idx, state.todos.length), 0, t); save() })
}
/* ---- 账号 ---- */
export function setPrimary(id) { state.accounts.forEach(a => a.primary = a.id === id); save(); toast('主账号已切换') }
export function delAccount(id) {
  const a = state.accounts.find(x => x.id === id)
  if (state.accounts.length === 1) { toast('至少保留一个绑定邮箱'); return }
  const idx = state.accounts.indexOf(a); state.accounts.splice(idx, 1)
  if (a.primary && state.accounts.length) state.accounts[0].primary = true
  const prim = state.accounts.find(x => x.primary) || state.accounts[0]
  const prevFilter = state.filter
  if (state.filter === a.id) state.filter = 'all'
  const moved = []
  const fix = o => { if (o.account === a.id) { moved.push([o, o.account]); o.account = prim.id } }
  state.threads.forEach(t => { fix(t); t.messages.forEach(fix) })
  state.contacts.forEach(fix); state.feeds.forEach(fix); state.ads.forEach(fix); state.todos.forEach(fix)
  save()
  toast('已解绑', () => {
    state.accounts.splice(Math.min(idx, state.accounts.length), 0, a)
    if (a.primary) { state.accounts.forEach(x => x.primary = false); a.primary = true }
    if (prevFilter === a.id) state.filter = a.id
    moved.forEach(([o, p]) => o.account = p); save()
  })
}
export function bindAccount(email, code) {
  email = email.trim()
  if (!isEmail(email)) { toast('请输入有效的邮箱地址'); return false }
  if (code.length < 4) { toast('授权码至少 4 位（体验时可任意填写）'); return false }
  if (state.accounts.some(a => a.email === email)) { toast('该邮箱已绑定'); return false }
  const [provider, color] = detectProvider(email)
  state.accounts.push({ id: uid(), email, provider, color, primary: false })
  save(); pop(); toast(`已绑定 ${provider}：${email}`); return true
}
/* ---- 设置 / 资料 ---- */
export function setTheme(theme) {
  state.settings.theme = theme
  document.documentElement.dataset.theme = theme
  save(); toast(`外观已切换：${THEMES.find(t => t.key === theme)?.name || theme}`)
}
export function toggleSetting(key) {
  state.settings[key] = !state.settings[key]; save()
  if (key === 'sound' && state.settings.sound) beep('match')
}
/** 周报开关：读侧按「未显式关闭即开」处理，所以写侧必须落成明确的布尔值 */
export function setWeeklyReport(v) { state.settings.weeklyReport = !!v; save() }
/** AI 设置写入（enabled/provider/endpoint/model/apiKey），仅落本机 */
export function setAi(patch) {
  const ai = state.settings.ai || (state.settings.ai = {})
  Object.assign(ai, patch)
  if (patch.endpoint !== undefined || patch.model !== undefined) ai.provider = patch.provider || 'custom'
  save(); emit()
}
/** 选择内置模型：联动写入 endpoint/model；自定义时保留用户已填地址 */
export function pickAiProvider(key) {
  const p = AI_PROVIDERS.find(x => x.key === key)
  if (!p) return setAi({ provider: 'custom' })
  setAi({ provider: p.key, endpoint: p.endpoint, model: p.model })
}
export function setFont(v) { state.settings.font = v; save() }
export function saveProfile(name, sig) {
  if (!name.trim()) { toast('昵称不能为空'); return false }
  state.me.name = name.trim(); state.me.signature = sig.trim(); save(); pop(); toast('资料已保存'); return true
}
export function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mailmessage-data.json'; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast('已导出 JSON 快照')
}
export function enterDemo(reset) {
  if (reset) { state = seed(); toast('已重置为初始数据') }
  state.entered = true; save()
  ui.stack = [{ name: 'main', params: { tab: 'chats' } }]; ui.navDir = 'push'; emit()
  scheduleIncoming(true)
}

/* PC 客户端首启引导：直接进真实邮箱模式，先起名字再绑定；不带任何演示数据（live 首启即空库） */
export function beginPcSetup() {
  setMode('live')
  // 关键：此刻内存里的 state 还是 demo 库（含种子会话），直接 save 会把演示数据写进 live 库。
  // 以全新空库起步，只保留外观设置；me 用占位空名，等用户在起名页填写
  const fresh = seed()
  fresh.settings = state.settings
  fresh.me = { name: '', mailId: '', signature: '', avatarColor: AV_COLORS[0], avatarEmoji: '📮' }
  fresh.entered = true
  fresh.accounts = []; fresh.contacts = []; fresh.threads = []; fresh.feeds = []; fresh.ads = []; fresh.todos = []; fresh.ignored = []
  state = fresh; save()
  ui.stack = [{ name: 'main', params: { tab: 'chats' } }, { name: 'setupName', params: {} }]
  ui.navDir = 'push'; emit()
  liveRefresh().catch(() => { /* 服务未启动的错误由绑定页如实报出 */ })
}
export function setupNamed(name, sig) {
  if (!name.trim()) { toast('先给自己起个名字吧'); return false }
  state.me.name = name.trim(); state.me.signature = (sig || '').trim()
  if (!state.me.mailId) state.me.mailId = 'youxin_' + Math.random().toString(36).slice(2, 8)
  save()
  // 起名页原地换成绑定页：绑定成功后 pop 即回到主界面，不回起名页
  const top = ui.stack[ui.stack.length - 1]
  if (top && top.name === 'setupName') ui.stack[ui.stack.length - 1] = { name: 'bindLive', params: {} }
  else ui.stack.push({ name: 'bindLive', params: {} })
  ui.navDir = 'push'; emit()
  return true
}
export function logout() {
  localStorage.removeItem(keyFor()); state = seed()
  document.documentElement.dataset.theme = state.settings.theme
  ui.stack = [{ name: 'login', params: {} }]; ui.navDir = 'pop'; ui.typingThread = null; emit()
}
/* ---- 模拟来信（进入后 ~18s） ---- */
let incomingScheduled = false
export function scheduleIncoming(force) {
  if (incomingScheduled && !force) return
  incomingScheduled = true
  setTimeout(() => {
    if (getMode() === 'live') return
    if (!state.entered) return
    const c = contact('c6'); if (!c) return
    let t = state.threads.find(x => x.type === 'single' && x.peer === 'c6')
    if (!t) { t = { id: uid(), type: 'single', peer: 'c6', pinned: false, muted: false, unread: 0, draft: '', account: 'a2', messages: [] }; state.threads.unshift(t) }
    t.messages.push({ id: uid(), from: 'c6', subject: '给你寄了张明信片 📮', body: '路过邮局看到一张西径山红叶的明信片，顺手给你寄了，预计三天到。周六徒步记得带上相机！', ts: now(), attachments: [], account: t.account || 'a2' })
    const inChat = topView().name === 'chat' && topView().params.id === t.id
    if (!inChat) t.unread++
    save(); beep('recv')
    // 演示模式同样守规则：被延后的会话来了新信就提前恢复，不能让它一直藏着
    if (isSnoozed(t.id)) { restoreSnoozed(t.id); toast(`📬「${threadName(t)}」来了新邮件，已提前恢复`) }
    if (state.settings.notify && !inChat) toast(`📬 顾青 发来新邮件（${acctLabel(acctOf(t))} 邮箱）：给你寄了张明信片 📮`)
  }, 18000)
}

/* ---------- 稍后处理（Snooze）：会话从收件箱收起，到点自动归队；延后期间来新信则提前唤醒 ---------- */
const atNext = (hour, minDays = 0) => {
  const d = new Date(); d.setDate(d.getDate() + minDays); d.setHours(hour, 0, 0, 0)
  if (d.getTime() <= now()) d.setDate(d.getDate() + 1)
  return d.getTime()
}
const nextWeekdayAt = (wd, hour) => {
  const d = new Date(); d.setHours(hour, 0, 0, 0)
  let diff = (wd - d.getDay() + 7) % 7
  if (!diff && d.getTime() <= now()) diff = 7
  d.setDate(d.getDate() + diff); return d.getTime()
}
export const SNOOZE_SLOTS = [
  { key: 'tonight', text: '今晚 19:00', at: () => atNext(19) },
  { key: 'morning', text: '明早 8:00', at: () => atNext(8, 1) },
  { key: 'sat', text: '周六 9:00', at: () => nextWeekdayAt(6, 9) },
  { key: 'mon', text: '下周一 9:00', at: () => nextWeekdayAt(1, 9) },
]
export function isSnoozed(tid) { return (state.snoozed || []).some(s => s.tid === tid && s.until > now()) }
export function snoozeThread(tid, slotKey) {
  const t = thread(tid); if (!t) return null
  const slot = SNOOZE_SLOTS.find(s => s.key === slotKey); if (!slot) return null
  const until = slot.at()
  state.snoozed = [...(state.snoozed || []).filter(s => s.tid !== tid), { tid, until, label: slot.text, at: now() }]
  save(); emit()
  return { until, label: slot.text }
}
export function restoreSnoozed(tid) {
  if (!(state.snoozed || []).some(s => s.tid === tid)) return false
  state.snoozed = (state.snoozed || []).filter(s => s.tid !== tid)
  save(); emit(); return true
}
/** 到点释放，返回被唤醒的线程列表（供调用方弹提示/通知） */
export function releaseDueSnoozed() {
  const due = (state.snoozed || []).filter(s => s.until <= now())
  if (!due.length) return []
  const ids = new Set(due.map(s => s.tid))
  state.snoozed = (state.snoozed || []).filter(s => !ids.has(s.tid))
  save(); emit()
  return due.map(s => thread(s.tid)).filter(Boolean)
}
/** 延后中的会话收到新邮件 → 提前恢复（藏不住正在等你的信）；由 alertIncoming 在拿到 fresh 后调用 */
export function wakeSnoozed(accountId, fresh) {
  const snoozedIds = new Set((state.snoozed || []).map(s => s.tid))
  if (!snoozedIds.size) return
  const woke = (fresh || []).filter(t => snoozedIds.has(t.id))
  if (!woke.length) return
  state.snoozed = (state.snoozed || []).filter(s => !woke.some(t => t.id === s.tid))
  for (const t of woke) toast(`📬「${threadName(t)}」来了新邮件，已提前恢复`)
  save(); emit()
}

/* ================= 每周邮件周报（本机定时：周五 18:00 后触发，错过则下次启动/周期检查时补） ================= */
/** 以「最近一个周五 18:00」为一期；跨过这个点后 index 会变，用它防止同一期重复发 */
export function weeklyIndex(ts = now()) {
  const d = new Date(ts)
  const dow = (d.getDay() + 6) % 7 // 周一=0 … 周五=4
  const fri = new Date(d); fri.setDate(fri.getDate() + (4 - dow)); fri.setHours(18, 0, 0, 0)
  if (fri.getTime() > d.getTime()) fri.setDate(fri.getDate() - 7)
  return Math.floor(fri.getTime() / DAY)
}
/** 近 7 天滚动窗口的收/发/欠回/附件数（只统计本机已同步到的邮件） */
export function computeWeeklyStats(ts = now()) {
  const end = ts, start = end - 7 * DAY
  let received = 0, sent = 0, attachments = 0
  for (const t of state.threads) for (const m of t.messages || []) {
    if (!(m.ts >= start && m.ts <= end)) continue
    if (m.from === 'me') sent++
    else { received++; attachments += (m.attachments || []).length }
  }
  // 欠回：会话最后一封来自对方（我尚未回复）
  const pendingReply = state.threads.filter(t => {
    const m = lastMsg(t)
    return m && m.from !== 'me'
  }).length
  return { start, end, received, sent, pendingReply, attachments }
}
/** 到点且本期未发过 → 生成并提示；force 供手动按钮忽略去重。返回报告或 null */
export function runWeeklyReport(force = false) {
  if (state.settings.weeklyReport === false) return null
  const wk = weeklyIndex()
  if (!force && ui.weeklyWeek === wk) return null
  const stats = computeWeeklyStats()
  if (!force && stats.received + stats.sent === 0) return null // 空窗口不发无意义的 0 报告
  ui.weeklyWeek = wk
  ui.weekly = { ...stats, sentAt: now() }
  save(); emit()
  const body = `收到 ${stats.received} · 发出 ${stats.sent} · 待回 ${stats.pendingReply} · 附件 ${stats.attachments}`
  toast(`📊 每周邮件周报：${body}`)
  systemNotify({ title: '邮信 · 每周邮件周报', body })
  return ui.weekly
}

/* ================= AI（opt-in，默认关闭；密钥仅存本机，正文仅在用户主动点击时外发到用户自己填的接口） ================= */
export function aiReady() {
  const ai = state.settings.ai || {}
  return !!(ai.enabled && ai.apiKey && ai.endpoint)
}
/** 统一的 OpenAI 兼容对话请求：经本机服务代理转发（与 RSS/小工具同构），浏览器不直连模型接口——
    Agnes 这类无 CORS 头的端点在浏览器必挂（实测 Failed to fetch），移动端 WebView 同理；
    服务端做 https/内网地址校验与 60s 超时。30s 前端兜底，错误沿用 req 的 code/hint 体系 */
async function aiChat(ai, messages) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
  let timedOut = false
  const timer = ctl && setTimeout(() => { timedOut = true; ctl.abort() }, 30000)
  try {
    const data = await req('/ai/chat', {
      method: 'POST',
      body: { endpoint: ai.endpoint, model: ai.model || 'deepseek-chat', apiKey: ai.apiKey, messages },
      signal: ctl ? ctl.signal : undefined,
    })
    if (!data || !data.text) throw new Error('接口没有返回内容')
    return String(data.text).trim()
  } catch (e) {
    if (timedOut) throw new Error('生成超时，请稍后重试')
    throw e
  } finally {
    if (timer) clearTimeout(timer)
  }
}
/** 近 24h 来信正文片段（最多 10 封 × 240 字） */
export function aiDigestInput() {
  const cutoff = now() - DAY
  const rows = []
  for (const t of state.threads) for (const m of t.messages || []) {
    if (m.from === 'me' || !(m.ts >= cutoff)) continue
    rows.push(`【${threadName(t)}】${m.subject || '(无主题)'}\n${String(m.body || '').replace(/\s+/g, ' ').trim().slice(0, 240)}`)
    if (rows.length >= 10) break
  }
  return { text: rows.join('\n\n'), count: rows.length }
}
/** 生成摘要：结果写回 ui.aiDigest={pending?,ts,title,body,count,error?} */
export async function runAiDigest() {
  const ai = state.settings.ai || {}
  if (!ai.enabled) { ui.aiDigest = { error: 'AI 速览未开启：请在「设置 · AI」打开并填写接口与密钥' }; emit(); return ui.aiDigest }
  if (!ai.apiKey || !ai.endpoint) { ui.aiDigest = { error: '还缺接口地址或密钥' }; emit(); return ui.aiDigest }
  const input = aiDigestInput()
  if (!input.count) { ui.aiDigest = { error: '近 24 小时没有新邮件可总结' }; emit(); return ui.aiDigest }
  ui.aiDigest = { pending: true, ts: now() }; emit()
  const prompt = `你是邮箱助手。请用中文把下面 ${input.count} 封近 24 小时的来信总结成「一屏速览」：3~6 条要点，每条一句话，标出需要回复的；不要输出多余开场白。\n\n${input.text}`
  try {
    const text = await aiChat(ai, [{ role: 'system', content: '你是简洁的邮件摘要助手。' }, { role: 'user', content: prompt }])
    ui.aiDigest = { ts: now(), title: `近 24 小时 · ${input.count} 封来信`, body: text, count: input.count }
  } catch (e) {
    ui.aiDigest = { ts: now(), error: `生成失败：${(e && e.message) || e}` }
  }
  save(); emit()
  return ui.aiDigest
}

/* ---------- 写信 AI 助手（同一套 AI 设置；结果进 ui.aiCompose，点「采用」才落稿） ---------- */
const AI_COMPOSE_MODES = {
  write: { label: '✨ 帮我写', system: '你是邮件写作助手，语气自然、礼貌、简洁。只输出邮件正文，不要解释。' },
  polish: { label: '✨ 润色', system: '你是文字润色助手。保持原意与语气，只输出润色后的正文。' },
  shorten: { label: '✨ 精简', system: '你是文字精简助手。压缩到 80 字以内，保留关键信息，只输出正文。' },
}
export async function runAiCompose(mode) {
  const ai = state.settings.ai || {}
  if (!aiReady()) { ui.aiCompose = { error: 'AI 未开启或缺密钥：请在「设置 · AI」里开启并填好密钥' }; emit(); return ui.aiCompose }
  const cfg = AI_COMPOSE_MODES[mode]
  if (!cfg) return null
  const draft = ui.draft || {}
  const body = String(draft.body || '').trim()
  const toList = (draft.to || []).map(id => { const c = contact(id); return c ? `${c.name}<${c.email}>` : id }).join('、')
  let prompt
  if (mode === 'write') {
    const base = body ? `\n草稿要点：\n${body.slice(0, 500)}` : ''
    prompt = `请根据以下信息起草一封中文邮件正文（200 字以内，直接给正文）：\n主题：${draft.subject || '(未定)'}\n收件人：${toList || '(待定)'}${base}`
  } else {
    if (!body) { ui.aiCompose = { error: mode === 'polish' ? '先写点内容再润色' : '先写点内容再精简' }; emit(); return ui.aiCompose }
    prompt = mode === 'polish' ? `请润色下面这封邮件的正文：\n\n${body}` : `请精简下面这封邮件的正文，80 字以内：\n\n${body}`
  }
  ui.aiCompose = { pending: true, mode, ts: now() }; emit()
  try {
    const text = await aiChat(ai, [{ role: 'system', content: cfg.system }, { role: 'user', content: prompt }])
    ui.aiCompose = { mode, ts: now(), origin: body, text }
  } catch (e) {
    ui.aiCompose = { mode, ts: now(), error: `生成失败：${(e && e.message) || e}` }
  }
  save(); emit()
  return ui.aiCompose
}
/** 采用 AI 结果：覆盖正文，回到编辑态 */
export function applyAiCompose() {
  const d = ui.aiCompose
  if (!d || !d.text) return
  ui.draft.body = d.text; ui.aiCompose = null
  save(); emit()
}
export function discardAiCompose() { ui.aiCompose = null; emit() }

/* ================= live 模式：API 路由 + SSE 驱动 ================= */
let liveEventsClose = null
const liveStatus = {} // account id → ready/syncing/offline/reauth（来自 GET /accounts 与 SSE）
const liveAcct = () => scopeAcct() || primaryAcct()
// 到件通知按账号各有一套基线：切到从没拉过的账号，它的历史信不是新信（否则一换范围就被自己的旧邮件轰炸）
const inboundByAcct = new Map()
const trackerFor = id => {
  if (!inboundByAcct.has(id)) inboundByAcct.set(id, createInboundTracker())
  return inboundByAcct.get(id)
}
function liveSyncUi() { const a = liveAcct(); ui.sync = a ? (liveStatus[a.id] || 'syncing') : (state.accounts.length ? 'offline' : null) }
const THREAD_PAGE = 20
/** silent：撤销删除/恢复这类「我们自己动过的刷新」——本地第一次见到 ≠ 刚刚到件，
 *  把用户刚恢复的信当成新邮件弹横幅、响提示音是骗人 */
async function liveFetchThreads(accountId, { silent = false } = {}) {
  const data = await req(`/threads?${new URLSearchParams({ account: accountId, limit: String(THREAD_PAGE) })}`)
  const others = state.threads.filter(t => t.account !== accountId) // 保留其他账号已拉取的线程及其 overlay
  const mine = state.threads.filter(t => t.account === accountId)
  const ids = new Set(data.threads.map(x => x.id))
  // 一次只回一页：已翻出来的更老会话与本地独有线程不在这页里，按 id 接回去
  // （否则来一封新信触发的增量刷新会把用户翻页看到的历史会话整片抹掉）
  const known = mine.filter(t => !ids.has(t.id))
  Object.assign(state, hydrate(state, { accounts: state.accounts, threads: [...others, ...data.threads, ...known], contacts: data.contacts }))
  state.threads = keepLocalOnly(mine, state.threads) // 已发送只在连接时全量拉，本地新发会话不得被这次增量抹掉
  ui.threadCursor = { account: accountId, before: data.nextCursor || null, hasMore: !!data.hasMore }
  if (!silent) alertIncoming(accountId)
}
export function stopLive() { if (liveEventsClose) { liveEventsClose(); liveEventsClose = null } }
export const liveStatusOf = id => liveStatus[id] || null
/** 重新拉取账号 + 当前范围线程（绑定/解绑/离线重试后调用）；失败抛给调用方归一 */
export async function liveRefresh() {
  inboundByAcct.clear() // 绑定/解绑/换凭据之后一切从头算基线：这一轮拉到的都是历史，不该响
  const accounts = await req('/accounts')
  accounts.forEach(a => { liveStatus[a.id] = a.status })
  // 缺陷修正：这里按「服务端为准」清空线程，可服务端只回当前账号的信，本地独有线程（还没发出草稿的会话、
  // 已发送未回显的新会话）在这一刻无处可回 → 写草稿时刷新一下页面，整条草稿就消失了。先原样接进 hydrate，
  // 下面的 liveFetchThreads 再按 id 与服务端结果自然合并（keepLocalOnly 只补服务端没有的）
  const localOnly = keepLocalOnly(state.threads, [])
  Object.assign(state, hydrate(state, { accounts, threads: localOnly, contacts: [] }))
  if (state.filter !== 'all' && !state.accounts.some(a => a.id === state.filter)) state.filter = 'all'
  const cur = liveAcct()
  if (cur) { try { await liveFetchThreads(cur.id) } catch (e) { liveStatus[cur.id] = 'offline' } }
  try { await liveFetchFeeds() } catch (e) { /* 订阅拉取失败不打断邮件主流程；离线时保持本地已有订阅 */ }
  liveSyncUi(); save()
}
export function liveRetry() {
  ui.sync = 'syncing'; emit()
  return liveRefresh().catch(() => { ui.sync = 'offline'; emit() })
}
/** 翻旧会话：游标取的是更老的一页，按 id 去重接在后面。
 *  这条路径绝不走 alertIncoming ——「本地第一次见到」不等于「刚刚到件」，翻个页就弹一串到件横幅是骗人 */
export async function loadMoreThreads() {
  if (getMode() !== 'live') return
  const a = liveAcct()
  const c = ui.threadCursor
  if (!a || !c || c.account !== a.id || !c.hasMore || ui.loadingMore) return
  ui.loadingMore = true; emit()
  try {
    const data = await req(`/threads?${new URLSearchParams({ account: a.id, limit: String(THREAD_PAGE), before: String(c.before || '') })}`)
    Object.assign(state, hydrate(state, { accounts: state.accounts, threads: mergeOlderThreads(state.threads, data.threads), contacts: data.contacts }))
    ui.threadCursor = { account: a.id, before: data.nextCursor || null, hasMore: !!data.hasMore }
    save()
  } catch (e) {
    toast(e.hint || e.message || '加载更多失败，请稍后重试')
  } finally { ui.loadingMore = false; emit() }
}
/** 「加载更多会话」是否可点：游标必须属于当前范围的账号（切了邮箱，旧游标是别的箱的翻页位置，接不上） */
export function canLoadMoreThreads() {
  const a = liveAcct()
  const c = ui.threadCursor
  return getMode() === 'live' && !!a && !!c && c.account === a.id && !!c.hasMore
}
/* ---------- 服务端搜索（live 独有）：先问服务商 IMAP SEARCH，覆盖 30 天同步窗口之外的信；
   服务商答不了由服务端回落缓存并在 source 里如实标注，界面据此说明搜索范围 ---------- */
const SEARCH_PAGE = 20
export function setSearch(v) {
  ui.search = v
  clearTimeout(searchTimer)
  if (getMode() !== 'live') { emit(); return }
  const q = String(v || '').trim()
  const top = topView()
  // 通讯录页仍走本地名称匹配（服务端搜的是邮件，不是人名）；只有邮件标签页要问服务商
  if (top.name !== 'main' || (top.params.tab || 'chats') !== 'chats') { emit(); return }
  if (!q) { ui.searchHits = null; ui.searchSource = ''; ui.searchErr = ''; ui.searching = false; ui.searchHasMore = false; emit(); return }
  ui.searching = true; ui.searchErr = ''
  emit()
  searchTimer = setTimeout(() => { runLiveSearch(q) }, 400)
}
async function runLiveSearch(q, offset = 0) {
  const seq = ++searchSeq
  const params = { q, limit: String(SEARCH_PAGE) }
  if (offset > 0) params.offset = String(offset)
  if (state.filter !== 'all') params.account = state.filter // 不带 account = 「全部邮箱」：服务端逐账号搜再按时间合并
  try {
    const data = await req('/search?' + new URLSearchParams(params))
    if (seq !== searchSeq || q !== ui.search.trim()) return // 关键词已换：这一轮的结论不作数
    const hits = data.hits || []
    ui.searchHits = offset > 0 ? [...(ui.searchHits || []), ...hits] : hits
    ui.searchHasMore = !!data.hasMore
    ui.searchSource = data.source || ''
    ui.searchErr = ''
  } catch (e) {
    if (seq !== searchSeq || q !== ui.search.trim()) return // 关键词已换：这一轮的失败也不是当前的问题
    if (!offset) ui.searchHits = null
    ui.searchErr = e.hint || e.message || '搜索失败，请稍后重试'
  } finally {
    if (seq === searchSeq) { ui.searching = false; emit() }
  }
}
export function searchMore() {
  const q = ui.search.trim()
  if (getMode() !== 'live' || !q || ui.searching || !ui.searchHasMore) return
  ui.searching = true; emit()
  return runLiveSearch(q, (ui.searchHits || []).length)
}
/** 点开搜索命中：已在同步缓存里的直接开它所属会话；窗口外那封本地没有 → 按 UID 取回整封再开 */
export async function openSearchHit(hit) {
  if (getMode() !== 'live' || !hit) return
  const local = threadIdOfHit(state.threads, hit)
  if (local) { openChat(local); return }
  const account = hit.account || (liveAcct() || {}).id
  if (!account) { toast('找不到这封邮件属于哪个邮箱，请重新绑定后再试'); return }
  if (ui.openingHit) return
  ui.openingHit = hit.messageId; emit()
  try {
    const data = await req(`/messages/open?${new URLSearchParams({ account, folder: String(hit.folder || ''), uid: String(hit.uid) })}`)
    const t = data && data.thread
    if (!t) { toast('这封邮件取回失败，请在邮箱网页端查看'); return }
    Object.assign(state, hydrate(state, { accounts: state.accounts, threads: [...state.threads.filter(x => x.id !== t.id), t], contacts: [] }))
    save()
    openChat(t.id)
  } catch (e) {
    toast(e.hint || e.message || '这封邮件取回失败，请稍后重试')
  } finally { ui.openingHit = null; emit() }
}
/** live 附件按需取字节（blob）。store 只管取，预览还是存盘由视图决定；错误归一后抛给调用方 toast。
    消息上的 uid/folder 与附件上的 part 都是服务端 BODYSTRUCTURE 给的编号，缺一即不可下载（demo 附件就没有） */
export const openAttachment = (msg, att) => fetchAttachment({
  account: msg.account || (liveAcct() || {}).id, folder: msg.folder, uid: msg.uid, part: att.part,
})
/** 全部邮件的附件聚合（跨会话、按时间倒序）：文件页的数据源。
    条目原样来自消息（{name,size,type?,part?}）；demo/旧数据没有 part，视图据此区分「可下载」与「仅演示」。 */
export function allAttachments() {
  const out = []
  for (const t of state.threads) {
    for (const m of t.messages || []) {
      for (const a of m.attachments || []) out.push({ att: a, msg: m, thread: t })
    }
  }
  return out.sort((x, y) => ((y.msg.ts || 0) - (x.msg.ts || 0)))
}
async function bootLive() {
  // 门禁先问一句：非本机来源在拿到会话之前，连 SSE 都不该去敲（服务端回 403，白重试一轮）
  const g = await gateProbe()
  if (isGated(g)) return
  startLive()
}
function startLive() {
  ui.sync = 'syncing'; emit()
  const pull = async () => { const a = liveAcct(); if (!a) return; try { await liveFetchThreads(a.id); emit() } catch (e) { /* 下次事件/重连再拉 */ } }
  // 先订阅 SSE 再首拉：服务未启动时也能经 sync-status 事件自动恢复
  liveEventsClose = events({
    onMail: pull,
    // 缺陷修正：SSE 建连前服务端发出的事件不会补发（页面刚重载、断网重连）→ 新邮件要等下一个事件才上屏。
    // 连接建立成功即补拉一次对齐，不依赖「恰好没有事件落在空窗期」
    onOpen: pull,
    onStatus: s => {
      if (!s || !s.account) return
      const prev = liveStatus[s.account]
      liveStatus[s.account] = s.status; liveSyncUi(); emit()
      // 页面恰好在「同步中」窗口里加载完：这一轮拉到的是旧快照，服务端随后取回的新邮件不会再发 mail-new（增量已在那轮吃掉）。
      // 状态由非 ready 翻回 ready 就是缺失的对齐信号，补拉一次；只认翻边沿，故不会每轮心跳重拉
      if (s.status === 'ready' && prev && prev !== 'ready' && (liveAcct() || {}).id === s.account) {
        trackerFor(s.account).reset() // 这一拉是补齐基线，不是「刚刚到件」：开机时同步中的历史信不该弹横幅
        pull()
      }
    },
    onReauth: s => { if (s && s.account) liveStatus[s.account] = 'reauth'; liveSyncUi(); emit() },
    onGateError: gateRecheck,
  })
  liveRefresh().catch(() => { ui.sync = 'offline'; emit() })
}

/* ---------- 到件通知（仅 live；demo 的模拟来信走 scheduleIncoming，两条路互不干扰） ---------- */
const hasNotif = () => typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function'
/** 供设置页如实描述环境：iOS 非 HTTPS、无痕策略、老浏览器都会让 Notification 缺席 —— 那是「不支持」，不是「用户关了」 */
export const notifPermState = () => permState({ supported: hasNotif(), permission: hasNotif() ? Notification.permission : null })
export function systemNotify(p, t) {
  if (!state.settings.desktopNotif || notifPermState() !== PERM.GRANTED) return
  try {
    const n = new Notification(p.title, { body: p.body, tag: p.tag }) // tag=会话 id：同会话的新信替换旧通知，不堆一串
    n.onclick = ev => { ev.preventDefault(); window.focus(); openChat(t ? t.id : p.threadId); n.close() }
  } catch (e) {
    // Android Chrome 要求经 ServiceWorker 才能构造通知：静默降级，应用内横幅与提示音照旧
  }
}
/** 一轮拉取里新出现的入站信 → 按会话聚合成一条提示。未读计数不在这儿动：服务端每轮都下发真实 unread */
function alertIncoming(accountId) {
  if (getMode() !== 'live') return
  const fresh = trackerFor(accountId).diff(state.threads.filter(x => x.account === accountId))
  if (!fresh.length) return
  wakeSnoozed(accountId, fresh)
  const top = topView()
  const openThreadId = top.name === 'chat' ? top.params.id : null
  const plan = planOf(fresh, state.threads, threadName)
    .filter(p => shouldAlert({ notify: state.settings.notify, openThreadId, threadId: p.threadId }))
  if (!plan.length) return
  beep('recv') // 一轮只响一声，三封来信不该哒哒哒三下
  for (const p of plan) {
    const t = thread(p.threadId)
    const lab = acctLabel(t ? acctOf(t) : null)
    toast(`📬 ${p.title}${lab ? `（${lab} 邮箱）` : ''}：${p.body}`)
    systemNotify(p, t)
  }
}
/** 系统通知开关：只在用户主动打开时才请求权限（绝不在加载时抢弹窗） */
export async function setDesktopNotif(on) {
  if (!on) { state.settings.desktopNotif = false; save(); toast('已关闭系统通知，应用内横幅照旧'); return 'off' }
  const p = notifPermState()
  if (p === PERM.UNSUPPORTED) { toast('当前浏览器环境不支持系统通知 · 需在 HTTPS 或本机 127.0.0.1 下使用，iOS 请「添加到主屏幕」后在系统设置里允许'); return 'unsupported' }
  if (p === PERM.DENIED) { toast('浏览器已拒绝通知权限 · 请在地址栏的站点设置里改回「允许」（应用内横幅与提示音不受影响）'); return 'denied' }
  let granted = p === PERM.GRANTED
  if (p === PERM.PROMPT) {
    try { granted = (await Notification.requestPermission()) === 'granted' } catch (e) { granted = false }
  }
  state.settings.desktopNotif = granted
  save()
  toast(granted ? '已开启系统通知：新邮件到达时弹系统横幅' : '未获得通知权限，已保持关闭')
  return granted ? 'granted' : 'denied'
}

/* ---------- 远程访问门禁（仅 live；demo 恒 open，见 gate.js） ---------- */
/** 问一次 /auth/status 并落定 ui.gate。服务没起来时按 open 处理：那是离线问题，不能伪装成「未授权」把登录页糊上去 */
export async function gateProbe() {
  let g = GATE.OPEN
  try { const s = await req('/auth/status'); g = gateStateOf(s) } catch (e) { /* NETWORK / 老版本服务无此接口：不拦 */ }
  ui.gate = g; emit()
  return g
}
/** 登录：成功即接管 SSE 与首拉；失败把归一错误原样交回视图（口令错 / 锁定期 hint 不同，视图要说不同的话）
 *   响应里的 token 是移动端壳（无 cookie）唯一的会话凭据，必须落 localStorage */
export async function gateUnlock(password) {
  try {
    const r = await req('/auth/login', { method: 'POST', body: { password } })
    if (r && r.token) setToken(r.token)
  } catch (e) { return e }
  ui.gate = GATE.OPEN
  if (!liveEventsClose) startLive()
  else await liveRefresh().catch(() => { ui.sync = 'offline' })
  return null
}
/** 退出本机登录：吊销会话后重新问状态——电脑本机免登录，所以本机上按这一下不会把自己关在门外。
 *   跨端 token 一并清掉：留着也只会被服务端当无效会话拒掉 */
export async function gateSignOut() {
  await req('/auth/logout', { method: 'POST' }).catch(() => { /* 会话本来就没了：结果一致 */ })
  setToken('')
  stopLive()
  const g = await gateProbe()
  if (!isGated(g)) startLive()
  return g
}
/** 会话没了 / 电脑上撤了口令 / 进了锁定窗口：先问清楚再动手。
    问出「被拦」才拆掉 SSE（否则网络抖动会把退避重连打回 1s 重来，等于自己制造重连风暴） */
async function gateRecheck() {
  if (getMode() !== 'live' || isGated(ui.gate)) return
  const g = await gateProbe()
  if (isGated(g)) { stopLive(); toast('远程访问会话已结束，请重新登录') }
}
// 请求层撞上门禁码（401/403）即复核一次；SSE 断流读不到状态码，也走同一条路分辨
onGate(gateRecheck)

/* ================= live 发附件：字节只活在内存里 =================
   草稿会随 state 落 localStorage（pop() 存 draftData.attachments），base64 混进去一次就可能撑爆配额、
   连带整份草稿写不进去。所以附件条目只存 {fid,name,size}，真字节放这张表；
   页面刷新后 fid 取不到字节 → 发送前挡下并让人重加，而不是静默发出一封少附件的信。
   上限与服务端同口径（server/attachment.mjs）：本地先拦，省一趟注定失败的 10MB 上行。 */
const MAX_SEND_BYTES = 10 * 1024 * 1024, MAX_SEND_COUNT = 10
export const ATT_LIMITS = { maxBytes: MAX_SEND_BYTES, maxCount: MAX_SEND_COUNT }
const uiFiles = new Map() // fid → base64
const readB64 = f => new Promise((res, rej) => {
  const r = new FileReader()
  r.onload = () => { const s = String(r.result); res(s.slice(s.indexOf(',') + 1)) } // data:<mime>;base64,<payload>
  r.onerror = () => rej(r.error || new Error('read'))
  r.readAsDataURL(f)
})
// 单文件校验并读成内存条目（写进 uiFiles）；失败返回 null（错误已 toast）。写信与会话回复共用
export async function fileToEntry(f) {
  if (!f.size) { toast(`「${f.name}」是空文件，已跳过`); return null }
  if (f.size > MAX_SEND_BYTES) { toast(`「${f.name}」超过 ${fmtSize(MAX_SEND_BYTES)} 上限，请压缩后重试`); return null }
  try {
    const fid = uid()
    uiFiles.set(fid, await readB64(f))
    return { fid, name: f.name, size: fmtSize(f.size), bytes: f.size, type: f.type || '' }
  } catch {
    uiFiles.delete(fid)
    toast(`「${f.name}」读取失败，请重试`)
    return null
  }
}
// 从任意清单里移除一条附件（含释放内存字节）
export function dropFileEntry(a) { if (a?.fid) uiFiles.delete(a.fid) }
export async function pickFiles(fileList) {
  const files = Array.from(fileList || [])
  if (!files.length) return true
  if (ui.draft.attachments.length + files.length > MAX_SEND_COUNT) { toast(`一次最多添加 ${MAX_SEND_COUNT} 个附件`); return false }
  let total = ui.draft.attachments.reduce((s, a) => s + (a.bytes || 0), 0)
  let added = 0
  for (const f of files) {
    if (total + f.size > MAX_SEND_BYTES) { toast(`附件总大小超过 ${fmtSize(MAX_SEND_BYTES)} 上限，后面的附件未添加`); break }
    const entry = await fileToEntry(f)
    if (entry) { ui.draft.attachments.push(entry); total += f.size; added++ }
  }
  if (added) { emit(); toast(`已添加 ${added} 个附件`) }
  return added > 0
}
export function dropAttach(i) {
  const [a] = ui.draft.attachments.splice(i, 1)
  dropFileEntry(a)
  emit()
}
// 上行用的附件条目；list 缺省取写信草稿。返回 null 表示有附件已在刷新中丢了字节，须拦下这次发送
function outboundAttachments(list = ui.draft.attachments) {
  const out = []
  for (const a of list) {
    const content = a.fid ? uiFiles.get(a.fid) : undefined
    if (!a.fid) continue // demo 池子里的假附件（live 模式选不到它，防御性跳过）
    if (!content) return null
    out.push({ name: a.name, content })
  }
  return out
}

async function liveSendMail() {
  const sendAcct = composeAcct()
  if (!sendAcct) { toast('请先绑定邮箱账号'); return false }
  if (!ui.draft.to.length) { toast('请先填写收件邮箱地址'); return false }
  // 收件人取地址：联系人被刷新改写时按 id 兜底（live 的 id 就是地址）；两者都不是地址即绝不发往随机串
  const addr = id => contact(id)?.email || (isEmail(id) ? id : '')
  const to = ui.draft.to.map(addr)
  const cc = ui.draft.cc.map(addr)
  if (to.concat(cc).some(x => !x)) { toast('收件人已失效，请重新填写收件人'); return false }
  const subject = ui.draft.subject.trim() || '(无主题)'
  const body = (ui.draft.body.trim() || '（空正文）') + '\n\n——\n' + state.me.signature
  const atts = outboundAttachments()
  if (atts === null) { toast('附件内容已失效（页面刷新过），请重新添加后再发送'); return false }
  let r
  ui.sending = true; emit()
  try { r = await req('/send', { method: 'POST', body: { account: sendAcct.id, to, cc, subject, body, ...(atts.length ? { attachments: atts } : {}) } }) }
  catch (e) { toast(e.hint || e.message || '发送失败'); return false } // 草稿保留（ui.draft / t.draftData 不动）
  finally { ui.sending = false; emit() }
  const t = findOrCreateThread([...new Set([...ui.draft.to, ...ui.draft.cc])], sendAcct.id)
  // 新建会话改用服务端线程 id 规则（account:根 Message-ID），已发送回显到达后合并为同一线程而非重复
  if (!t.messages.length && !String(t.id).startsWith(sendAcct.id + ':')) t.id = `${sendAcct.id}:${r.messageId}`
  const src = ui.draft.from ? thread(ui.draft.from) : null
  if (src && src !== t) { src.draft = ''; src.draftData = null }
  if (!t.messages.some(m => m.id === r.messageId)) t.messages.push({ id: r.messageId, from: 'me', subject, body, ts: now(), attachments: ui.draft.attachments.map(({ name, size }) => ({ name, size })), cc: [...ui.draft.cc], account: sendAcct.id }) // 补拉的已发送可能先到，按 Message-ID 去重
  t.draft = ''; t.draftData = null; t.unread = 0
  uiFiles.clear() // 字节已交给 SMTP：内存不留副本，气泡只保留 name/size（fid 随之失效，也不会有第二条草稿引用它）
  const strangerN = threadMembers(t).map(contact).filter(c => c && !c.saved).length
  ui.draft = { to: [], cc: [], subject: '', body: '', attachments: [], from: null }
  ui.rawTo = ''
  save(); beep('send')
  ui.stack = [{ name: 'main', params: { tab: 'chats' } }, { name: 'chat', params: { id: t.id } }]
  ui.navDir = 'push'; emit()
  toast(`邮件已发送 ✉️（${acctLabel(sendAcct)} 邮箱）`)
  if (strangerN) setTimeout(() => toast(`📭 ${strangerN} 个地址未存通讯录，可在会话顶部一键存入`), 1200)
  return true
}
async function liveReply(id, subject, body, all = false, atts = []) {
  const t = thread(id); if (!t) return false
  if (!body.trim()) { toast('写点什么再发送吧'); return false }
  const own = state.accounts.find(a => a.id === t.account)?.email || primaryAcct()?.email
  const last = lastMsg(t)
  // 收件人按「被回的那封信」的信头算，而不是整条会话的成员表：后者会把抄送的人也拉进收件人，
  // 且本地乐观追加的 me 信没有 to/cc，故成员表只作兜底（replyRecipients 内部处理）
  const members = threadMembers(t).map(cid => contact(cid)?.email || cid)
  const { to: toRaw, cc: ccRaw } = replyRecipients(last, own, all, members)
  // 出门前只留真地址：me 占位、联系人 id 之类的 token 一旦上行，服务商只回「没有收件人」，用户看不出所以然
  const to = toRaw.filter(isEmail)
  const cc = ccRaw.filter(isEmail)
  if (!to.length && !cc.length) { toast('找不到回复对象，请改用「写邮件」'); return false }
  const subj = subject.trim() || 'Re: (无主题)'
  const text = body.trim() + '\n\n——\n' + state.me.signature
  const outAtts = outboundAttachments(atts)
  if (outAtts === null) { toast('附件内容已失效（页面刷新过），请重新添加后再发送'); return false }
  let r
  ui.sending = true; emit()
  try {
    r = await req('/send', { method: 'POST', body: { account: t.account, to, cc, subject: subj, body: text, ...(last ? { inReplyTo: last.id, references: [last.id] } : {}), ...(outAtts.length ? { attachments: outAtts } : {}) } })
  } catch (e) { toast(e.hint || e.message || '发送失败'); return false } // 草稿保留（t.draft 不动）
  finally { ui.sending = false; emit() }
  if (!t.messages.some(m => m.id === r.messageId)) t.messages.push({ id: r.messageId, from: 'me', subject: subj, body: text, ts: now(), attachments: (atts || []).map(({ name, size }) => ({ name, size })), to, cc, account: t.account }) // 同上：已发送补拉先到则不重复追加；带上 to/cc，服务端回显前「回复全部」也有信头可依
  for (const a of atts || []) if (a.fid) uiFiles.delete(a.fid) // 字节已交给 SMTP，内存不留副本
  t.draft = ''
  save(); beep('send')
  return true
}

/* ================= 三方接入（广告 / 游戏 / 小程序 provider） ================= */
// 接入配置独立存 key：参数写坏只影响这一份配置，不污染业务数据快照（demo 种子与 mailmessage-h5-v1 原样不动）
const ADAPTER_KEY = 'mailmessage-h5-adapters-v1'
const ADAPTER_DEFAULT = {
  // mode=jd 时走本机服务端签名转发（secretkey 官方禁止入库，只存本机）；url 可留空
  ads: { provider: 'local', url: '', pid: '', reportUrl: '', label: '', mode: '', secret: '' },
  games: { provider: 'local', url: '', mode: '', key: '', label: '' },
  minis: { provider: 'local', url: '', jsConfigUrl: '', label: '' },
}
const ADAPTER_MAPPER = { ads: mapRemoteAd, games: mapRemoteGame, minis: mapRemoteMini }
const ADAPTER_PROVIDER = { ads: cfg => (cfg.provider === 'remote' ? remoteAds(cfg) : localAds), games: cfg => (cfg.provider === 'remote' ? remoteGames(cfg) : localGames), minis: cfg => (cfg.provider === 'remote' ? remoteMinis(cfg) : localMinis) }
let adapterCfg = (() => {
  try { return JSON.parse(localStorage.getItem(ADAPTER_KEY) || '') || {} } catch (e) { return {} }
})()
for (const k of Object.keys(ADAPTER_DEFAULT)) adapterCfg[k] = { ...ADAPTER_DEFAULT[k], ...(adapterCfg[k] || {}) }
export const adaptersOf = () => adapterCfg
export const adapterRemote = kind => adapterCfg[kind].provider === 'remote'
const providerOf = kind => ADAPTER_PROVIDER[kind](adapterCfg[kind])
export function setAdapter(kind, patch) {
  adapterCfg[kind] = { ...adapterCfg[kind], ...patch }
  try { localStorage.setItem(ADAPTER_KEY, JSON.stringify(adapterCfg)) } catch (e) {}
  ui.remote[kind] = []; ui.remote.error[kind] = ''
  emit()
  if (adapterCfg[kind].provider === 'remote') loadRemote(kind)
}
export async function loadRemote(kind) {
  const cfg = adapterCfg[kind]
  const isJd = kind === 'ads' && cfg.mode === 'jd'
  if (cfg.provider !== 'remote' || (isJd ? !cfg.key || !cfg.secret : !cfg.url) || ui.remote.loading === kind) return
  ui.remote.loading = kind; ui.remote.error[kind] = ''; emit()
  try {
    let arr, mapper = ADAPTER_MAPPER[kind]
    if (isJd) {
      // 京粉签名必须在本机服务端完成（secretkey 不出现在公网代码里），H5/公网部署无此服务不可用
      const origin = typeof location !== 'undefined' && location.origin ? location.origin : ''
      if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) throw new Error('京粉数据源需在电脑版中使用')
      const r = await fetch('/api/jd/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ appKey: cfg.key, secretKey: cfg.secret, siteId: cfg.pid }) })
      const text = await r.text()
      let j; try { j = JSON.parse(text) } catch (e) { throw new Error('本机服务返回了非 JSON 响应') }
      if (!r.ok) { const m = j && (j.message || (j.error && j.error.message)); throw new Error(m || ('HTTP ' + r.status)) }
      arr = extractJdList(j); mapper = mapJdGoods
    } else {
      const headers = { accept: 'application/json, application/xml, text/xml, */*' }
      if (cfg.key) headers.authorization = 'Bearer ' + cfg.key // 部分私有 JSON 源用 Bearer key；itch RSS 不需要
      const r = await fetch(cfg.url, { headers })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      const text = await r.text()
      if (/^\s*(<\?xml|<rss|<feed)/i.test(text)) {
        if (kind !== 'games' || cfg.mode !== 'itch') throw new Error('XML/RSS 数据源仅限「游戏 · itch.io」预设')
        if (typeof DOMParser === 'undefined') throw new Error('当前环境不支持 RSS 解析')
        const doc = new DOMParser().parseFromString(text, 'text/xml')
        arr = Array.from(doc.querySelectorAll('item,entry'))
        mapper = mapItchRssItem
      } else {
        const j = JSON.parse(text)
        arr = Array.isArray(j) ? j : (j && (j.ads || j.games || j.minis)) || []
      }
    }
    ui.remote[kind] = arr.map(mapper).filter(Boolean) // 坏素材逐条丢弃，不整批失败
    if (!ui.remote[kind].length) ui.remote.error[kind] = '接口可用但没有可用素材（字段不全已丢弃）'
  } catch (e) {
    ui.remote[kind] = []
    ui.remote.error[kind] = `素材拉取失败：${e.message}`
  } finally { ui.remote.loading = null; emit() }
}

/* ---- 广告 ---- */
// 广告按 id 取原始素材：本地读 state.ads，远端读已映射数组（远端才有 pid，用于计费上报）
export function adRawOf(id) {
  return state.ads.find(a => a.id === id) || ui.remote.ads.find(a => a.id === id) || null
}
export const adList = () => providerOf('ads').list({ state, scoped: scopedAds(), remote: ui.remote.ads })
  .filter(a => !state.dismissedAds.includes(a.id))
export const providerLabel = kind => providerOf(kind).label
export const adReport = (event, ad) => providerOf('ads').report(event, ad)
export function adOpen(ad) {
  adReport('click', ad)
  if (ad.landing) window.open(ad.landing, '_blank', 'noopener') // 联盟落地页新窗口；本地素材仍走原 Dialog
}
/* ---- 游戏 ---- */
export const gameList = () => providerOf('games').list({ state, remote: ui.remote.games })
export const gameById = id => gameList().find(g => g.id === id)
export const bestGame = id => (state.bestGame || {})[`${state.filter}|${id}`] ?? null
export function openGame(g) {
  if (g.kind === 'embed') { push('game', { id: g.id }); return }
  if (g.kind === 'link') { if (g.url) window.open(g.url, '_blank', 'noopener'); return } // 页面型交给系统浏览器
  if (g.play === 'memory') startMemory(); else push('reaction')
}
// 嵌入游戏的成绩回传（见 adapters.parseGameScore）：bestGame 按「邮箱范围 + 游戏」分别存
export function gameScore(msg) {
  const parsed = parseGameScore(msg)
  if (!parsed || !gameById(parsed.game)) return false // 只接受在册游戏的回传
  const key = `${state.filter}|${parsed.game}`
  const prev = (state.bestGame || {})[key]
  if (prev != null && prev <= parsed.score) return false
  ;(state.bestGame ||= {})[key] = parsed.score
  save()
  return true
}
/* ---- 小程序 ---- */
export const miniList = () => providerOf('minis').list({ state, remote: ui.remote.minis })
export const wxConfig = () => ui.wx
export const weappReady = () => weappUsable(ui.wx)
export function openMini(m) {
  if (m.kind !== 'weapp') { push(m.view); return }
  if (!weappReady()) toast(m.hint || '请在微信中打开本页以跳转小程序')
}
const loadJWeixin = () => new Promise((res, rej) => {
  if (window.wx) return res()
  const s = document.createElement('script')
  s.src = 'https://res.wx.qq.com/open/js/jweixin-1.6.0.js'
  s.onload = res
  s.onerror = () => rej(new Error('jweixin 脚本加载失败'))
  document.head.appendChild(s)
})
// 微信开放标签三要件：微信内 UA + 服务号签名 + JS 接口安全域名。缺任一都不得渲染成按不动的按钮
export async function wxSetup() {
  const cfg = adapterCfg.minis
  if (cfg.provider !== 'remote' || !isWeChat(navigator.userAgent) || ui.wx.done) return
  ui.wx = { done: true, ready: false, pending: true, reason: '' }; emit()
  try {
    const base = cfg.jsConfigUrl || '/api/wechat/config'
    const r = await fetch(base + (base.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(location.href.split('#')[0]))
    const j = await r.json()
    if (!j.ready) throw new Error(j.hint || j.reason || '签名服务未就绪')
    await loadJWeixin()
    window.wx.config({ debug: false, appId: j.appId, timestamp: j.timestamp, nonceStr: j.nonceStr, signature: j.signature, jsApiList: ['updateAppMessageShareData'], openTagList: ['wx-open-launch-weapp'] })
    window.wx.ready(() => { ui.wx = { done: true, ready: true, pending: false, appId: j.appId }; emit() })
    window.wx.error(() => { ui.wx = { done: true, ready: false, pending: false, reason: '微信签名校验失败：请核对本页域名是否已加入 JS 接口安全域名' }; emit() })
  } catch (e) {
    ui.wx = { done: true, ready: false, pending: false, reason: e.hint || e.message || '无法连接签名服务' }
  }
  emit()
}

/* ================= 启动：主题 + URL hash 深链（用于预览截图） ================= */
document.documentElement.dataset.theme = state.settings.theme
const VIEW_NAMES = ['chat', 'compose', 'picker', 'chatInfo', 'contactDetail', 'newFriends', 'groups', 'tags', 'rss', 'feed', 'article', 'ads', 'games', 'memory', 'reaction', 'game', 'minis', 'todo', 'fx', 'weather', 'adapters', 'profile', 'editProfile', 'accounts', 'addAccount', 'bindLive', 'settings', 'signature', 'about', 'remoteAccess', 'trash', 'setupName', 'helpAuthCode']
const TAB_NAMES = ['chats', 'contacts', 'discover', 'me']
;(function bootFromHash() {
  try {
    const h = location.hash.replace(/^#\/?/, '')
    if (!h) { if (state.entered) scheduleIncoming(); return }
    const p = new URLSearchParams(h)
    if (p.get('theme') && THEMES.some(t => t.key === p.get('theme'))) {
      state.settings.theme = p.get('theme')
      document.documentElement.dataset.theme = state.settings.theme
    }
    if (p.get('entered') === '1') { state.entered = true; ui.stack = [{ name: 'main', params: { tab: TAB_NAMES.includes(p.get('tab')) ? p.get('tab') : 'chats' } }] }
    const view = p.get('view')
    if (view && VIEW_NAMES.includes(view)) {
      const params = {}
      if (p.get('id')) params.id = p.get('id')
      if (p.get('fid')) params.fid = p.get('fid')
      if (p.get('aid')) params.aid = p.get('aid')
      if (view === 'article') { const f = state.feeds.find(x => x.id === params.fid); const a = f?.articles.find(x => x.id === params.aid); if (a) a.read = true }
      if (view === 'chat') { const t = thread(params.id); if (t) t.unread = 0 }
      ui.stack.push({ name: view, params })
    }
    const sc = p.get('scope')
    if (sc && (sc === 'all' || state.accounts.some(a => a.id === sc))) state.filter = sc
    if (state.entered) scheduleIncoming()
  } catch (e) {}
})()
/* live 模式启动（demo 保持上方同步路径不变） */
if (getMode() === 'live') bootLive()