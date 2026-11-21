# 邮信 MailMessage · 子项目 1 设计 spec：真实邮件接通闭环（live 模式）

- **日期**：2026-11-20
- **状态**：待用户审阅
- **载体**：mailmessage-h5（React 18 + antd-mobile 5 + Vite 7 离线 H5，v2 三主题已 QA 验收）
- **上游决策**（2026-11-20 brainstorming 问答，用户原话选项）：
  - 目标形态 = 个人真实邮件客户端（单用户，无多租户/账号体系）
  - 首切片 = 收+发最小闭环（通讯录/群聊管理/草稿等仍本地）
  - 服务商 = QQ/163 授权码 + Gmail + Outlook 三类全接
  - 实测凭据 = 暂无真实凭据，先本地 mock IMAP/SMTP 协议级实测；真连接后验并如实标注
  - 架构方案 = A：独立本地 Node 后端 + 前端适配层（B 桌面壳 / C 云代理 已否决）

## 1. 背景与分解

轨道二（演示 → 真产品）分解为 4 个子项目，顺序 1→2→3→4（3 可与 2 部分并行）：

1. **真实邮件接通闭环（本 spec）**：IMAP 收 / SMTP 发 + 凭据加密保管 + 前端 live 数据层
2. 服务端持久化与多设备同步（冲突合并、备份、发送队列、跨账户线程合并）
3. 前端工程加固（bundle 拆分、监控/埋点、其余 edge must 态、隐私/条款页）
4. 发布与合规（托管、HTTPS/域名、真机兼容、灰度）

本 spec 只覆盖子项目 1。v2 演示模式（demo）行为与既有 31 项 verification 检查**完全不变**。

## 2. 架构与进程

- 新增 `mailmessage-h5/server/`，独立 `package.json`（Node ESM）。运行时依赖仅 4 个：`express`、`imapflow`、`nodemailer`、`html-to-text`。
- 端口：后端默认 `127.0.0.1:8787`，**只绑 loopback**；CORS 仅放行 `http://localhost:*` / `http://127.0.0.1:*` 源。
- 开发期：Vite dev server 将 `/api` 代理到 8787。生产期：`node server/index.mjs` 单进程同时服务 `dist/` 静态文件与 API。
- 模式开关：前端 localStorage 持久化 `mode: 'demo' | 'live'`。demo 不启动后端、走种子数据；live 启动拉 API，未绑定邮箱进绑定引导页。
- 目录：`server/index.mjs`（入口/静态服务）、`server/api.mjs`（路由）、`server/vault.mjs`（凭据库）、`server/providers.mjs`（预设与 OAuth）、`server/mapper.mjs`（邮件→线程）、`server/sync.mjs`（水位/IDLE/SSE）、`server/data/`（vault.json + key + state.json，**gitignore，不进 zip**）、`server/test/`（mock 服务器 + 测试）。

### 2.1 API 面（首切片全集）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | /api/health | 探活，返回 mode 能力与版本 |
| GET | /api/accounts | 已绑定列表：id/provider/email/状态；**不含任何凭据字段** |
| POST | /api/accounts | 绑定 {provider,email,kind,secret}（authcode/app-password）；**先试连 IMAP 成功才落库**；oauth2 kind 不经此口，由 callback 试连成功后落库 |
| DELETE | /api/accounts/:id | 解绑：删 vault 记录 + 停该账户 sync |
| POST | /api/oauth/start | {provider,clientId} → {url,state}；state 服务端内存存 10min TTL |
| GET | /api/oauth/callback | 服务商 loopback 回调：验 state → PKCE 换 token → 试连 → 落库 |
| GET | /api/threads?account= | 已映射线程列表（现有 thread 形状） |
| GET | /api/threads/:id/messages | 线程消息列表（现有 message 形状） |
| POST | /api/send | {account,to,cc,subject,body,inReplyTo} → SMTP 发送，返回 Message-ID |
| POST | /api/threads/:id/read | STORE +\Seen 该线程未读消息 |
| GET | /api/events | SSE：`mail-new` / `sync-status` / `reauth-needed` |

错误归一：`{code,message,hint}`，code 枚举 `AUTH_FAILED | NETWORK | SMTP_FAILED | REAUTH_NEEDED | VALIDATION | NOT_FOUND | SERVER`；hint 为服务商针对性可行动指引（前端直接展示）。

