# DESIGN.md · 邮信 MailMessage H5（v2 重设计）

载体：React 18 + Ant Design Mobile 5 + Vite 7（`mailmessage-h5/`）。v1 单文件原型 `prototype/` 冻结为基线；
本文件描述 v2 的三主题设计系统。实测证据见 `verification.json`，截图见 `preview/`。

## 1. 主题与色彩角色

根节点 `data-theme="paper|night|candy"`，设置 → 外观风格即点即切，持久化于 localStorage。
每主题覆写 antd-mobile 变量（`--adm-color-primary/background/text/border/…`），组件与自研样式共用同一套令牌。

| 令牌 | paper 纸感浅色 | night 深色玻璃 | candy 清新渐变 |
| --- | --- | --- | --- |
| primary / 2 / deep | #07824F / #12B76A / #06724A | #2BD98A / #3AE598 / #17B877 | #D6336C / #FF7FA5 / #B02458 |
| primary-soft | #E3F4EA | rgba(43,217,138,.14) | #FFE9F0 |
| amber / deep / soft | #FFB020 / #965900 / #FFF3DC | #FFC24D / #FFC24D / rgba(255,194,77,.14) | #FFB020 / #965900 / #FFF3DC |
| red / soft | #C22B31 / #FDEBEC | #FF6B6B / rgba(255,107,107,.16) | #C22B31 / #FFE8EA |
| blue / purple / teal | #4C7DFF / #8B5CF6 / #0EA5A5 | #6E97FF / #A78BFA / #2DD4BF | #6C8CFF / #9B6CFF / #22C3B3 |
| bg | #F3F1EA | #0A100D | #FBF3EE |
| surface / 2 | #FFFFFF / #F8F6EF | rgba(23,33,27,.72) / rgba(255,255,255,.055) | #FFFFFF / #FFF7F0 |
| overlay / chat-bg | #FFFEFA / #ECEAE0 | rgba(17,26,21,.94) / #0D1410 | #FFFDFB / #FBEFF2 |
| ink / 2 / 3 | #202B24 / #56665D / #5C6C62 | #E9F2EC / #A9BCB1 / #8A9B90 | #332A3E / #665A73 / #6E627C |
| line | #E7E4D9 | rgba(255,255,255,.08) | #F2E6E0 |
| on-primary / on-red | #FFFFFF / #FFFFFF | #06251A / #33080A | #FFFFFF / #FFFFFF |
| radius / lg | 14 / 18px | 14 / 18px | 18 / 22px |
| glass | none | saturate(1.3) blur(16px) | none |
| hero-grad | 165deg #0E2A1D→#12452E→#0B3524 | 165deg #060D09→#0C2016→#07130D | 160deg #C2255C→#B02458→#965900 |

色彩语义：primary=邮政/品牌主色（按钮、我方气泡、选中态、Tab 激活）；amber=邮票/提示/天气；
red=未读徽标/危险；blue/purple/teal=来源标签与功能入口图标（163/QQ/Gmail 账号色 #D9534F/#4C7DFF/#0EA5A5 另固定）。
**on-primary / on-red** 保证「亮底深字、深底白字」：night 的亮绿气泡用 #06251A 深字，paper/candy 用白字。
账号色文字一律 `color-mix(in srgb, <账号色> 60%, var(--ink))`，随明暗主题自动适配（QA 轮由 70% 收紧到 60%，三主题实测 ≥4.78:1）。

**功能入口渐变令牌 `--grad-*`（2026-11-19 QA 轮新增）**：inbox / tag / rss / ads / games / settings / about / memory / reaction / fx / weather 共 11 个，
通讯录·发现·我·游戏·小程序的入口图标与游戏卡全部引用，不再裸写 hex。paper 值与原实现逐字相同（预览不变）；
night/candy 按主题色系重配，两端色对图标/卡片文字对比度全配对达标（白字 ≥4.5:1 卡片正文、图形 ≥3:1，深字 #4A2E00 配 amber 系）。
amber 系入口图标固定深字 #4A2E00（sanctioned，三主题通用）；todo 小程序图标字色改 `var(--on-primary)`（night 亮绿底深字）。

## 2. 字阶与字体

