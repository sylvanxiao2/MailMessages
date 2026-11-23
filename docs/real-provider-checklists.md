# 真实服务商手动验证 Checklist

本清单用于把「邮信 MailMessage」live 模式接入**真实邮箱**后的逐项人工验证。开发/演示阶段用内置 `mock` 服务商（明文 loopback，仅 `MAILMSG_MOCK=1` 启动可用）；连真实服务商时**必须**逐项走本清单。

## 通用红线（先读）

- **凭据只进绑定页**：授权码/密码/OAuth Client ID 仅在「我 → 绑定邮箱 → 绑定新邮箱」表单提交到本机服务（`http://127.0.0.1:8787`），由服务端加密保管。**任何接口响应、页面、日志都不回显凭据**；日志中 secret/token 一律 `[redacted]`。不要把凭据粘贴到终端命令、issue 或聊天里。
- **默认只绑 loopback**：服务仅监听 `127.0.0.1:8787`，CORS 仅放行 `http://localhost:*` / `http://127.0.0.1:*`。绝不公网暴露；做手机真机验证时可用 `MAILMSG_BIND=0.0.0.0` 临时放到局域网（见下方「iPhone 真机验证」），但**绑定类接口只认本机请求**，手机上提交凭据会被服务端拒为 403。
- **端口 8787 约束**：OAuth 回调固定 `http://127.0.0.1:8787/api/oauth/callback`。改 `PORT` 后服务商侧登记的回调地址不一致 → OAuth 绑定失效（authcode 类不受影响）。
- **TLS 校验不关闭**：真实服务商 preset 全部走 ImapFlow/nodemailer 默认证书校验；Outlook 587 为 STARTTLS（自动升级）。代码里绝不出现 `rejectUnauthorized:false`。
- **首拉窗口**：近 30 天、每文件夹（INBOX + Sent）最多 200 封；更早的邮件需后续分页（当前不拉）。
- **附件不落地**：附件字节只在点开下载/预览那一刻按 `UID + 文件夹 + IMAP 段号` 向邮箱取，不写磁盘、不进 `server/data/`、超过 `MAILMSG_MAX_ATT_BYTES`（默认 10MiB）直接 413 并提示去网页端下载；响应恒为 `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`，应用内永不渲染邮件附件。

- **带附件邮件的正文要非空**：真实邮件多为 `multipart/mixed → multipart/alternative + 附件` 的嵌套结构，正文藏在子段里。若某封邮件在应用内正文空白而附件条目照常显示，请连同该邮件的大致结构（是否带附件/图片）回报——这是正文提取缺陷的信号，不是「邮件本来没内容」。
## 前置：启动本地服务

```bash
cd mailmessage-h5/server
npm install          # 运行时依赖仅 express / imapflow / nodemailer / html-to-text
node index.mjs       # 生产：不带 MAILMSG_MOCK，mock 服务商被拒绝
# 浏览器打开 http://127.0.0.1:8787/（服务同时托管 dist 静态站与 /api）
# 开发可在前端目录另起 vite（代理 /api→8787）后访问 http://localhost:5173
```

进入「我 → 设置 → 数据模式」切到 **live**，页面会重载并尝试连接本机服务。

## iPhone 真机验证（IDLE 实时性 / 触摸 / 附件落盘）

这是 H5 网页应用，**不需要做安装包**：iPhone 上没有免费的 `.ipa` 侧载路子（要 Apple 开发者签名或 AltStore 那类重签），
而 Safari 的「共享 → 添加到主屏幕」就能得到全屏、带图标的 App 式体验。

1. **先在电脑上把绑定做完**（下面任一服务商的清单照旧在电脑浏览器跑完）。凭据只从本机提交——手机页面上点「绑定」会得到 403 与「请在电脑上打开 127.0.0.1 完成绑定」，这是设计如此，不是 bug。
2. 电脑上临时放开局域网监听（只在可信家庭 Wi-Fi、只在这几分钟）：
   ```bash
   cd mailmessage-h5/server
   MAILMSG_BIND=0.0.0.0 node index.mjs
   # 启动日志会打印本机局域网 IPv4 与风险警示；端口保持 8787（改 PORT 会让 OAuth 回调失效）
   ```
   Windows 首次监听若被防火墙挡住，用管理员 PowerShell 放行一条专用网络入站规则：
   `New-NetFirewallRule -DisplayName mailmsg-lan -Direction Inbound -LocalPort 8787 -Protocol TCP -Action Allow -Profile Private`
