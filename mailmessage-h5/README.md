# 邮信 MailMessage H5

「以邮件为消息」的微信式 H5 应用：每封邮件是一条聊天气泡，群发邮件自动成为群聊。
由 `prototype/index.html` 完整移植并视觉重设计，React 18 + Ant Design Mobile 5 + Vite 7，
**demo 模式完全离线**：无 CDN、无运行时网络请求，`dist/` 已随仓库构建好，可直接静态托管或双击本地服务查看。
可选的 **live 模式**接一个只监听本机的 Node 服务收发真实邮件（见下）。

## 运行

```bash
cd mailmessage-h5
npm install        # 首次
npm run dev        # 开发服务 http://localhost:5173
npm run build      # 产物输出到 dist/（base './'，可任意子路径托管）
npm run preview    # 预览构建产物 http://localhost:4173（strictPort）
```

不装依赖也可直接用任意静态服务器托管 `dist/`，例如 `npx serve dist`。

## iPhone 安装演示版（PWA）

`dist/` 已包含 Web App Manifest、180/192/512px 图标和 iPhone 主屏幕元信息。把 `dist/` 发布到 **HTTPS** 静态托管后：

1. iPhone Safari 打开部署地址。
2. 点底部「共享」。
3. 选择「添加到主屏幕」。
4. 确认名称「邮信」，点「添加」。

主屏幕图标打开后为独立窗口；数据仍只保存在该浏览器本地。这个静态包是 **demo**，不包含 live IMAP/SMTP 服务、邮箱凭据或 `server/data/`；真实邮件测试仍按下文在本机服务上进行。

## live 真实邮件模式（可选）

默认是 **demo 模式**（本地种子、完全离线）。应用内置一个可选的 **live 模式**：接一个只监听本机的 Node 服务，用真实 IMAP/SMTP 收发邮件，仍映射成同样的聊天气泡。demo 与 live 共用同一套视图，互不干扰（各自独立 localStorage）。

```bash
# 1) 起本机服务（Node ≥22）
cd mailmessage-h5/server
npm install                 # 运行时依赖仅 express / imapflow / nodemailer / html-to-text
node index.mjs              # 生产：http://127.0.0.1:8787（同时托管 dist 静态站与 /api）

# 演示级真协议（无需真实账号）：内置明文 mock IMAP/SMTP，仅测试模式可用
MAILMSG_MOCK=1 node index.mjs

# 2) 浏览器打开 http://127.0.0.1:8787/ （或前端 npm run dev 后访问 5173，/api 走代理）
#    我 → 设置 → 数据模式 → 切到 live → 我 → 绑定邮箱 → 绑定新邮箱
```

- **凭据红线**：授权码/密码/OAuth Client ID 只在绑定页提交到本机服务并加密保管，接口/页面/日志永不回显；`server/data/` 不入包。
- **服务默认只绑 `127.0.0.1`**，CORS 仅放行 localhost/127.0.0.1；前端永不渲染邮件 HTML（仅纯文本）。
- **手机真机验证（可选，仅可信局域网）**：先在电脑上放开监听 `MAILMSG_BIND=0.0.0.0 node index.mjs`，启动日志会打印本机局域网 IPv4；**再在电脑上（本机标签页）我 → 设置 → 远程访问 → 设置口令**，否则手机打开只会看到「远程访问未开放」。iPhone 与电脑连同一个 Wi-Fi，Safari 打开 `http://<该地址>:8787`（Windows 首次需放行防火墙 8787），输口令解锁后「共享 → 添加到主屏幕」就是全屏 App 式体验。这是 H5，**不需要也不能做 `.ipa` 安装包**。**凭据红线不因放开监听而让步**：绑定与 OAuth 发起只认从本机来的请求，手机上点绑定会得到 403 与提示「请在电脑上打开 127.0.0.1 完成绑定」——所以流程是「电脑绑好 → 手机看信/回信/点附件/等 IDLE 推送」，验完去掉 `MAILMSG_BIND` 重启回 loopback。Gmail/Outlook 的 OAuth 回调地址必须逐字是 `http://127.0.0.1:8787/...`，换设备就对不上，因此 OAuth 类只能在电脑上绑。
- **远程访问门禁（应用层第二道）**：非本机来源访问 `/api/*` 必须先过口令（scrypt 校验 + 30 天会话 cookie，HttpOnly/SameSite=Lax）；口令错误连续 5 次锁一分钟，口令与会话表存在服务数据目录 `auth.json`（只存散列，不存明文，也不存原始 token）。
  改口令或清除口令立即吊销全部会话；已登录设备可在本机「远程访问」页逐个退出。**未设口令时远程一律 403**，本机 `127.0.0.1` 免登录。