系统字栈（-apple-system / PingFang SC / Microsoft YaHei / Segoe UI）。
标题 16.5–20px/600；列表主行 15.5px/500；次行 12.5–13px ink-2/ink-3；徽标 10–11px；Tab 标题 11px。
（2026-11-19 QA 轮文档对齐：原写「标题 17–20 / 主行 15」，实测导航标题 16.5、会话/联系人主行 15.5 为定稿值，按实现修订字阶表，不改视觉。）
主题卡「使用中」徽标 11px/700 `var(--primary-deep)`（三主题实测 6.03/6.6/6.5:1）。
聊天正文 `--msg-font` 五档：13.5 / 15 / 16.5 / 18 / 19.5px（设置 → 聊天字号，实时作用于气泡）。
登录/桌面侧栏品牌标题加 letter-spacing 展示感；邮戳/齿孔 motif 仅 paper 登录页。

## 3. 布局与层级

- 移动 439×844 手机框居中；≥1060px 桌面左侧品牌说明栏 + 居中手机框（深绿环境底）。
- 三级 elevation：bg → surface（卡片）→ surface-2（嵌套/输入底）；overlay 用于弹层，scrim 遮罩。
- night 玻璃层：surface 为 rgba + `backdrop-filter: var(--glass)`；其余主题 none。
- 视图栈 push/pop：200ms translateX+fade；`prefers-reduced-motion: reduce` 时归零。
- 弹层（Dialog/ActionSheet/Popup）经 `getContainer` 限制在手机框内；Toast 自研 ToastHost（每动作独立撤销）。

## 4. 组件规范

- 触控：所有主控件 min-height/min-width 44px（navbtn、more-btn、swatch、cell、dd-item、mm-btn 含 small/ad-acts、
  搜索栏/回复主题/待办输入/表单与写信输入/收件人裸输入、sendbtn、chip.add、Selector 项 flex 均分实测 54/46px）。
  小图标（hint-q、todo-check、tdel、chip .rm、attach-chip .rm）以 `::after{inset:-10px}` 外扩热区，elementFromPoint 实测命中。
  Switch 视觉 46×27，以 `::after{inset:-9px -4px}` 外扩到 45×54；所在 form-row 整行可点（`closest('.adm-switch')` 防双触发），
  通知/提示音/置顶/免打扰/星标五处实测单击单次翻转。
  通讯录字母索引轨 24×24（WCAG 2.5.8 最小 24px 达标；辅助导航、间距充足，列表卡片 padding-right 30px 防遮挡）。
- 键盘：`button/a/input/textarea/[role=button]:focus-visible` 与 `.adm-switch:focus-within` 统一 2px solid primary、offset 2px。
- 气泡：我方 `linear-gradient(135deg, primary, primary-deep)` + on-primary 字，右上角 4px；对方 surface 卡 + ink 字，左上角 4px。
- 徽标：`--red` 底 + `--on-red` 字（antd-mobile Badge 经 `--adm-color-text-light-solid` 覆写）。
- 来源标签 SrcTags：账号色 10% 底 + color-mix 60% 文字。
- 开关/选择器：antd-mobile Switch `--checked-color: var(--primary)` + 热区外扩与整行可点；字号 SelectorLike 五档均分 ≥44px。
- 主题卡：44px 高 swatch（三段斜切渐变预览）+ 名称 + 描述，选中描边 primary + ✓。
- 滚动条：手机框内滚动区按主题着色（thumb=primary 30%、track 透明），非浏览器默认灰；
  横向滚动区同语言：`.wx-days` 天气日卡行 `::-webkit-scrollbar{height:5px}` + thumb=primary 40%（check 轮补齐，320px 下实测为绿色细条而非系统灰条）。

## 5. 对比度实测（WCAG 2.1，正常文本 ≥4.5:1）

三主题全配对通过，最低 4.61（paper ink-3 on chat-bg）。抽样：
paper srcTag 5.10 / senderChip 5.10 / 头像字 6.34·5.96·5.03；
night 我方气泡字 8.85·6.34 / 对方气泡 15.24 / Tab 激活 9.45 / 撤销 4.93；
candy Tab 激活 4.62 / 气泡 4.62·6.48；amber 系 5.13·7.98·5.13。
QA 轮（2026-11-17）对全部视图 × 三主题复扫 fails=[]；修正配对实测：
账号色 mix60 ≥4.78；candy 登录 hero 白字 5.64–6.48、hero 次字 4.70·5.39·4.68；
附件大小字去 opacity 后满 ink；「使用中」6.03·6.6·6.5；chip .rm 图形 3.61·4.02·6.93（≥3:1）。
图形对象（图标/边框/开关）≥3:1。计算口径：rgba 先按有效底 alpha 混合；color-mix 的 `color(srgb …)` ×255；
渐变底上的文字（登录 hero/头像）探针跳过、按渐变端色在 node 逐对复核。

## 6. 深链（截图/调试）

