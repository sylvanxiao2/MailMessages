# Edge States — MailMessage 邮信

- **生成时间**：2026-11-18T19:36:21+08:00
- **走查屏数**：14
- **状态总数**：47（must 31 / should 15 / nice-to-have 1）
- **数据源**：flow-mobile.json（14 屏）+ brief.json + 本轮 v2 实现与浏览器复验
- **载体**：mailmessage-h5/（React 18 + antd-mobile 5 + Vite 7，三主题 paper/night/candy，完全离线）

## 总览

| 类别 | 状态数 | 关键缺失（本轮已补全） |
| --- | --- | --- |
| 空状态 | 17 | 搜索空态误用 collection 文案、待办首次空态、广告划走/从未有区分 |
| 加载状态 | 2 | N/A（离线本地同步） |
| 错误状态 | 10 | 5 详情视图 not-found 无出口（blocker，已修） |
| 边界数据 | 14 | 输入长度上限、word-break、汇率负数、徽标 99+ |
| 权限状态 | 4 | 发件人 read-only 跟随范围 |
| 离线状态 | 0 | N/A（离线即常态） |

## 关键缺失（必须设计但本轮前缺位 → 已全部实现并复验）

### 🔴 Blocker
- [chat/chatinfo/contacts/rss] · error-not-found：5 个详情视图原先 id 不存在时白屏/无出口；新增 NotFound（NavBar+返回上一页），并修复 lastMsg 空安全导致的启动崩溃

### 🟠 Major / 🟡 Medium / ⚪ Low
- [main] · empty-search（high）：邮件/通讯录搜索无结果原先误用「暂无会话/联系人」collection 文案；改为独立搜索空态 + 清空搜索 CTA
- [compose] · permission-read-only（high）：发件人原为可手动点选 chips；按用户决策改为 read-only 严格跟随邮箱范围 + 说明文案
- [minis] · empty-first-time（medium）：待办首次空态文案改为「还没有待办」+ 添加引导
- [ads] · empty-filter（medium）：区分「全部划走」与「从未有广告」两种空态文案
- [compose/chat/chatinfo/contacts/minis] · boundary-long-text（medium）：主题60/回复60/群名20/备注40/待办60 硬上限 + 主题/正文/待办 word-break
- [minis] · boundary-zero（medium）：汇率负数/非法钳制 ≥0
- [main/discover] · boundary-overflow（low）：陌生发件人/发现入口/通讯录 tab 徽标补 99+ 上限

> 当前 `coverage.critical_missing = []`——所有 must 态均已设计并落地；上表为「本轮补全」记录，供 Retro 复盘与 Check 对照。

## N/A 类别（离线原型设计如此，注明转 must 条件）

- **加载状态**（loading-initial, loading-refresh, loading-fetch-more）：完全离线原型，数据为 localStorage 本地同步读取，无异步加载/下拉刷新/翻页；接入真实 IMAP/SMTP 后这三态变 must（skeleton/spinner/progress 分层）
- **错误状态**（error-network, error-server, error-rate-limit）：运行时零网络请求（dist 离线托管验证），无 API 超时/5xx/限流；接入后端后变 must，且需保留用户已填数据
- **离线状态**（offline-no-network, offline-poor-connection, offline-partial-sync）：离线即本产品常态（本地数据、零网络依赖），不存在「断网降级」；真实同步能力上线后 offline-partial-sync 变 must（等待同步计数）
- **权限状态**（permission-not-authorized, permission-read-only(协作), permission-tier-limited）：无权限分级/协作分享/付费分层；compose 的 read-only 发件人是范围跟随设计而非权限限制，已单列

## 状态矩阵（按屏组织）

### Screen: 登录 (login)

#### permission-anonymous（must · required）
- **设计描述**：未进入演示（entered=false）时停留欢迎/登录页，说明「这是本地演示、进入后数据存本机」，主按钮「进入演示」保留意图直达 main
- **用户能做什么**：点击进入后回到主壳邮件 tab；重新开始清空存储重置种子
- **视觉提示**：品牌 logo + 一句话价值主张 + 单一 primary 按钮
- **文案建议**：进入演示 · 数据仅存本机