- **首拉近 30 天、每文件夹（INBOX+Sent）最多 200 封**；IDLE 实时推送、断线指数退避重连、已读双向同步、UIDVALIDITY 变更全量重建。
- 真实服务商（QQ/网易/Gmail/Outlook）逐项手动验证见 **`docs/real-provider-checklists.md`**。其中**网易 163（授权码）已真机实测**：绑定转「已同步」、近 30 天会话与中文主题正常、回复已发出；
  该轮暴露的「已发送文件夹名不是 Sent → 引擎永久离线 → 回复发不出去」已修复（该文件文末有实测记录）。2026-11-26 自收发复验确认 IDLE/SSE 首事件约 935 ms、已读归零、INBOX/Sent 同 Message-ID 归并为一条；中文附件下载 183 B 且哈希一致。授权测试邮件已完成删除/回收站单行聚合/恢复，并最终纠偏为 INBOX 与已发送各一份、回收站为空；未执行彻底清除。QQ/Gmail/Outlook 未连过，163 的窗口外老信、回复全部、真实分页、>10MiB 与恢复后附件重下仍未验。
- **附件按需下载**：会话里点开附件条目，本机服务才按 `UID + 文件夹 + IMAP 段号` 向邮箱取那一段字节（≤10MiB，`MAILMSG_MAX_ATT_BYTES` 可调，超限回 413 并提示去网页端下载）；图片就地预览，其余保存到下载目录。附件正文不进缓存、不落盘，响应带 `Content-Disposition: attachment` + `nosniff`，绝不在应用内渲染邮件附件。
- **发附件（live）**：写信页「添加附件」直接选本地文件，随本次发送以 base64 走 `/api/send`（不上传到别处、也不落盘）。默认单封与合计各 ≤10MiB、单次 ≤10 个（`MAILMSG_MAX_SEND_BYTES` 可抬单封/合计，超限当场中文提示并指路网页端），服务端先校验字节再凭 SMTP 发信，收信方拿到的是标准 MIME 附件（文件名含中文走 RFC 5987）。附件内容只活在内存，**刷新页面即失效**：恢复草稿时会挑掉失效附件并提示重新添加，宁可整封不发也不会静默少带附件。
- **回复 / 回复全部**：回复对象按「被回的那一封信」的信头算——别人的信回给他，自己发出的群发副本回给那封信的主收件人；打开「回复全部」才扩到发件人+原收件人，原抄送仍走 Cc（输入框上方 title 直接列出收件人）。自己永远不在收件人里，抄送不会被塞进 To。
- **搜索整个邮箱（live）**：邮件页的搜索框先问服务商（IMAP `UID SEARCH TEXT`），覆盖**整个邮箱**、含最近 30 天同步窗口之外的历史邮件；服务商答不了才回落本机缓存，并在结果上方如实写「仅搜了最近 30 天已同步的邮件」——不会把「没搜那么远」显示成「邮箱里没有」。搜到的信若不在本机缓存，点开那一刻才按 UID 取回那一封（顺带带回整条会话，可直接继续回信）；已在缓存里的直接开，不跑第二趟网络。会话名与没发出去的草稿仍由本地那段负责（服务端搜的是邮件，不是人名）。
- **会话分页**：会话列表一次取 20 条，底部「加载更多会话」按游标取更老的一页，按线程 id 去重接在后面；来新信触发的增量刷新不会把已翻出的历史抹掉，翻页也不当新到件弹横幅。
- **删除与回收站（live）**：删除会话先复制到服务商回收站，成功后才按 UID 精确移除源邮件；可在提示条撤销，也可在「我 → 回收站」查看全文、恢复或彻底删除。回收站按 Message-ID 聚合成一行，但保留全部物理 `refs` 与各自的 `sourceFolder`；来源随服务状态持久化，恢复一次覆盖全部副本，刷新/重启后仍各回原箱。无 UIDPLUS 时按来源找到软删原件揭标记，不重复 COPY。没有回收站时只打删除标记；服务商不支持精确清除时拒绝彻底删除，绝不裸 `EXPUNGE` 误删同箱其他邮件。真机差异见 `docs/real-provider-checklists.md` C49。
- 端到端自检（需先 `npm run build`）：`node test/e2e-live.mjs`（自起 mock+服务+headless Chrome，退出码 0=全过，二十一项，含真实选文件发附件、回复全部的收件人断言、窗口外搜索命中取回、会话分页，以及删除/撤销/回收站查看/恢复/彻底删除）。
- 手机真机步骤与逐项清单见 **`docs/real-provider-checklists.md`** 的「iPhone 真机验证」一节。