`#/?entered=1&tab=chats|contacts|discover|me&theme=paper|night|candy&view=chat|compose|settings|games|…&id=&fid=&aid=&scope=`
boot 时解析一次：theme 覆写、entered 进主壳、view 压栈、scope 设范围；chat 深链清未读、article 深链标已读。
check 轮起 view/tab/scope 均按白名单校验（`VIEW_NAMES`/`TAB_NAMES`/账号 id）：非法值忽略而非压入不存在视图或坏范围，深链错误不再落登录页/空列表。

## 7. 与 v1 的关系

功能与种子数据逐字移植（会话 t1–t6、账号 3、联系人/订阅/广告/游戏/待办种子不变）；
视觉全量重设计：三主题令牌、antd-mobile 组件化、44px 触控、对比度达标、200ms 转场、热区外扩。
2026-11-17 QA 轮修正：账号色/徽标/hero 对比度、输入与按钮 44px 链、Switch 热区与整行可点、focus-visible 环（verification C13–C16）。
v1 的 `prototype/index.html`、`prototype/verification.json`、根 `DESIGN.md` 保持冻结。

## 8. 异常态（edge 轮 2026-11-18）

六态矩阵（空/加载/错误/边界/权限/离线）覆盖 14 屏 47 态，沉淀于 `spark-output/edge/mailmessage.md` + `spark-output/context/edge.json`。
本轮补全并浏览器复验的关键缺失（verification C17–C21）：

- **not-found 出口（blocker）**：chat/chatInfo/contactDetail/feed/article 五视图 id 不存在时原先白屏或无出口；统一 `NotFound`（NavBar「邮信」+ 邮戳 EmptyBox + 「返回上一页」CTA）。同时修复 `lastMsg` 空安全（`t?.messages[…]`）——此前 chat 深链不存在 id 会在 useEffect 抛 TypeError 致启动白屏。
- **搜索空态 ≠ 集合空态**：邮件/通讯录搜索无结果用独立文案「没有匹配的会话/联系人」+「清空搜索」CTA（一键恢复列表），不再误用「暂无会话/联系人」。
- **发件人 read-only 跟随范围**：写信页发件人为单一不可点 chip，严格等于当前邮箱范围（全部范围=主账号），下方 11px 说明文案解释规则；移除手动账号 chips。
- **空态细分**：待办首次「还没有待办 / {scope}还没有待办」+ 添加引导；广告区分「广告都被你划走了 / 世界清净了」与「{scope}暂无广告 / 该邮箱暂时没有赞助商邮件」。
- **边界**：主题/回复 maxLength 60、群名 20、备注 40、待办 60；主题 break-all、正文 break-word、待办 anywhere；汇率负数/非法钳制 ≥0（¥0.00）；未读/陌生/发现/通讯录 tab 徽标 99+ 上限。
- **N/A-by-design**：loading-initial/refresh/fetch-more、error-network/server/rate-limit、offline 三态、权限分级——因零网络离线本地同步原型而不适用；接入真实 IMAP/后端/同步后转 must（矩阵已注明条件）。**live 模式（§11）落地后，本节 loading/离线/错误态已在 live 路径转 must 并实现**（骨架屏、离线横幅、重授权、发送禁用）；demo 路径维持 N/A。

新增元素三主题对比度实测：compose-note 5.56/5.93/5.67、sender-chip 5.52/6.27/5.33、e-title 5.38/9.62/5.66、e-desc 4.92/6.56/5.01（candy 按渐变最不利端色）、e-act 13.56/14.94/12.85，均 ≥4.5:1；e-act 与 sender-chip ≥44px。

## 9. 设计走查 check 轮（2026-11-18）

10 类自查 13 项发现（1 blocker / 7 major / 5 minor），本轮全部修复并浏览器复验（verification C22–C27）：