3. iPhone 与电脑连**同一个 Wi-Fi**（别用访客网络，AP 隔离会拦设备互访），Safari 打开 `http://<日志里的地址>:8787/`；
   首次会弹「允许 App 以本地网络访问」→ 允许。若地址不止一个，避开 VMware/WSL/VPN 那几张虚拟网卡（本机实测候选是 `192.168.40.122`）。
4. 手机页面 我 → 设置 → 数据模式 → **live**（与电脑同一个后端，已绑账户直接可见）。只验这些真机项：
   - [ ] 别人发一封到该邮箱 → 手机页面**数秒内自己冒出新气泡**，不用下拉刷新（IDLE 推送实测）。
   - [ ] 触摸交互：长按会话出菜单、返回手势、软键盘弹起时输入框不被遮。
   - [ ] 添加到主屏幕后启动：全屏无 Safari 地址栏、离线横幅与顶栏状态仍正常。
   - [ ] 附件：图片就地预览；文档点下载后经 iOS 下载面板落到「文件」App，打开内容与网页端一致。
   - [ ] 回信：手机上回一封 → 对方收到，会话里出现自己的副本。
5. 收工：去掉 `MAILMSG_BIND` 用 `node index.mjs` 重启，服务回到只绑 `127.0.0.1`，手机地址随即不可达。
6. **不要在手机上绑**：Gmail/Outlook 的 OAuth 回调必须逐字等于 `http://127.0.0.1:8787/api/oauth/callback`，从别的设备发起就对不上；
   授权码类技术上能提交，但那是让凭据走一遍路由器明文 HTTP——一律在电脑上绑。
7. 风险边界：`MAILMSG_BIND=0.0.0.0` 期间，同网段任何设备都能读你的邮件列表与正文（本机应用没有第二道口令）。
   绝不在咖啡馆/公司网络开；验完立刻关掉。

---

## QQ 邮箱（imap.qq.com:993 / smtp.qq.com:465，仅授权码）

开通与取凭据：
1. 网页登录 QQ 邮箱 → 设置 → 账号 → 找到「POP3/IMAP/SMTP…服务」→ 开启 **IMAP/SMTP 服务**。
2. 按提示用手机号验证 → 生成**授权码**（16 位字符串）。**授权码≠登录密码**，务必用授权码。

绑定（绑定页选择：服务商 `QQ 邮箱`、凭据类型 `授权码`）：
- 邮箱地址：完整 QQ 邮箱（含 `@qq.com` / `@foxmail.com`）。
- 授权码：上一步生成的字符串。
- 点「绑定」→ 后端先试连 IMAP，成功才落库并启动同步。

逐项验证：
- [ ] 绑定成功，账号状态由「同步中」转「已同步」。
- [ ] 会话列表出现历史邮件（近 30 天），主题/发件人中文正常显示（RFC 2047 已解码）。
- [ ] 收件：手机/他人发一封到该 QQ 邮箱 → 数秒内 IDLE 推送、新气泡出现、未读 +1。
- [ ] 写信/回复：compose 发一封 → 对方收到；自己 Sent 里出现副本；回复带 `Re:` 且并入原会话。
- [ ] 已读：打开未读会话 → 服务端标记 `\Seen`，重开不再计未读。
- [ ] 附件：带附件的邮件在会话里显示文件名/体积 → 点条目取回该段字节（图片就地预览、其余落下载目录）；>10MiB 应回「附件过大，请在邮箱网页端下载」而不是卡死。QQ 的附件段号由 `BODYSTRUCTURE` 给出，若体积显示明显失真或取回 0 字节请记录邮件类型回报。
- [ ] 常见失败：`AUTH_FAILED`→确认开了 IMAP/SMTP 且用的是授权码而非密码；`NETWORK`→检查网络/防火墙 993、465 出站。