## 三方接入（广告 / 游戏 / 小程序，可选）

发现页的广告、游戏、小程序三类内容走统一的 provider 抽象层（`src/adapters.js`）。**默认全部是本地内置数据源，页面零网络请求**；开通广告联盟 / H5 游戏平台 / 微信认证服务号后，在 **我 → 设置 → 三方接入** 填接口地址即可切换，视图与样式不用改。

```bash
# 微信开放标签跳小程序所需的签名服务（本机参考实现，凭据只走环境变量）
cd mailmessage-h5/server
MAILMSG_WX_APPID=wx… MAILMSG_WX_APPSECRET=… node index.mjs
# GET /api/wechat/config?url=<不含 # 的页面地址> → { ready, appId, timestamp, nonceStr, signature }
```

- 接入步骤、素材字段规范、游戏成绩回传协议、微信三要件与降级矩阵、以及「哪些红线不能靠配置绕过」见 **`docs/third-party-integration.md`**。
- 自检：`node test/e2e-adapters.mjs`（假联盟站 + headless Chrome，15 项：demo 三页逐字不变 + 远端素材丢弃/沙箱/降级）。

## 三种外观（设置 → 外观风格）

根节点 `data-theme` 切换，持久化于 localStorage：

| 主题 | 键 | 风格 |
| --- | --- | --- |
| 纸感浅色（默认） | `paper` | 暖纸三级 elevation、邮政绿 #07824F + 邮票琥珀 #FFB020、邮票齿孔/邮戳 motifs、展示字体标题 |
| 深色玻璃 | `night` | 深绿黑底、半透明 rgba + backdrop-blur 玻璃层、亮绿 #2BD98A 强调（亮底深字保证对比度） |
| 清新渐变 | `candy` | 暖粉渐变页面底、18–22px 大圆角、玫红 #D6336C 活泼配色 |

每个主题均覆写 antd-mobile CSS 变量（`--adm-color-primary/background/text/border/box` 等）。

## 功能地图

- **登录**：进入演示 / 重新开始（重置种子数据）。
- **邮件**：顶部标题下拉切换 全部邮箱 + 3 账号（色点/地址/未读/勾选），范围胶囊并入触发器；
  会话行含来源色标签、置顶/免打扰/未读/草稿标记、每行可见 ⋯ → 置顶/免打扰/清空/删除（确认 + 撤销），长按同菜单；搜索即时按范围过滤。