- **草稿无损闭环（blocker）**：写信返回不再只存摘要字符串——`pop()` 提交裸输入地址后按 to∪cc 找/建会话，存完整 `draftData`（to/cc/subject/body/attachments）+ 摘要 + 时间戳并写 localStorage；会话页**固定于导航栏与滚动区之间**的 draft-bar（不随消息滚走）提供「继续编辑」→ `resumeDraft` 全量回填；改收件人后旧来源会话草稿自动清除；`clearChat` 撤销链备份/恢复 draftData。
- **抄送语义（major）**：发送按 to∪cc 建/复用会话（抄送地址成为群成员），消息存 `m.cc`，邮件详情增「抄送」行，写信抄送行下增说明「抄送地址将一并加入会话成员」——与种子叙事「抄送全组」一致。
- **深链白名单（major）**：view/tab/scope 非法值忽略（见 §6），不再落登录页/坏范围胶囊/空列表。
- **反馈与边界（major×3）**：发现 tab 徽标补 99+ 上限（122 未读实测「99+」）；眼疾手快退出视图 `reactCancel()` 清定时器（待触发态退出后重入为 idle，不再残留 go/假成绩）；写信裸输入地址改存 `ui.rawTo`（选择器往返不丢半截地址）。
- **文案与可达（major+minor×2）**：标签空态承诺的「设置标签」落地为联系人详情标签行可点 + 更多菜单项（`setContactTag`，清空归未分组）；待办勾选 aria-label 随 done 切换「完成/标记未完成」；邮箱下拉支持 Escape 关闭并回焦触发器。
- **撤销完整性（minor）**：解绑邮箱撤销同时恢复此前的邮箱范围 `state.filter`。
- **签名去重（major）**：邮件详情对我方新发邮件不再二次追加签名（`body.endsWith(signature)` 判定），空签名不再留悬空分隔线。
- **横向滚动条（minor）**：`.wx-days` 补主题化细滚动条（见 §4）。
- **装饰色白名单（minor，文档化不改视觉）**：以下固定 hex 为 sanctioned 装饰/设备/游戏语义色，不随主题切换——桌面舞台渐变 #0C1D15/#10281C/#0B1A13 与侧栏文字 #DCEAE1/#8FB4A2/#A9C4B6/#6E9480、手机边框 #101915/#2A3A31、candy 页面渐变端 #FFF6EC/#F6EEFA、品牌章 candy #FF7FA5/#E8447A、登录琥珀钮 #FFC24D+#3A2600、反应区 idle #2F6FE0/#6247D6·wait #B4432F·early #7A3B2E、天气 hero #2F6FE0/#6247D6/#8A4A9E、胜利横幅 #FF8A3D+#4A2E00、night 撤销字 #8F5400；其上文字均经 C13 全视图×三主题对比度复扫（fails=[]）。
  2026-11-19 QA 轮补录：头像兜底色 #9AA69E（使用前经 color-mix 62% #000 压暗，白字达标）、Cell/.cicon/.micon 默认图标白 #fff、品牌邮戳章 #fff/#FFB020/#3A2600、主题卡 swatch 预览渐变（按各主题色板字面量预览，属内容而非样式）、种子品牌色 #D71920/#4C7DFF/#12B76A（订阅源/广告主标识）、color-mix 压暗操作数 #000、amber 系入口图标深字 #4A2E00。

draft-bar 三主题对比度（固定位复测）：文字 5.24 / 9.16 / 5.61，「继续编辑」钮白字对渐变端 4.87–5.98 / 8.85–6.34 / 4.62–6.48，钮高 44px。
320×568（iPhone SE 档）九屏目视无溢出：main/contacts/chat/compose/chatInfo/weather/settings/contactDetail/chat+draft-bar；天气日卡为有意横向滚动（滚动条已主题化）。

## 10. 设计验收 qa 轮（2026-11-19）

9 维度还原度核查（对照本文件 + flow-mobile + edge 矩阵 + check findings），5 项 deviations（0 blocker / 2 major / 3 minor）全部修复并复验（verification C28–C31）：

- **入口渐变令牌化（major）**：通讯录/发现/我/游戏/小程序 12 处入口原先裸写 paper 字面量渐变，night/candy 下不随主题——新增 11 个 `--grad-*` 令牌×3 主题（见 §1），全部入口改引用；paper 值逐字不变（computed 比对 match=true），night/candy 按主题色系重配且 36 对比度配对 fails=[]（图形 ≥3:1 最低 3.28、游戏卡白字 ≥4.5:1 最低 4.87）。
- **night todo 图标对比度（major）**：小程序待办图标原为白字压 night 亮绿 primary 渐变（1.75:1 不达标）——改 `var(--on-primary)`，night 实测 6.34–8.85:1；其余 primary 渐变面（气泡/发送钮/mm-btn/翻牌背）本就使用 on-primary，无同类遗漏。
- **写信发送 disabled（minor）**：写信页发送钮补齐与 Chat 回复钮一致的 disabled 态（空收件人且无裸输入 → opacity .4 不可点；输入即恢复），toast 校验保留兜底。
- **字阶文档对齐（minor，不改视觉）**：§2 字阶表按定稿实测修订（标题 16.5–20 / 列表主行 15.5），披露于 §2 注。
- **白名单补录（minor，不改视觉）**：§9 补录头像兜底/默认图标白/邮戳章/swatch 预览/种子品牌色/color-mix 操作数/#4A2E00 等 sanctioned 常量。