#### empty-first-time（nice-to-have · optional）
- **设计描述**：首次进入无历史数据即种子态，登录页本身即 onboarding 延伸
- **用户能做什么**：进入即见种子会话，无空白冷启动
- **视觉提示**：—
- **文案建议**：—

### Screen: 四 Tab 主壳 (main)

#### empty-collection（must · required）
- **设计描述**：邮件 tab 无会话：邮戳图标 + 标题区分全部/单邮箱 + 引导右上＋写信
- **用户能做什么**：点右上＋→写邮件创建首封会话
- **视觉提示**：EmptyBox 邮戳 92px + e-title 16px bold + e-desc
- **文案建议**：全部邮箱暂无会话 / {scope}暂无会话 · 试试右上角「＋」写一封新邮件

#### empty-search（must · required）
- **设计描述**：邮件搜索无匹配：与「无会话」区分文案 + 「清空搜索」CTA 一键恢复列表
- **用户能做什么**：点清空搜索恢复全部会话并清空输入框
- **视觉提示**：EmptyBox + ghost small CTA（≥44px）
- **文案建议**：没有匹配的会话 · 换个关键词试试，或清空搜索看看全部会话

#### empty-filter（should · required）
- **设计描述**：切换邮箱范围后该邮箱无会话：标题带 scope 名，引导写信
- **用户能做什么**：切回全部邮箱或在该邮箱写信
- **视觉提示**：scope-pill 同步显示当前邮箱
- **文案建议**：{scope}暂无会话

#### empty-collection（must · required）
- **设计描述**：通讯录无已存联系人：标题带 scope + 引导「陌生发件人存入后出现」
- **用户能做什么**：去陌生发件人列表存入
- **视觉提示**：EmptyBox + 三入口卡片仍在
- **文案建议**：{scope}暂无已存入联系人 · 陌生发件人存入后会出现在这里

#### empty-search（must · required）
- **设计描述**：通讯录搜索无匹配：独立文案 + 清空搜索 CTA
- **用户能做什么**：点清空搜索恢复字母分组列表
- **视觉提示**：EmptyBox + CTA；索引轨隐藏
- **文案建议**：没有匹配的联系人 · 换个关键词试试，或清空搜索看看全部联系人

#### boundary-overflow（should · required）
- **设计描述**：未读/陌生发件人/RSS 徽标超 99 显示 99+（thread、TabBar、scopeDD、通讯录入口、发现入口统一）
- **用户能做什么**：徽标截断不撑破布局
- **视觉提示**：Badge content 99+
- **文案建议**：99+

#### boundary-zero（should · required）
- **设计描述**：未读为 0 不渲染徽标；免打扰会话以 dot 代替数字
- **用户能做什么**：无数字噪音
- **视觉提示**：Badge dot / 不渲染
- **文案建议**：—

### Screen: 聊天/邮件线程 (chat)

#### error-not-found（must · required）
- **设计描述**：会话 id 不存在/已删除：NotFound 页（NavBar「邮信」+ 邮戳 + 标题 + 返回上一页 CTA），不再白屏
- **用户能做什么**：点返回上一页 pop 回主壳；NavBar 背箭同效
- **视觉提示**：NotFound = PageNav + EmptyBox + e-act
- **文案建议**：会话不存在或已被删除 · 它可能刚刚被删除或解绑转移了

#### boundary-long-text（must · required）
- **设计描述**：气泡主题 word-break:break-all、正文 break-word；列表行 ellipsis 单行
- **用户能做什么**：超长不破坏布局，详情 Popup 看全文
- **视觉提示**：mdsubject/mdbody word-break；tmsg ellipsis
- **文案建议**：—

#### boundary-null（should · required）
- **设计描述**：无主题显示 '(无主题)'、空正文 '（空正文）'，列表行省略主题前缀
- **用户能做什么**：不显示 null/undefined
- **视觉提示**：弱化占位文案
- **文案建议**：(无主题) / （空正文）