- **聊天**：主题+正文气泡、附件 chips → 邮件详情 Popup（发件人/收件人/抄送/收发邮箱/时间，签名不重复追加）；
  陌生发件人横幅 → 存入通讯录改名；**草稿横幅固定于导航栏下**（不随消息滚走）→「继续编辑」全量回填收件人/抄送/主题/正文/附件；
  回复自动 `Re:` + 签名；2.6–4.6s 模拟回信（含 typing）；进入演示约 18s 后模拟来信。
- **写信**：发件邮箱 read-only chip（=当前范围）、收件人 chips（选择器或裸输入 回车/逗号 提交，校验 + 未存标记，半截地址跨页不丢）、
  抄送（**抄送地址一并成为会话成员**）、主题、模拟附件、正文；≥2 收件人自动建/复用群聊；未存联系人自动入库（归属发件账号）；返回自动存无损草稿。
- **通讯录**：字母索引 + 侧轨跳转、陌生发件人（存入/忽略+撤销/按地址添加）、群聊、标签、联系人详情（备注/星标/**标签编辑**/发邮件/建群）。
- **发现**：RSS 订阅（按范围过滤、文章阅读标记、订阅归入当前邮箱）、广告（详情/不感兴趣+撤销）、
  游戏（邮票翻翻乐 8 对、眼疾手快；最佳成绩**按邮箱范围**记录）、小程序（邮件待办按邮箱增删改+撤销；汇率换算/今日天气全邮箱通用）。
  三类内容均可切换为第三方 provider（广告联盟 / H5 游戏平台 / 微信小程序），默认本地内置，见「三方接入」。
- **我**：资料（邮信号/昵称/签名/头像色+图案）、绑定邮箱（统计/查看=切范围跳邮件/设主/解绑确认+撤销并转移孤儿会话/绑定新邮箱）、
  设置（通知/声音开关整行可点、三主题切换、聊天字号 5 档、签名、导出 JSON 下载、退出登录清存储；live 模式另有「数据模式」「系统通知」与「访问口令与已登录设备」）、关于。
- **全局**：toast + 每动作独立撤销、视图 push/pop 200ms 滑入淡出（尊重 `prefers-reduced-motion`）、
  原型说明段落折叠为一行提示 + 「?」弹窗；桌面 ≥1060px 居中手机框 + 左侧品牌说明。

## 存储与深链

- 持久化键：`mailmessage-h5-v1`（localStorage，单 JSON）。退出登录会清除。
- URL hash 深链（截图/调试用）：`#/?entered=1&theme=night&tab=contacts&view=chat&id=t2&fid=&aid=&scope=`
  支持 `entered / theme / tab / view / id / fid / aid / scope`，boot 时解析一次（`#/` 前缀可省略）。

## 目录