响应式四断点实测（headless CDP）：900×700 / 1280×800 / 320×568 / 667×375 横屏均无横向溢出、手机框与 TabBar 完整、10 会话渲染。
check 轮 13 findings 复核维持全解决（13/13）。预览：games-night 重拍、discover-night 新增。

## 11. live 真实邮件模式（2026-11-20/21）

设计契约不变（主题/字阶/布局/组件全部复用），live 只是把「邮件即消息」的数据源从本地种子换成真实 IMAP/SMTP，经一个仅监听 `127.0.0.1:8787` 的本机 Node 服务收发。demo 与 live 共用同一套视图，零视觉分叉。

- **模式开关**：「我 → 设置 → 数据模式」切换 live↔demo，切换即 `location.reload()`。两模式独立 localStorage key（`mailmessage-h5-v1` / `mailmessage-h5-live-v1`），互不污染；live 首启只保留「我/设置」，业务集合由后端 hydrate。
- **绑定页**：`BindLive` 服务商预设（QQ/网易/Gmail/Outlook，测试模式追加 mock）× 凭据类型约束、试连失败内联 `message + hint`、OAuth 引导跳转。凭据只提交到本机服务，页面与接口永不回显。
- **同步状态**：顶栏范围 pill 副标 +「我 → 绑定邮箱」账号状态（已同步/同步中/离线/需重新授权）；SSE `sync-status`/`mail-new`/`reauth-needed` 驱动，无需轮询。SSE 每次建连成功都补拉一次——空窗期（首连未就绪、断线重连）内服务端不补发事件，否则新邮件要等下一个事件才上屏。
- **edge must 态**（与 §8 异常态一脉相承）：
  - 同步中且无会话 → 骨架屏（`Skeleton`，shimmer 受 reduced-motion 关停）。
  - 离线 → 顶部 `Banner`「与本地邮件服务断开，已缓存内容可阅读」+「重试」；缓存可读、发送钮 disabled。
  - 需重新授权 → 红调 `Banner` +「去重新授权」。
  - 发送中 → 发送钮 disabled + spinner（`ui.sending`）。
  - 无账号 → `EmptyBox` CTA 引导绑定。
- **安全红线**（设计层约束，非运行时才可改）：服务默认只绑 loopback（`MAILMSG_BIND` 可显式放局域网给手机做真机验证，但绑定类接口仍只认本机请求，非 loopback 来源 403）；CORS 仅 `localhost/127.0.0.1`；日志 secret/token 一律 `[redacted]`；`server/data/` 不入包；前端永不渲染邮件 HTML（仅 text/plain 或 html-to-text 结果）；首拉近 30 天、每文件夹 200 封。
- **远程访问门禁（C45，与上面的凭据红线是两层）**：放开监听只让端口可达，读信资格由应用层口令决定。服务端 `auth.mjs` 管口令（scrypt `N=2¹⁵,r=8,p=1`，只落 salt+散列；口令 8–128 位；连错 5 次锁 60 秒）与会话（表里只存 sha256(token)，30 天到期，上界 20 条淘汰最旧；改/撤口令即吊销全部）；坏 `auth.json` 按「未配置」处理，远程一律拒。
  门禁中间件只前缀匹配 `/api/`，`health/status/login` 三入口在外——静态外壳必须放行，否则远程浏览器连口令页都拿不到（实测撞过，已用负向对照钉住）。Cookie `HttpOnly; SameSite=Lax; Path=/`，同源才带（CORS 从不 `Allow-Credentials`，因此不设 CSRF token：跨源根本读不到 cookie）。
  口令、会话的增删改查只认 loopback——远程设备能读信回信，不能改门禁本身。错误码 `AUTH_REQUIRED`(401)/`AUTH_NOT_CONFIGURED`(403)/`AUTH_LOCKED`(429)/`LOGIN_FAILED`(401) 与服务商侧 `AUTH_FAILED`(400) 分家，不抢既有契约。
  前端把「状态 → 界面」抽成纯函数 `src/gate.js`（本机/已登录→进；远程未设口令→通道关闭页；远程未登录→口令页；**问不到状态按离线处理，绝不因探测失败凭空锁人**，那是同步横幅的活）；`req()` 撞上门禁码即复核一次，复核确认被拦才拆 SSE（否则网络抖动会把 1s×2 退避打回重连风暴）；SSE 读不到状态码，断流时也走同一条复核路。demo 模式永不探测（`ui.gate` 恒 open），31 项演示检查零变化。