#### loading-submit（must · required）
- **设计描述**：发送后对方 typing 指示「正在输入…」+ 2.6-4.6s 模拟回信，作为提交反馈
- **用户能做什么**：typing 期间回复栏仍可输入；回信到达自动滚动
- **视觉提示**：NavBar sub 正在输入… + 气泡 typing 动效
- **文案建议**：正在输入…

#### error-validation（must · required）
- **设计描述**：回复空正文：发送按钮 disabled + toast 提示
- **用户能做什么**：禁止空回复发送
- **视觉提示**：sendbtn disabled 态
- **文案建议**：请先写点内容

#### empty-collection（should · required）
- **设计描述**：清空聊天记录后气泡区为空、回复栏与陌生发件人横幅保留，可继续发信重建
- **用户能做什么**：直接回复即重建消息
- **视觉提示**：空 bubble 区 + 回复栏
- **文案建议**：—

### Screen: 写邮件 (compose)

#### permission-read-only（should · required）
- **设计描述**：发件人 read-only 单一 chip 严格跟随当前邮箱范围（不可手动改）；全部范围=主账号；下方说明文案解释规则
- **用户能做什么**：切换顶部邮箱范围即更换发件人
- **视觉提示**：sender-chip.on 只读（cursor default）+ compose-note 11px
- **文案建议**：以当前范围 {email} 发送 · 切换邮箱范围即更换发件人 / 全部邮箱范围 · 默认以主账号 {email} 发送

#### error-validation（must · required）
- **设计描述**：无收件人 toast「请先填写收件邮箱地址」；裸输入非法邮箱 toast 拒绝 commit
- **用户能做什么**：保留已填内容不丢
- **视觉提示**：toast + 收件 chip 不生成
- **文案建议**：请先填写收件邮箱地址 / 邮箱格式不正确

#### boundary-long-text（must · required）
- **设计描述**：主题 Input maxLength 60 硬上限
- **用户能做什么**：超长截断不可再输
- **视觉提示**：Input maxLength=60
- **文案建议**：—

#### boundary-null（should · required）
- **设计描述**：主题空→'(无主题)'、正文空→'（空正文）'；签名自动附末尾
- **用户能做什么**：发送不产生空字段
- **视觉提示**：占位文案
- **文案建议**：(无主题) / （空正文）

#### empty-first-time（must · required）
- **设计描述**：首次写信空表单：收件/抄送/主题/附件/正文各 placeholder 引导
- **用户能做什么**：按 placeholder 填写即可发送
- **视觉提示**：field placeholder 灰字
- **文案建议**：输入邮箱地址，回车添加 / 请输入邮件主题 / 写下正文…

### Screen: 联系人选择器 (picker)

#### empty-search（must · required）
- **设计描述**：选择器内搜索无匹配空态
- **用户能做什么**：换关键词或清空
- **视觉提示**：EmptyBox
- **文案建议**：没有匹配的联系人

#### empty-collection（should · required）
- **设计描述**：无可选联系人空态 + 引导存入
- **用户能做什么**：去通讯录存入
- **视觉提示**：EmptyBox
- **文案建议**：暂无联系人

### Screen: 会话信息 (chatinfo)

#### error-not-found（must · required）
- **设计描述**：会话不存在 → NotFound「会话」+ 返回上一页
- **用户能做什么**：pop 回主壳
- **视觉提示**：NotFound
- **文案建议**：会话不存在或已被删除

#### boundary-long-text（must · required）
- **设计描述**：群聊名称 Input maxLength 20
- **用户能做什么**：超长截断
- **视觉提示**：Input maxLength=20
- **文案建议**：给群发会话起个名字

#### error-validation（should · required）
- **设计描述**：清空/删除需确认 Dialog + 可撤销 toast
- **用户能做什么**：误操作可撤销
- **视觉提示**：confirmDialog danger + 撤销
- **文案建议**：清空聊天记录？/ 删除该会话？

### Screen: 通讯录 (contacts)

#### error-not-found（must · required）
- **设计描述**：联系人详情 id 不存在 → NotFound「联系人」+ 返回上一页
- **用户能做什么**：pop 回列表
- **视觉提示**：NotFound
- **文案建议**：联系人不存在或已被删除