```
src/
  store.js            种子数据 + 全部业务动作 + useSyncExternalStore + hash boot
  api.js              live 模式对本机服务的 fetch/SSE 封装（错误归一 + 门禁码复核）
  live-adapter.js     live 数据 → 本地状态的合并纯函数（hydrate / 草稿与自发线程接回 / 分页合并 / 命中去重 / 来源与文件夹文案）
  live-adapter.test.mjs 上述合并口径单测（node --test）
  reply.js            回复收件人纯函数（按被回那封信的信头展开 To/Cc，自己永不进收件人）
  reply.test.mjs      回复收件人单测（node --test）
  gate.js             远程访问状态 → 界面决定的纯函数（open/locked/unconfigured/offline）+ 门禁错误码判定
  gate.test.mjs       门禁状态机纯函数单测（node --test）
  notify.js           到件通知决策纯函数（按账号基线差分 / 同会话聚合 / 权限四态 / 在看与免打扰不弹）
  notify.test.mjs     到件通知纯函数单测（node --test）
  adapters.js         三方接入抽象层：广告/游戏/小程序 provider 契约 + 素材映射 + 微信开放标签判定
  adapters.test.mjs   抽象层纯函数单测（node --test）
  icons.jsx           全部功能图标为内联 SVG（emoji 仅作内容：记忆卡面/头像图案）
  ui.jsx              Avatar/Cell/Empty/PageNav/Dialog/ActionSheet/ToastHost 等共享件
  theme.css           三主题 tokens + antd-mobile 变量覆写 + 全部布局样式
  App.jsx             视图栈路由 + 手机框 + 状态栏 + 桌面侧栏（被门禁挡住时改渲染口令页）
  views/              Login / Main / Chat / Compose / Picker / ChatInfo /
                      ContactsViews / DiscoverViews / MeViews / Remote（登录页 + 口令与会话管理）
public/              PWA manifest 与 180/192/512px 主屏幕图标
preview/              15 张无头 Chrome 截图（login、main-paper/night/candy、chat、chat-night、
                      compose、contacts、discover、discover-night、me、settings-candy、games-night、desktop 1280x900、edge-notfound）
dist/                 已构建产物（离线可用）
server/               live 模式本机服务（Node ≥22）：index/api/sync/mapper/mime/search/providers/vault/auth/wechat + test/（mock IMAP/SMTP + 单测集成）
test/e2e-live.mjs     live 端到端自检（headless Chrome CDP，自起 mock+服务）
test/e2e-adapters.mjs 三方接入端到端自检（假联盟素材站 + headless Chrome）
test/pwa.test.mjs     PWA 入口元信息、manifest、图标尺寸与构建产物自检
DESIGN.md             三主题设计系统（令牌表/字阶/组件/对比度实测/深链/异常态/走查验收/live 模式）
verification.json     浏览器实测记录（50 项检查：demo 31 + live C32–C37 + 三方接入 C38 + 合并前审阅 C39 + 附件/嵌套正文/真机通道 C40–C44 + 远程访问门禁 C45 + 到件通知 C46 + 发附件与回复全部 C47 + 服务端搜索与会话分页 C48 + 删除/回收站/恢复 C49 + iPhone PWA 安装层 C50，含产物 sha256 与局限说明）
```

## 实现说明

- antd-mobile 的 Dialog/ActionSheet/Popup 通过 `getContainer` 限制在手机框内；
  Toast 为自研 `ToastHost`（antd-mobile Toast 不支持 getContainer，且需要每动作独立撤销）。
- 字号 5 档（小/标准/大/特大/超大）沿用原型 0–4 档语义。

## 质量门禁（实测见 verification.json）

- 三主题文本对比度均 ≥ 4.5:1（最低 4.61）；图形对象 ≥ 3:1。
- 主触控目标 ≥ 44px（含输入链/小按钮/选择器项）；小图标热区 `::after` 外扩 10px 并经 elementFromPoint 验证；
  Switch 热区外扩 45×54 且整行可点（防双触发）；字母索引轨 24px 满足 WCAG 2.5.8 最小目标。
- 键盘 focus-visible 统一 2px primary 描边；转场 200ms，尊重 `prefers-reduced-motion`；运行时零网络请求。
- 三方接入（C38）：抽象层 9 单测 + 微信签名 6 单测 + 浏览器 15 项端到端；未接联盟时 demo 三页 DOM/文案/内联样式逐字不变且零远端请求。
- 合并前审阅（C39）：安全红线九项逐项读码复核（loopback 绑定、CORS 白名单、TLS 校验、凭据不落盘不入包、mock 门禁、30 天/200 封、微信签名、URL 参数不作服务端请求）全 PASS；
  修复四处——live 发信给新地址后「一次增量刷新即抹掉整条新会话、重载也看不见」（改为发信成功后补拉已发送 + 新建会话按 `account:Message-ID` 对齐 + 增量覆盖时接回未回显的自发线程）、
  未归一错误回显底层文本（可能含绝对路径）、mock 的 SMTP 不留已发送副本、页面重载/SSE 重连空窗内的新邮件不自愈（改为流建连成功即补拉一次对齐）。