- **到件通知（C46）**：服务端 `mail-new` 事件的 payload 只有 `{account}`，且每轮文件夹拉取各发一次——它只是「去拉一趟」的铃声，不携带「哪封信」。所以「哪些是新信」由前端判定：`src/notify.js` 是要素齐全的纯函数（基线差分、聚合、权限四态、是否打扰），store 只负责在每轮 `liveFetchThreads` 之后拿本账号的线程列表去 diff。
  三条硬规矩：**首轮只建基线不响**（开机、切范围、绑定/解绑后 `liveRefresh` 清基线——历史信不是新信，否则一打开就被自己的旧邮件轰炸）；**只算入站**（`from==='me'` 的发件回显与 `'已发送'` 文件夹副本静默入库）；**未读计数只信服务端**（每轮下发的是真实 unread，前端自增会与服务端打架）。
  呈现分三层，各自可关：应用内横幅（`settings.notify`，正在读的会话不弹、免打扰会话不弹、同会话多封聚合成「×× 等 N 封」）、提示音（`settings.sound`，一轮只响一声）、系统通知（`settings.desktopNotif`，`tag=会话 id` 让同会话新信替换旧通知，点它直达该会话）。系统通知的权限**只在用户主动打开开关时才请求**，四种环境如实分开：不支持（iOS 非 HTTPS、无痕策略）、已拒绝（提示去地址栏站点设置改回）、待授权、已授权；构造失败（Android Chrome 要求经 ServiceWorker）静默降级，绝不让横幅吞掉提示音。后台推送（页面关闭后仍提醒）不在本块范围——那需要一个公网可达的推送端点，与「邮件服务不出本机」的红线冲突，见 limitations。
  顺带钉掉两个缺陷：① 页面恰好在「同步中」窗口里加载完时，首轮拉到的是旧快照，而服务端随后取回的新邮件不会再发 `mail-new`（增量已在那一轮吃掉）→ 状态由非 ready 翻回 ready 的边沿补拉一次，并把这一拉当基线重建而非到件；② 整页离开进了 back/forward cache 的旧文档仍挂着它的 EventSource，同源 6 条连接被占掉一条且里面还在收事件，可见页的请求会排队到超时（e2e 里表现为浏览器侧 fetch 全挂、服务端 7ms 正常应答）→ `pagehide(persisted)` 即断流，`pageshow` 恢复再连。demo 走 `scheduleIncoming` 的模拟路径，两条路互不干扰，31 项演示检查零变化。