#### boundary-long-text（must · required）
- **设计描述**：备注 promptDialog maxLength 40 + 展示 word-break:break-all
- **用户能做什么**：超长备注换行不溢出
- **视觉提示**：Input maxLength=40；note break-all
- **文案建议**：—

#### empty-collection（must · required）
- **设计描述**：陌生发件人/群聊/标签三入口各自空态（带 scope）
- **用户能做什么**：引导存入/建群/加标签
- **视觉提示**：EmptyBox 分入口
- **文案建议**：暂无陌生发件人 / 暂无群聊 / 暂无标签

### Screen: 发现 (discover)

#### empty-filter（should · required）
- **设计描述**：按邮箱范围过滤后无 RSS/广告：入口徽标 0 + 子页空态带 scope
- **用户能做什么**：切邮箱或添加订阅
- **视觉提示**：scope-pill + 子页 EmptyBox
- **文案建议**：当前邮箱：{scope}

#### boundary-overflow（should · required）
- **设计描述**：RSS 未读徽标 99+ 上限
- **用户能做什么**：截断不撑破
- **视觉提示**：Badge 99+
- **文案建议**：99+

### Screen: RSS 订阅 (rss)

#### empty-collection（must · required）
- **设计描述**：无订阅源空态 + 添加订阅 CTA
- **用户能做什么**：点添加输入 feed URL
- **视觉提示**：EmptyBox + CTA
- **文案建议**：还没有订阅源

#### error-not-found（must · required）
- **设计描述**：订阅源 fid 不存在 → NotFound「订阅源」；文章 aid 不存在 → NotFound「文章」
- **用户能做什么**：pop 回上级
- **视觉提示**：NotFound
- **文案建议**：订阅源不存在或已被删除 / 文章不存在或已被删除

#### error-validation（must · required）
- **设计描述**：添加订阅 URL 非法 toast 拒绝
- **用户能做什么**：保留输入
- **视觉提示**：toast
- **文案建议**：请输入有效的订阅地址

### Screen: 广告 (ads)

#### empty-collection（must · required）
- **设计描述**：该邮箱从未有广告：「{scope}暂无广告 / 该邮箱暂时没有赞助商邮件」
- **用户能做什么**：无需操作，说明性空态
- **视觉提示**：EmptyBox 邮戳
- **文案建议**：{scope}暂无广告 · 该邮箱暂时没有赞助商邮件

#### empty-filter（should · required）
- **设计描述**：广告全部被划走：「广告都被你划走了 / 世界清净了」，与「从未有」区分
- **用户能做什么**：可撤销恢复单条
- **视觉提示**：EmptyBox + 撤销 toast
- **文案建议**：广告都被你划走了 · 世界清净了

### Screen: 游戏 (games)

#### empty-first-time（must · required）
- **设计描述**：首次进入游戏说明卡 + 开始按钮
- **用户能做什么**：点开始开局
- **视觉提示**：说明卡 + primary
- **文案建议**：翻邮票 / 拼手速

#### boundary-zero（should · required）
- **设计描述**：最佳成绩未玩显示 '—' 或 0，按邮箱范围分别记录
- **用户能做什么**：不显示 undefined
- **视觉提示**：best 成绩占位
- **文案建议**：—

### Screen: 小程序 (minis)

#### empty-first-time（must · required）
- **设计描述**：邮件待办无数据：「还没有待办 / {scope}还没有待办」+ 上方添加引导
- **用户能做什么**：输入回车添加首条
- **视觉提示**：EmptyBox + 添加输入栏
- **文案建议**：还没有待办 · 在上方添加一条，把邮件变成任务

#### boundary-long-text（must · required）
- **设计描述**：待办文本 Input maxLength 60 + 展示 overflow-wrap:anywhere
- **用户能做什么**：超长换行不溢出
- **视觉提示**：Input maxLength=60；ttext anywhere
- **文案建议**：—