## 3. 凭据安全

- 库文件 `server/data/vault.json`：每条记录 `{id,provider,email,kind,secretEnc,oauth:{refreshEnc,accessEnc,expiresAt},createdAt}`，字段级 **aes-256-gcm** 加密（随机 IV + authTag 随记录存）。
- 密钥：首次运行生成 32 字节随机 keyfile `server/data/key`，权限 600；密钥与库同目录、同 gitignore。无口令派生（个人本机威胁模型，见 §10）。
- kind 枚举：`authcode`（QQ/163）、`app-password`（Gmail 备选）、`oauth2`（Gmail/Outlook）。oauth2 按需刷新 access token，IMAP/SMTP 走 **XOAUTH2**。
- 红线：API 响应永不回传凭据明文或密文；日志全量脱敏（email 可记、secret/token 一律 `[redacted]`）；`server/data/` 不进 git、不进交付 zip；凭据只经绑定页表单 → localhost API，**不进对话/浏览器 localStorage**。
- 绑定试连：authcode/app-password 先 IMAP LOGIN 成功才写库；oauth2 先换 token 再 XOAUTH2 试连成功才写库。失败返回 AUTH_FAILED + 服务商指引（开通 IMAP/SMTP、重生成授权码、检查两步验证）。
- 解绑即删密文记录；无回收站（凭据不留残）。

## 4. 服务商预设与 OAuth

| provider | IMAP | SMTP | 凭据 kind |
| --- | --- | --- | --- |
| qq | imap.qq.com:993 TLS | smtp.qq.com:465 TLS | authcode |
| 163 | imap.163.com:993 TLS | smtp.163.com:465 TLS | authcode |
| gmail | imap.gmail.com:993 TLS | smtp.gmail.com:465 TLS | app-password 或 oauth2 |
| outlook | outlook.office365.com:993 TLS | smtp.office365.com:587 STARTTLS | oauth2 |
| mock | env 指定（默认 127.0.0.1:1143） | env 指定（默认 127.0.0.1:1025） | authcode（任意非空） |

- `mock` 预设**仅当服务以 `MAILMSG_MOCK=1` 启动时可用**；生产启动拒绝 provider=mock（VALIDATION）。
- kind 受 provider 约束（绑定页按此渲染选项）：qq/163 仅 authcode；gmail 可选 app-password 或 oauth2；outlook 仅 oauth2；mock 仅 authcode。
- OAuth 端点：Gmail `accounts.google.com/o/oauth2/v2/auth` + `oauth2.googleapis.com/token`，scope `https://mail.google.com/`；Outlook `login.microsoftonline.com/common/oauth2/v2.0/authorize` + `/token`，scope `offline_access https://outlook.office365.com/IMAP.AccessAsUser.All https://outlook.office365.com/SMTP.Send`。两者均 **PKCE S256**。
- 回调固定 `http://127.0.0.1:8787/api/oauth/callback`（loopback 桌面客户端形态）。**OAuth 要求后端跑默认端口 8787**；改端口则 OAuth 不可用（绑定页明示）。
- **用户前置义务**：Gmail/Outlook OAuth 需用户本人在 Google Cloud Console / Azure 门户创建桌面类 OAuth 客户端（回调填上述 loopback 地址），把 client ID 填进绑定页；绑定页内置分步引导文案。授权码/应用密码类零前置配置。不代持共享 client secret。

## 5. 数据模型与线程映射

复用现有前端形状（`store.js` 的 thread/message/contact/account），前端选择器与视图零重构。