- **同步语义**（视图层的可见后果）：每 account/folder 的 `UIDVALIDITY + lastUid` 水位落 `server/data/state.json`（gitignore）；连接/重连首拉按窗口全量重建（30 天、每文件夹 200 封），水位只用于 IDLE 增量且增量走 UID FETCH；UIDVALIDITY 变更即清该文件夹缓存重拉。「已发送」文件夹名各服务商不同（163 已发送 / QQ Sent Messages / Gmail `[Gmail]/Sent Mail`），按 SPECIAL-USE + 候选名逐个 SELECT 探测；它只是副本来源，缺失或拉取失败不得把收信连接打成离线。
- **已发送回显契约**：真实服务商把发出的信落进「已发送」，但本机服务只在建立连接时全量拉一次该文件夹。若不做处理，发信给新地址后的会话在服务端始终无回显，而下一次增量刷新以服务端线程列表为准 → 整条新会话被抹掉、重载也找不回。三处合力：发信成功后 `engine.syncSent` 补拉该文件夹（拉完把选中态交回 INBOX 再 IDLE，否则收不到 EXISTS 推送）；前端新建会话直接用服务端 id 规则 `account:根Message-ID`，回显到达即合并成同一线程；`liveFetchThreads` 用 `keepLocalOnly` 接回「本地已有、服务端未返回」且**消息全部由我方发出或挂着未发送草稿**的线程，消息再按 Message-ID 去重（补拉的副本可能先到）。草稿那一半是 C47 补的：写一半的信挂在这条规则之外，会被增量刷新与重载双重抹掉。
- **附件按需下载**：附件字节不进邮件缓存、不落盘、不进 `state.json`。同步时顺带取服务商的 `BODYSTRUCTURE`，附件清单（IMAP `part` 段号 + 名称/MIME/体积）随消息一起下发；点开才按 `UID + folder + section` 只取那一段字节（imapflow 负责解 base64/QP，并在累计超过 `MAILMSG_MAX_ATT_BYTES`（默认 10MiB）时停止拉取），取完把选中态交回 INBOX 再 IDLE。段号只认 `BODYSTRUCTURE`：自研 MIME 扁平解析推不出可靠的 section 编号，对不上就是取错字节。正文提取同样已改递归（C43）：带附件的邮件多是 `mixed → alternative + 附件`，只数顶层边界会把正文整段跳过（视图上表现为正文空白而附件照常）。响应固定 `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`（邮件附件可能是 HTML/脚本，绝不就地渲染）+ `Cache-Control: no-store`，中文名走 RFC 5987 `filename*`；视图侧图片就地预览、其余触发下载。超限/取不到都归一成带 hint 的错误（「请在邮箱网页端下载」），不回显服务商原文。demo 模式附件仍是静态展示（无 `part`，不可点）。
- **发附件（live，C47）**：写信页附件行在 live 换成隐藏 `<input type="file" multiple>`（demo 仍是静态假气泡，视图零变化）。文件字节读成 base64 后**只活在内存**（`uiFiles: fid → base64`），草稿里只留 `{fid,name,size}`，因此 `localStorage` 永远不含附件内容（e2e 实测落盘含文件名、不含 base64）；代价是刷新即失效——恢复草稿时当场挑掉已死的 fid 并提示「附件不随草稿保留，请重新添加」，发送前若 fid 已失效则**整封不发**，绝不静默少带附件。上行走 `/api/send` JSON 内联 base64，不引 multipart 依赖；服务端 `prepareOutboundAttachments` 先校验数量/文件名/大小再凭 SMTP 发信（超限的信注定被服务商退回，不该拿真连接去试），`express.json` 上限抬到 25mb 只为让 handler 的结构化 413 + 中文 hint 赢过 body-parser 的裸 413。默认单封与合计各 10MiB、单次 10 个（`MAILMSG_MAX_SEND_BYTES` 可抬单封/合计）。无附件时不注入 `attachments` 字段——纯文本信的 MIME 与旧实现逐字一致。
- **回复全部（live，C47）**：收件人由纯函数 `src/reply.js` 的 `replyRecipients(last, own, all, members)` 决定，输入是**被回复的那一封信的信头**而不是会话成员表——微信式会话把 to∪cc 并成成员，但邮件里「回复」只回这封信的主收件人，「回复全部」才扩到发件人+原收件人（原抄送保持 Cc 语义）；自己永不进收件人，跨 To/Cc 去重，只有信头连发件人都没有时才退回成员表兜底。客户端把自发信统一记成 `from:'me'`（乐观气泡与已发送回显同口径），它不是地址：认不出是自己就会把字面量 `me` 上行，服务商只回 `EENVELOPE No recipients defined`（实测撞出，已进单测）；store 出门前再按 `isEmail` 滤一遍，非地址 token 绝不上行。UI 只在 live 且「全部」范围大于单回时显示「回复全部」开关（`aria-pressed` 落位），收件人摘要同时进按钮 title 与输入框 placeholder；乐观追加的自发信带上 to/cc，回显到达前连续回复也有信头可依。
- **服务端搜索（live，C48，块④-A）**：视觉复用会话行（`.thread.hit-row`）+ 两段小标题 `.hit-sec` 与说明行 `.hit-note`，不新增视觉语言。语义上「搜得出多少就说多少」是这一条的设计核心：先问服务商（IMAP `UID SEARCH TEXT`，覆盖整个邮箱，含 30 天同步窗口之外的历史），服务商答不了才回落本机缓存——两者必须在界面上分开（`source: imap/cache/mixed` → 「已搜索邮箱全部邮件（含更早的历史）」/「该服务商不支持服务端搜索，仅搜了最近 30 天已同步的邮件」/「部分邮箱仅搜了最近 30 天…」），否则用户会把「没搜那么远」读成「邮箱里真没有」。窗口外的命中行带「不在最近 30 天同步范围内，单独取回」，点开即按 UID 取回整封（该行转 `busy` 半透明 + 「正在取回这一封…」）；文件夹名只把 INBOX 译成「收件箱」，其余（Sent Messages / 已发送 / [Gmail]/Sent Mail）原样显示不替服务商猜。搜索域是主题+正文+收发件人名与址+附件名，多词 AND；命中与本地「会话匹配」段按 messageId 去重（同一封信列两次会让人以为是两件事），会话名与未发出的草稿仍归本地那段（服务端搜的是邮件，不是人名）。
- **会话分页（live，C48）**：一次 20 条，列表底部 `.load-more` 按钮（与卡片同宽、顶部分隔线、加载中 disabled）取更老的一页，游标是「上一页末条线程 id」并绑定其所属账号（切邮箱即失效，「加载更多」按钮随之消失）。两条不变量：翻页合并按 id 去重接在后面且本地带 overlay（置顶/免打扰/草稿）的版本不被页里的裸数据覆盖；这条路径绝不走到件差分——「本地第一次见到」不等于「刚刚到件」，翻个页弹一串 📬 横幅是骗人。
- **验收**：verification C32–C37 + C39 + C40–C48（服务端 86 例单测、mock 全链路 API、浏览器 e2e 十六条 GWT + demo 回归、edge 截图、合并前审阅与安全红线复核、附件按需下载服务端/接口/浏览器三层、嵌套 multipart 正文修复、iPhone 真机通道、远程访问门禁（服务端口令/会话 + `/api/` 前缀与静态外壳放行 + 前端状态机三层）、到件通知（纯函数决策层单测 + 浏览器实测基线静默/横幅未读/在看静默/权限落位）、发附件与回复全部（服务端 MIME 成真 + 浏览器真实选文件 + 收件人按信头展开，并修掉草稿线程被增量抹掉）、服务端搜索与会话分页（服务商 SEARCH 覆盖窗口外 + 命中按 UID 取回 + 游标分页不抹历史不弹横幅）、真连接 C37 partial：163 绑定/收信/回复发出实测通过，IDLE·已读·Sent 副本·附件真机待回报，QQ/Gmail/Outlook 未验）。真服务商逐项手动验证见 `docs/real-provider-checklists.md`。