- 附件按需下载（C40–C43，代码/测试级完成）：附件清单以服务商 `BODYSTRUCTURE` 的段号为准（自研 MIME 解析只作正文兜底），`GET /api/attachments` 按 UID+section 取字节，mock 夹具 300 字节非 ASCII 二进制经 base64 分片往返逐字节复核；下载只占内存、超限 413、`attachment`+`nosniff`+`no-store`；浏览器端点开图片就地预览、其余落下载目录，demo 模式附件仍为静态展示。C43 修复嵌套正文：带附件的真实邮件几乎都是 `multipart/mixed → multipart/alternative + 附件`，旧的扁平边界扫描把 alternative 整段跳过→ 正文空白（附件照常，反而掩盖了问题）；现改递归收集（按各自的 Content-Type/CTE/charset 解码，仍保留「首个 text/plain 胜出」），引擎层实测 imapflow 对嵌套结构给段号 1.1/1.2 + 2 且按段取回字节逐字节相等。该轮 e2e 加固（收件人填好后插一次真实增量刷新）暴露并修复：后台刷新按地址归一联系人 id，本地新建的收件人随机 id 被改写后 `draft.to` 悬空 → 收件人退化成随机串发给 SMTP。
- 15 张预览截图逐张目视无溢出/裁切/不可读；桌面与移动布局均验证；QA 轮全视图 × 三主题对比度/几何复扫零失败（verification.json C13–C16）。
- 异常态 edge 轮（C17–C21）：发件人 read-only 跟随邮箱范围；搜索/待办/广告空态区分并可恢复；5 详情视图 not-found 带返回出口（修复 lastMsg 空安全启动崩溃）；汇率负数钳制与输入长度上限；新增元素三主题对比度 ≥4.5:1。六态矩阵 14 屏 47 态见 `spark-output/edge/mailmessage.md`。
- 设计走查 check 轮（C22–C27）：13 项发现全修复复验——草稿无损闭环（固定草稿横幅+继续编辑）、抄送成为群成员、深链白名单、发现徽标 99+、反应游戏定时器清理、裸输入地址跨页保留、标签编辑落地、待办 aria 动态、下拉 Escape、解绑撤销恢复范围、签名去重、天气横向滚动条主题化；320×568 九屏无溢出；draft-bar 三主题对比度 5.24/9.16/5.61。
- iPhone 真机通道（C44）：监听地址改读 `MAILMSG_BIND`（默认仍 `127.0.0.1`，红线不动），显式放开时启动日志打印局域网地址并两行警示；
  `POST /api/accounts` 与 `/api/oauth/start` 先过 `requireLoopback`，非本机来源 403 `NOT_LOOPBACK` + hint 指路回电脑，**拒绝发生在试连与落库之前**；
  `isLoopbackAddr` 认 IPv4 127/8、`::1`、双栈 `::ffff:127.x`，取不到地址按非本机拒绝。前端零改动（API 走相对路径，手机从本机服务托管的 dist 打开即同源）。
- 远程访问口令与会话（C45）：`MAILMSG_BIND` 放开的是端口，读信资格改由应用层门禁给。`server/auth.mjs` 管口令（scrypt N=2¹⁵/r=8，只落 salt+散列）与会话（存 sha256(token)，30 天，表上界 20，改/撤口令即全吊销，连错 5 次锁 60 秒）；
  `api.mjs` 的门禁中间件只挂在 `/api/` 之前（静态外壳放行——否则手机连口令页都打不开，这缺陷是浏览器实测撞出来的），`health/status/login` 三个入口在外，其余非本机请求无会话即 401/403；
  口令与会话管理自身只认 loopback。新增码 `AUTH_REQUIRED/AUTH_NOT_CONFIGURED/AUTH_LOCKED/LOGIN_FAILED` 与服务商侧 `AUTH_FAILED`（400）严格分开，不改既有契约。
  前端 `src/gate.js` 是把状态翻译成界面决定的纯函数（服务问不到就当离线、绝不凭空锁人），登录屏、`我 → 设置 → 远程访问`（本机改口令/看会话/逐个退出，远程只读 + 退出登录）；
  会话被吊销后页面下一次请求或断流即回登录页（复核只在确认被拦时拆连接，避免网络抖动打断退避重连）。提示里的端口按实际监听端口生成：本机实测另一程序占了 `127.0.0.1:8787`，写死 8787 会把人指到别的 App。