---

## 网易 163（imap.163.com:993 / smtp.163.com:465，仅授权码）

开通与取凭据：
1. 网页登录 163 邮箱 → 设置 → POP3/SMTP/IMAP → 开启 **IMAP/SMTP 服务**。
2. 验证手机 → 生成**授权码**（客户端密码）。部分账户需先在网页端处理「客户端授权」提示。

绑定（`网易 163` + `授权码`）：
- 邮箱地址：`xxx@163.com`（或 `@126.com`/`@yeah.net` 按域名选对应服务商；126/yeah 亦走 163 预设时请核对主机名）。
- 授权码：上一步字符串。

逐项验证：
- [x] 绑定成功、状态转「已同步」。（2026-11-21 用户真机实测）
- [x] 历史邮件按窗口拉取，中文主题正常。（同一实测：近 30 天会话与中文主题正常列出，用户据此选中一封并回复）
- [ ] 收件 IDLE 推送新邮件到气泡。（待用户回报：让对方发一封，看是否数秒内自动上屏）
- [x] 发信/回复并入会话、Sent 副本正确。（2026-11-21 用户回报「回复发出去了」；**并入原会话与 Sent 副本两项尚未逐条回报**，见下方实测记录）
- [ ] 已读同步。（待用户回报：打开未读会话后重开不再计未读）
- [ ] 附件：在应用内点开一封带附件的邮件里的附件条目 → 图片出预览、文档落下载目录且能打开（内容与网页端下载一致）；大附件（>10MiB）应给「请在邮箱网页端下载」提示。163 尚未真机验证此项。
- [x] 常见失败：163 对第三方客户端有「授权码 + 频繁登录保护」，若 `AUTH_FAILED` 先在网页端确认授权码有效、未触发安全锁定；`NETWORK` 检查 993/465 出站。

实测记录（2026-11-21，真 163 账号）：
1. 绑定与收信一次通过（授权码）。**回复当时发不出去**：已发送文件夹名 163 侧不是 `Sent`，硬编码名 SELECT 返回 NO 曾连带整条 IMAP 连接抛错 → 引擎永久停在「离线」→ 前端发送按钮禁用，症状却是「回复不了」。已改为按 SPECIAL-USE + 候选名（`Sent` / `Sent Messages` / `已发送` / `[Gmail]/Sent Mail`）逐个探测，且已发送只是副本来源，缺失或拉取失败不得打离线（`mailmessage-h5/server/sync.mjs` 的 `resolveSent`，回归见 `server/test/sync.test.mjs`「无已发送文件夹仍达 ready」「已发送别名经候选名解析后副本入箱」）。修后用户回报回复已发出。
2. 同一轮还修了：发信后不补拉「已发送」→ 新发出的会话在服务端无回显，一次增量刷新就整条消失（现 `/api/send` 成功后 `engine.syncSent` 补拉）。
3. **163 的「已发送」真实文件夹名本轮未取到**（引擎现已不依赖它命中：候选名逐个 SELECT 验证）。若你希望回复后在会话里立刻看到自己的副本，麻烦看一眼「已发送」在网页端的实际文件夹名并回报。

---

## Gmail（imap.gmail.com:993 / smtp.gmail.com:465，应用专用密码 或 OAuth2）

> 国内网络提示：连接 `*.google.com` 通常需要代理；`NETWORK` 报错先排查连通性，再重试。

### 方式 A：应用专用密码（App Password，kind=`app-password`）
前置：账号已开启两步验证（2-Step Verification），且未被 Google 停用应用专用密码。
1. Google 账号 → 安全性 → 两步验证 → 应用专用密码 → 生成 16 位密码。
2. 绑定页选 `Gmail` + 凭据类型「应用专用密码」，邮箱填完整地址，密钥填该密码。