#### boundary-zero（must · required）
- **设计描述**：汇率金额负数/非法输入钳制 ≥0 → ¥0.00
- **用户能做什么**：不产生负金额
- **视觉提示**：Input min=0 + Math.max(0,…)
- **文案建议**：¥ 0.00

#### error-validation（should · required）
- **设计描述**：待办空文本回车不创建 + toast
- **用户能做什么**：禁止空待办
- **视觉提示**：toast
- **文案建议**：先写点内容

### Screen: 我 (me)

#### error-validation（must · required）
- **设计描述**：绑定邮箱格式/授权码长度校验 toast；至少保留一个邮箱拒绝解绑
- **用户能做什么**：保留输入/拒绝操作
- **视觉提示**：toast + confirmDialog
- **文案建议**：邮箱格式不正确 / 至少保留一个绑定邮箱

#### boundary-long-text（must · required）
- **设计描述**：昵称 maxLength 12 / 签名 40（编辑）80（签名页）
- **用户能做什么**：超长截断
- **视觉提示**：Input maxLength
- **文案建议**：—

#### permission-anonymous（must · required）
- **设计描述**：退出登录确认 → 清存储回 login（anonymous 态）
- **用户能做什么**：确认后回欢迎页
- **视觉提示**：confirmDialog danger
- **文案建议**：退出登录？将清空本机演示数据

### Screen: 设置 (settings)

#### boundary-long-text（must · required）
- **设计描述**：签名 TextArea maxLength 80
- **用户能做什么**：超长截断
- **视觉提示**：TextArea maxLength=80
- **文案建议**：—

#### loading-submit（should · required）
- **设计描述**：主题/字号即点即切即时预览（本地同步，无 spinner）
- **用户能做什么**：切换立即生效并持久化
- **视觉提示**：theme-card sel + font-preview
- **文案建议**：使用中

#### permission-anonymous（must · required）
- **设计描述**：退出登录入口同 me
- **用户能做什么**：确认清存储回 login
- **视觉提示**：danger block 按钮
- **文案建议**：退出登录

## 复验证据（本轮）

- 发件人 read-only：scope=a2 → 单一 span.sender-chip.on「QQ」、0 个手动按钮、cursor default、说明文案正确；scope=all → 「163」+ 主账号文案（DOM 断言 + preview/compose.png）。
- 搜索空态：邮件/通讯录搜「zzz无匹配」→ 独立文案 + 清空搜索 CTA；点 CTA 后列表恢复（contacts 8 cells、search=''）。
- 待办空态：scope=a3 删除 td3 → 「Gmail 邮箱还没有待办 / 在上方添加一条，把邮件变成任务」。
- 广告空态：scope=a3 划走全部 → 「广告都被你划走了 / 世界清净了」。
- not-found：view=chat&id=nope → NavBar「邮信」+「会话不存在或已被删除」+ 返回上一页；点 CTA 回主壳（preview/edge-notfound.png）。修复 lastMsg 空安全前该深链曾启动崩溃（白屏），已修。
- 汇率负数：输入 -5 → 钳制 0 → 「¥ 0.00」。
- 群名上限：chatInfo id=t2 群名 Input maxLength=20。
- 对比度（新增元素 × 三主题，WCAG 实测）：compose-note 5.56/5.93/5.67；sender-chip.on 5.52/6.27/5.33；e-title 5.38/9.62/5.66；e-desc 4.92/6.56/5.01（candy 按渐变最不利端色）；e-act 13.56/14.94/12.85。全部 ≥4.5:1。
- 几何：e-act 按钮在真实 439px 布局单行 ≥44px（edge-notfound.png 目视）；sender-chip 高 44px。

## 已知限制

- 交互探针在隐藏标签页执行；本轮后期内置浏览器视口塌缩为 0×0，几何读数一度失真（41×99 竖排假象），已改用 headless 截图目视确认按钮正常；对比度按颜色计算不受视口影响。
- 待办/广告/搜索空态以 DOM 断言为证据（实时视口不可用，未另截图）；写信与 not-found 有 headless 截图。
- loading/error-network/offline/权限分级 为 N/A-by-design，接入真实后端/同步后需按上表转 must 重新走查。