- **消息身份**：Message-ID 头为主键（缺失时服务端合成 `<uid@account>`）；IMAP UID 仅作 fetch 水位。跨次拉取按 Message-ID 去重。
- **线程化**：References + In-Reply-To 建并查集；无链消息回退「规范化主题」（剥 `Re:/Fwd:/答复:/转发:` 前缀、折叠空白、转小写）在同账户内合并。
- **single/group**：参与人 = 线程内 From∪To∪Cc 去掉本账户地址；剩 1 人 = single（peer=该地址），≥2 人 = group（name 取规范化主题）。与演示版「群发即群聊」语义一致。
- **账户归属**：thread.account = 拉到它的绑定邮箱 id。同一会话出现在两个邮箱时各显一条（scope 隔离）；跨账户合并归子项目 2。
- **方向/未读**：From == 本账户 → 我方气泡；`\Seen` 缺失计入 thread.unread；已读操作 STORE +\Seen 后重算。
- **联系人**：From 显示名自动建 contact（saved=false），陌生发件人横幅/存入流程复用现有 UI。
- **正文安全**：优先 text/plain；仅 HTML 的邮件服务端 `html-to-text` 转纯文本；**前端永不渲染邮件 HTML**（XSS 面为零）。
- **附件**：首切片仅列 `{name,size}` chips（复用现有附件 chip UI 展示元数据）；下载/上传归后续切片。
- **本地 overlay**：置顶/免打扰/标签/草稿仍留前端 localStorage，线程键 = `${account}:${rootMessageId}`（rootMessageId = 线程内最早一封消息的 Message-ID）；服务端只对邮件数据权威。

## 6. 同步与发信数据流

**收信**：
1. 绑定成功 → 首拉 INBOX + Sent：近 30 天、每文件夹上限 200 封（信封+正文+旗标）。
2. 水位 `server/data/state.json`：每账户每文件夹 `{uidValidity,lastUid,fetchedAt}`。
3. imapflow IDLE 长连接 → 新信事件 → 增量 FETCH(UID > lastUid) → SSE `mail-new` → 前端增量拉 threads。
4. 不支持 IDLE 的连接退 60s 轮询；断线指数退避重连（1s→2s→4s→…→60s 封顶），重连后从水位续拉；SSE `sync-status` 播报 syncing/offline/reconnecting。
5. UIDVALIDITY 变化 → 该文件夹水位作废全量重拉（上限内）。

**发信**：
1. POST /api/send → nodemailer（密码或 XOAUTH2）；Message-ID 由 nodemailer 生成并随响应返回。
2. 前端乐观追加气泡（携带返回的 Message-ID）；下次 Sent 同步按 Message-ID 去重对齐，不双显。
3. 回复：inReplyTo = 被回复消息 Message-ID，主题沿用现有 Re: 逻辑；**cc 并入线程成员**（沿用 check 轮 F-03 规则）。
4. SMTP 失败 → SMTP_FAILED + hint；**前端保留草稿 + 可重试 toast**（沿用草稿无损规则）；不做发送队列（子项目 2）。

**已读**：POST /api/threads/:id/read → 对该线程未读 UID STORE +\Seen → 重算 unread → SSE sync-status。

## 7. 前端接入

- 新增 `src/api.js`：fetch 封装（base `/api`、错误归一透传 hint）、EventSource 客户端（断线退避重连）、mode 读写 helper。
- `store.js`：加 `mode` 持久化；live 启动 hydrate accounts/threads/contacts 为现有 state 形状；`sendMail/sendReply/markReadToggle` live 走 API、demo 走本地；`simulateReply` 与 18s 模拟来信在 live 关闭（SSE 驱动真新信）。
- 绑定页：扩现有「我→绑定邮箱」视图——服务商预设下拉、邮箱输入、凭据密码框（type=password）、OAuth 按钮 + client ID 框 + 分步引导；实时校验（邮箱格式/凭据非空）。
- 同步状态：邮件页导航副标题显示 同步中/离线/需重新授权；reauth-needed → 绑定页横幅引导重新授权。
- **live 模式 edge must 态**（edge 矩阵 N/A-by-design 翻 must 的首批）：
  - loading-initial：线程列表/聊天骨架屏
  - loading-submit：发送按钮 disabled + spinner
  - error-network：横幅 + 重试按钮，保留已填数据与缓存可读
  - error-server：带 hint 的 toast
  - offline：横幅 + 缓存可读 + 发送禁用
  - permission-anonymous：未绑定 → 绑定引导页（保留意图：绑定后回原视图）
  - error-validation：绑定表单实时提示
  - empty-first-time(live)：「绑定第一个邮箱」CTA 空态
- demo 模式：以上全部不生效，种子与 31 项检查原样。

## 8. 错误处理矩阵