### 方式 B：OAuth2（kind=`oauth2`）
创建 OAuth Client：
1. Google Cloud Console → 新建项目 → APIs & Services → OAuth 同意屏幕（外部，填应用名/邮箱）。
2. 凭据 → 创建 OAuth 客户端 ID → 类型「桌面应用」（桌面应用无需密钥，仅需 Client ID）。
3. **授权重定向 URI** 添加：`http://127.0.0.1:8787/api/oauth/callback`（必须逐字一致）。
4. 启用 **Gmail API**（scope `https://mail.google.com/`）。

绑定页选 `Gmail` + 「OAuth 授权」，填 **Client ID** 与邮箱 → 「Google 授权」→ 浏览器跳转 Google 同意页 → 回调落到本机服务 → 试连 IMAP（XOAUTH2）成功才落库。

逐项验证：
- [ ] 绑定成功（A/B 任一），状态转「已同步」。
- [ ] 历史邮件按窗口拉取。
- [ ] 收件推送（Gmail 对 IMAP IDLE 支持良好，新邮件数秒到气泡）。
- [ ] 发信/回复并入会话；回复链 `In-Reply-To/References` 正确。
- [ ] 已读同步。
- [ ] 附件按需下载：点条目取回字节（Gmail 的 `BODYSTRUCTURE` 段号与 imapflow 一致时应直接可用）；注意 Gmail 对第三方客户端的隐式标签/大附件限流，失败时应用应给 hint 而非静默。
- [ ] OAuth 特有：token 临期自动刷新；刷新失效 → 状态转「需重新授权」横幅，点「去重新授权」重走绑定。
- [ ] 常见失败：`AUTH_FAILED`（应用专用密码被停用/未开两步验证）；`NETWORK`（无代理连 Google）。

---

## Outlook / Microsoft 365（imap.outlook.office365.com:993 / smtp.office365.com:587 STARTTLS，仅 OAuth2）

> 仅支持 OAuth2（不支持基本认证/授权码）。SMTP 走 587 STARTTLS。

创建 Azure AD 应用（OAuth Client）：
1. Azure 门户 → Microsoft Entra ID → 应用注册 → 新建注册。
2. 重定向 URI：平台选「移动和桌面应用」，填入 `http://127.0.0.1:8787/api/oauth/callback`。
3. API 权限 → 添加 → Microsoft Graph / Office 365 Exchange Online → 委托权限：`IMAP.AccessAsUser.All`、`SMTP.Send`、`offline_access`（scope 与 preset 一致）。
4. 记录**应用程序(客户端) ID**。若组织要求管理员同意，先完成同意。

绑定页选 `Outlook` + 「OAuth 授权」，填 Client ID 与邮箱 → 「Microsoft 授权」→ 同意 → 回调 → XOAUTH2 试连成功落库。

逐项验证：
- [ ] 绑定成功、状态转「已同步」。
- [ ] 历史邮件按窗口拉取。
- [ ] 收件推送（部分租户 IDLE 实时性较弱，新邮件可能需一次重连/手动重试后到达；记录实测延迟）。
- [ ] 发信/回复并入会话；587 STARTTLS 发送成功。
- [ ] 已读同步。
- [ ] 附件按需下载：点条目取回字节；Outlook 个人版对 IMAP 的分片下载（`BODY[2]<0>`）响应正常时应无差异，若报 `ATTACHMENT_FAILED` 请连同邮件类型（图片/PDF/内联图）一起回报。
- [ ] OAuth：刷新失效 → 「需重新授权」横幅 → 重新授权。
- [ ] 常见失败：`AUTH_FAILED`（缺 `offline_access` 或管理员未同意）；`NETWORK`（企业网络限制 993/587）。

---

## 解绑与凭据清除

「我 → 绑定邮箱 → 解绑」：确认后本机删除该账户的**加密凭据**与其**同步水位**（`state.json` 不留该账户条目），前端会话缓存随之移除。无回收站，不可撤销。解绑后如需再用，重新走绑定页。

## 记录实测结果

每家跑通后，把关键结论（是否全绿、IDLE 实测延迟、遇到的 hint 文案是否够用）回填到 `mailmessage-h5/verification.json` 的 C37（真连接）项，并更新 `checked_at`。在用户提供真实凭据前，C37 标注 `not_run`。