- 到件通知（C46）：`mail-new` 只带 `{account}`，「哪封是新信」由前端判。`src/notify.js` 是纯函数决策层（按账号基线差分 / 同会话聚合 / 权限四态 / 在看与免打扰不弹），store 在每轮拉取后拿本账号线程 diff 一次。
  首轮只建基线不响（开机、切范围、绑定解绑后重来——历史信不是新信）；只算入站（自己发出的回显与「已发送」副本静默入库）；未读只信服务端下发，前端不自增。
  呈现三层各自可关：应用内横幅（正在读的会话与免打扰会话不弹，同会话多封并成「×× 等 N 封」）、提示音（一轮只响一声）、系统通知（`tag=会话 id` 同会话替换，点击直达；权限只在用户主动打开开关时请求，不支持/已拒绝/待授权/已授权四种环境文案各不同，构造失败静默降级）。
  顺带修两处：状态翻回 ready 的边沿补拉一次并重建基线（页面恰好在「同步中」窗口加载完时首拉是旧快照，之后不会再有 `mail-new`）；`pagehide(persisted)` 断开 EventSource、`pageshow` 重连（进 bfcache 的旧文档还占着同源 6 条连接之一并继续收事件，可见页的请求会排队到超时）。
  页面关闭后的后台推送不做：那需要公网可达的推送端点，与「邮件服务不出本机」冲突。
- 发附件 + 回复全部（C47）：附件走 `/api/send` JSON 内联 base64（不引 multipart 依赖、不上传别处、不落盘），字节只活在内存的 `uiFiles`，草稿只存 `{fid,name,size}`——`localStorage` 因此永不含附件内容（浏览器实测：落盘含文件名、不含 base64）；刷新后 fid 失效，恢复草稿当场挑掉气泡并提示「附件不随草稿保留」，发送前发现字节已丢则**整封不发**（绝不静默少带附件）。服务端 `prepareOutboundAttachments` 先校验数量/文件名/大小再凭 SMTP 发信（默认单封与合计各 10MiB、10 个，`MAILMSG_MAX_SEND_BYTES` 可抬），超限回结构化 413 + 中文 hint；`express.json` 上限抬到 25mb 只为让 handler 的提示赢过 body-parser 的裸 413。
  回复对象由纯函数 `src/reply.js` 决定，输入是**被回复那一封信的信头**而非会话成员表：单回取主收件人，回复全部才把发件人+原收件人进 To、原抄送保持 Cc；自己永不进收件人、跨 To/Cc 去重、信头缺失才退回成员表。该轮实测撞出真缺陷：客户端把自发信统一记成 `from:'me'`，认不出是自己就会把字面量 `me` 当地址上行，服务商回 `EENVELOPE No recipients defined`——现按自发约定处理并在出门前用 `isEmail` 兜底。
  顺带修掉老缺陷：草稿只挂在「服务端还没有这条线程」的本地线程上，`keepUnechoedSent` 只认「消息全部由我方发出」→ 写一半的草稿被一次增量刷新抹掉；改名 `keepLocalOnly` 后草稿线程一并接回，`liveRefresh` 也先把它喂进 hydrate（否则重载即丢）。四层测试 src 25 / server 78 / 根 `npm test` 汇总 114 / e2e-live 14（G7/G7b/G8 三条新增，两次负向对照各钉住一处：摘掉附件透传 → 实收无 multipart；摘掉 `me` 约定 → 第二封回信发不出去）/ e2e-adapters 15 全绿，demo 31 项检查零变化。2026-11-26 真 163 补验：仅发一封中文附件自收发邮件，INBOX/Sent 标准 MIME 附件投递成功，应用内下载 183 B 与原文件 SHA-256 一致；浏览器选文件、回复全部、刷新后附件草稿与 >10MiB 仍未验。