| 场景 | 服务端 | 前端 |
| --- | --- | --- |
| 绑定试连失败 | AUTH_FAILED + 服务商指引 | 绑定页 inline 错误，不落库 |
| OAuth state 过期/不符 | VALIDATION | 引导重新发起 |
| refresh token 失效 | REAUTH_NEEDED + SSE | 绑定页横幅，该账户暂停 sync |
| IMAP 断连 | 退避重连 + sync-status | 离线横幅，缓存可读 |
| SMTP 失败 | SMTP_FAILED + hint | 草稿保留 + 重试 toast |
| UIDVALIDITY 变化 | 全量重拉 | sync-status 播报 |
| 后端未启动（live） | — | health 失败 → 提示启动服务或切回 demo |

## 9. 测试与验收

**三层**：
1. `server/test/mock-mail-server.mjs`（node:net，IMAP4rev1 子集：CAPABILITY/LOGIN/SELECT/FETCH/STORE/IDLE/LOGOUT；SMTP 子集：EHLO/MAIL/RCPT/DATA/QUIT）。fixture 含 refs 链、群发、纯 HTML、未读旗标；控制口：注入新信（触发 IDLE）、强制认证失败、断连。
2. `node:test`：单测 = 线程映射器（refs 链/主题回退/群判定/方向）、vault 加解密 roundtrip + 错密钥失败、水位与 UIDVALIDITY 重置；集成 = 起 mock+server（MAILMSG_MOCK=1、ephemeral 端口）走 绑定→拉线程→发信→已读→注入新信→SSE 全链路断言。
3. 浏览器 e2e：复用现有 headless CDP 探针，live+mock 实测绑定 UI、骨架→列表、发信→气泡、断网横幅、reauth 横幅、demo 回归抽查。

**真服务商验证**：QQ/163/Gmail/Outlook 各一份手动 checklist（开通步骤/凭据获取/绑定/收发/已读/新信推送）；用户提供凭据后由本人在绑定页输入执行；在此之前 verification.json 真连接项标 `not_run`，**不谎报真连接成功**。

**门禁**：demo 既有 31 项检查保持全 pass；live 新检查追加 C32+；交付链惯例沿用（verification.json 只填真实证据、受影响 preview 重拍、zip 重算 sha256、memory 更新）。

**验收标准（Given/When/Then）**：
- Given mock 服务运行 When 绑定页填 mock 凭据 Then 试连成功落库、线程列表出现 fixture 线程且单/群判定正确
- Given 已绑定 When 打开线程 Then 气泡方向/未读/联系人自动入库与 fixture 旗标一致
- Given 已绑定 When 写信发送 Then mock SMTP 收到 DATA、乐观气泡出现、Sent 同步后不双显
- Given 线程有未读 When 标记已读 Then mock 收到 STORE +\Seen、unread 归零
- Given IDLE 连接 When 控制口注入新信 Then SSE mail-new → 列表增量出现新线程/消息
- Given mock 断连 When 浏览 Then 离线横幅 + 缓存可读 + 发送禁用；恢复后水位续拉不丢不重
- Given OAuth 凭据过期 When sync Then reauth-needed 横幅、该账户暂停、其余账户不受影响
- Given live 未绑定 When 启动 Then 绑定引导页；Given demo 模式 When 启动 Then 与 v2 行为逐字一致

## 10. 已知限制与残留风险

- loopback + CORS 意味着同机其他进程可调用本地 API：个人本机工具接受（与本机邮件客户端同级），不做登录态；私有部署到多用户机器前必须加鉴权（子项目 4 前置）。
- keyfile 与 vault 同目录：防的是 git/zip/日志泄漏与离线拷库，不防同机恶意进程读盘（同上威胁模型）。
- 跨账户同会话各显一条；无发送队列；附件仅元数据；html-to-text 对复杂排版有损（纯文本立场不变）。
- OAuth 需用户自建客户端且后端固定 8787 端口；Gmail 国内直连稳定性由用户网络决定（预设不含代理配置，后续可加）。
- 首拉 200 封/30 天为演示级上限；全量历史归档归子项目 2。

## 11. 明确不做（归后续子项目）

服务端持久化/多端同步/冲突合并/备份/发送队列/跨账户合并（2）；bundle 拆分/监控埋点/隐私条款页/其余 edge 态（3）；托管/HTTPS/域名/真机/灰度/多用户鉴权（4）；附件上传下载、邮件搜索服务端化、通讯录真数据化（2/3 视需）。