## 12. 三方接入抽象层（2026-11-21）

发现页的「广告 / 游戏 / 小程序」三类内容原本硬编码在视图里，现统一走 `src/adapters.js` 的 provider 契约。默认 provider 仍是**本地内置**：三页 DOM、文案、内联样式逐字不变（e2e-adapters A1–A3 用 `getAttribute('style')` 与文本全串锁死），零网络请求。

- **契约**：`provider = { id, label, list(ctx) }`，`ctx = { state, scoped, remote }`——本地读按邮箱过滤后的种子，远端读已映射数组。广告另有两个副作用位 `report(event, ad)` / `dismiss(ad)`。映射器 `mapRemoteAd/Game/Mini` 是纯函数：字段不齐**逐条丢弃**而不是整批失败（宁可不展示，也不渲染半截广告）。
- **视觉**：远端素材复用同一套 `.ad-card / .game-card / .mini-item` 与 `--grad-*` 令牌，仅新增 `.ad-note`（加载/错误一行提示）与 `.game-frame`（内嵌游戏）。远端广告不归属邮箱 → 不渲染来源色标签（`SrcTags` 传 null 自然为空）。
- **合规与不可覆盖项**：广告标识由渲染层固定为 `AD_TAG`「广告」，素材字段无法去掉；落地页 `<a target="_blank" rel="noopener noreferrer">`；上报走 `no-cors` GET，失败静默——广告永远不能挡住读信。
- **内嵌游戏**：只接受 `https` 素材；iframe `sandbox="allow-scripts allow-same-origin allow-popups"` + `referrerPolicy="no-referrer"`，不给 `allow-top-navigation`。成绩回传协议 `postMessage({ source:'mailgame', game, score })`，非本协议/非在册游戏一律忽略；最佳成绩与内置游戏同构，按「邮箱范围 + 游戏」存 `state.bestGame`。
- **微信小程序**：`wx-open-launch-weapp` 三要件（微信内 UA + 认证服务号 JS-SDK 签名 + JS 接口安全域名）任一不满足就退化成可点按按钮 + 引导文案，**不留按不动的死按钮**。模板 HTML 由 `weappTemplate()` 生成，素材字段进模板前转义（那里是字符串拼接，不转义即 XSS）。
- **签名服务**：`server/wechat.mjs` 做 `access_token → jsapi_ticket → sha1`，凭据只从 `MAILMSG_WX_APPID/MAILMSG_WX_APPSECRET` 读，ticket 缓存 + 并发单飞，`GET /api/wechat/config?url=` 仅回传 `appId/timestamp/nonceStr/signature`；未配置时 `200 + ready:false + hint`。响应与错误文本都不含 appsecret/ticket。
- **配置存储**：接入参数独立存 `mailmessage-h5-adapters-v1`，与业务快照 `mailmessage-h5-v1` 分离——参数写坏不污染会话数据；远端素材只存内存（`ui.remote`），不落盘以免陈旧投放复发。
- **入口**：我 → 设置 → 三方接入（`Adapters` 视图）逐项选来源、填接口、看错误。接入步骤与前置条件见 `docs/third-party-integration.md`。
- **验收**：verification C38（`src/adapters.test.mjs` 9 项 + `server/test/wechat.test.mjs` 6 项 + `node test/e2e-adapters.mjs` 15/15，含 demo 三页逐字回归）。