- 服务端搜索与会话分页（C48）：搜索先问服务商（`UID SEARCH [CHARSET UTF-8] TEXT "…"`，INBOX 与已发送各一趟，覆盖 30 天/200 封同步窗口之外的历史），命中只 FETCH 信头、已在缓存的才补正文与附件；imapflow 把 SEARCH 失败折成 `false` 而不抛错，因此 `false` 一律当「搜不了」并回落本机缓存；服务商返回 OK 空数组但缓存已有命中时也判为假阴性并回落，来源三态 `imap/cache/mixed` 如实上屏（回落时明说「仅搜了最近 30 天」，绝不显示成「邮箱里没有」）。窗口外那封点开才走 `/api/messages/open` 按 UID 取回整封并带回整条会话（只允许本引擎同步过的文件夹，任意 mailbox 探测 404）；已同步的命中直接开本地会话。`/api/threads` 加 `limit/before`（不带 limit 整量返回，老契约逐字不变），前端「加载更多」按线程 id 去重接在后面、增量刷新不抹已翻出的历史、翻页绝不弹到件横幅。mock 因此补了真的 SEARCH 协议（对解码后的信头与正文比对，未知条件回 BAD 而非忽略条件）与 `mailbox`/`searchUnsupported`/`searchEmpty` 三个测试开关。四层测试 src 38（含三方接入层 9）/ server 86 / 根 `npm test` 汇总 127 / e2e-live 16（G9 窗口外命中取回 + G10 分页补齐，两次负向对照：强制回落缓存 → 窗口外的信搜不到；整表替换且翻页走到件差分 → 翻页后只剩 10 条并弹 10 条横幅）/ e2e-adapters 15 全绿，demo 31 项检查零变化。2026-11-26 真 163：已知标记触发 SEARCH OK 空数组假阴性，修复后回落缓存且 `total=1,uniqueMessageIds=1`，页面明确仅搜最近 30 天；窗口外老信、真实分页及其余服务商仍未验（见 `docs/real-provider-checklists.md` C48）。
- 删除/回收站/恢复/精确永久清除（C49）：mock 协议 `delete.test.mjs 19/19`、完整回归 `npm test 164/164`（e2e-live 21/21、e2e-adapters 15/15）与真实浏览器端到端通过；有 Trash 必须 COPY 成功后才动源件，UIDPLUS 可用才精确 UID EXPUNGE，无 UIDPLUS 禁裸 EXPUNGE，无 Trash 只软删，映射不确定即保留源件。2026-11-26 真 163 已对唯一授权邮件完成删除、回收站单行聚合、一次恢复两个物理副本及最终原目录纠偏：INBOX/已发送各一份、回收站为空、搜索 total=1；修复了来源丢失导致全部恢复到已发送的缺陷，来源按 UIDVALIDITY+UID 持久化，无 UIDPLUS 分支也有揭标记回归。未执行真实彻底清除与恢复后附件重下，QQ/Gmail/Outlook、真机无 UIDPLUS/无 Trash 仍未验，不能把 mock 删除安全结论外推为全服务商真机验收。
- iPhone PWA 安装层（C50）：`index.html` 增加相对路径 manifest、Apple Touch Icon、standalone 与主题色元信息；`public/` 提供 180/192/512px 图标，Vite 原样复制到 `dist/`。`test/pwa.test.mjs` 3/3，完整回归 `npm test 167/167`，生产构建成功；390×844 headless Chrome 渲染登录页无溢出，manifest 与图标 HTTP 200。未生成 `.ipa`，iPhone Safari「共享 → 添加到主屏幕」需在 HTTPS 部署后由用户真机确认。
- 设计验收 qa 轮（C28–C31）：9 维度 5 项 deviations 全修复复验——11 个 `--grad-*` 入口渐变令牌×3 主题（paper 逐字不变、36 对比度配对零失败）、night todo 图标 on-primary、写信发送 disabled 态、字阶/白名单文档对齐；响应式四断点（900/1280/320/667×375）实测无溢出；check 13 findings 复核 13/13 解决。