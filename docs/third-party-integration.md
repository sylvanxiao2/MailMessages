# 三方接入指引（广告 / 游戏 / 小程序）

发现页三类内容已抽成 provider 契约（`mailmessage-h5/src/adapters.js`，设计见 `DESIGN.md §12`）。
**当前状态：三类专业默认走本地内置数据源，未接任何真实联盟/平台，页面零网络请求。**
本文写清「拿到账号后要做什么」，以及哪些是产品/合规红线、不能通过配置绕过。

入口：**我 → 设置 → 三方接入**。每项先选「第三方接口」，再填接口地址，保存即拉取；
拉取失败或素材全部被丢弃时，页面上方会出现一行可读的错误说明（不会静默变空白）。

---

## 1. 广告（联盟 CPS/CPM 位）

### 前置条件
1. 广告联盟后台开通 Web/H5 代码位，拿到：**素材接口地址**、**代码位 ID（pid）**、**曝光/点击上报地址（可选）**。
2. 素材接口必须允许跨域（返回 `Access-Control-Allow-Origin`），且返回 JSON。

### 配置
| 字段 | 说明 |
| --- | --- |
| 接口 | 返回 `{ "ads": [...] }` 或直接数组 |
| 代码位 | 拼进上报参数与素材 id，用于计费归因 |
| 上报 | 曝光/点击/负反馈的 GET 打点地址（留空则不上报） |

### 素材字段
```json
{ "pid": "p1", "title": "限时五折", "desc": "一句话卖点", "brand": "联盟A",
  "cta": "立即预订", "detail": "长文案（本地详情弹窗用）",
  "color": "#C2571B", "landing": "https://…/click" }
```
- **必填** `title` + `desc`，缺任一即丢弃该条；`landing`（或 `clickUrl`）缺失时按本地素材处理，点击弹详情而非跳转。
- 广告标识「广告」由渲染层固定输出，素材里没有任何字段能去掉或改写它（合规要求，不做配置项）。

### 验收
- 发现 → 广告：卡片数 = 合法素材数（坏素材被丢弃且有提示）；
- 点 CTA 新窗口打开落地页且带 `rel="noopener noreferrer"`；「不感兴趣」立即移除 + 撤销；
- 联盟后台/打点服务应看到 `e=impression|click|dislike&pid=…` 各一次。

---

## 2. 游戏（H5 游戏盒子 / 联运）

### 前置条件
1. 平台提供 H5 游戏列表接口（JSON），每款游戏一个 **https** 的可直接 iframe 打开的地址。
2. 平台侧需允许被嵌入（无 `X-Frame-Options: DENY` / CSP `frame-ancestors` 限制）。

### 素材字段
```json
{ "id": "puzzle", "title": "第三方拼图库", "desc": "一句话玩法",
  "url": "https://game.example/puzzle/index.html", "icon": "https://…/i.png", "color": "#8B5CF6" }
```
- **必填** `title` + `https` 的 `url`；`http` 一律丢弃（公网页面会被混合内容拦截）。
- 点击进入内嵌播放页（`sandbox="allow-scripts allow-same-origin allow-popups"`、`no-referrer`、不允许顶层跳转）。

### 成绩回传协议
游戏内（iframe）向宿主页面发：
```js
parent.postMessage({ source: 'mailgame', game: '<列表里的 id，映射后为 g-<id>>', score: 120 }, '*')
```
- `source` 非 `mailgame`、`score` 非有限数字、游戏不在册 → 忽略。
- 最佳成绩按「邮箱范围 + 游戏」存本机 `state.bestGame`，切邮箱即切纪录，与内置两款同一套文案（`本邮箱最佳 N 分 →`）。

---

## 3. 小程序（微信内 H5 → 真小程序）

跳转用官方开放标签 `wx-open-launch-weapp`，三个条件缺一不可：

1. **认证服务号**（企业主体，未认证/订阅号不支持开放标签）。
2. 服务号后台「JS 接口安全域名」加入承载本 H5 的域名，并把域名校验文件放到站点根目录。
3. **签名服务**可达：前端只拿 `appId/timestamp/nonceStr/signature` 四个值调 `wx.config`。

### 本机签名服务（参考实现）
```bash
cd mailmessage-h5/server
MAILMSG_WX_APPID=wx你的AppID MAILMSG_WX_APPSECRET=你的AppSecret \
MAILMSG_WX_ALLOWED_ORIGINS=https://h5.example.com node index.mjs
# GET http://127.0.0.1:8787/api/wechat/config?url=<不含 # 的页面地址>
```
- 未设置这两个环境变量时接口返回 `200 { ready:false, reason:"NOT_CONFIGURED", hint:"…MAILMSG_WX_APPID…" }`，前端据此降级，不会报错白屏。
- `MAILMSG_WX_APPID` 与 `MAILMSG_WX_APPSECRET` 必须成对配置；只配一个时返回 `INCOMPLETE_CONFIG`，不会请求微信。
- `MAILMSG_WX_ALLOWED_ORIGINS` 是逗号分隔的来源白名单（只填协议、域名和端口，不带路径）。未配置时仅允许本机开发签名，但脱敏预检会判定为不可公网发布；配置非法或页面来源不在名单内时拒绝签名，不请求微信。
- 部署前运行脱敏预检；就绪退出 `0`，配置缺失/非法退出 `1`，输出不含 AppID、AppSecret 或 ticket：
```bash
node wechat-preflight.mjs
```
- `access_token` / `jsapi_ticket` 在内存缓存并提前 5 分钟过期、并发单飞；**appsecret 与 ticket 永不出现在响应或错误文本里**。
- 页面地址中的 `#` 片段由前端截掉后再送签名（微信按不含 `#` 的 URL 校验）。

### 部署边界（重要）
本项目的后端按红线**只监听 `127.0.0.1`、CORS 仅放行 localhost**，不公网暴露邮件服务。
真机微信要能拿到签名，需把**签名接口单独部署**到公网（同一份 `server/wechat.mjs`，只开放 `/api/wechat/config`），
然后在「三方接入 → 小程序 → 签名」里填那个地址；不设公网邮箱服务。默认留空即走同域 `/api/wechat/config`（本机开发用）。

### 降级矩阵
| 环境 | 表现 |
| --- | --- |
| 微信内 + 签名就绪 | 渲染 `wx-open-launch-weapp`，点按直跳小程序（`path` 自动补 `.html`，留空为小程序首页） |
| 微信内 + 签名失败/未配置 | 列表上方一行原因（如「JS 接口安全域名」提示），条目仍是可点按按钮 |
| 非微信浏览器 | 按钮 + toast「在微信中打开本页以跳转小程序」，绝不渲染按不动的开放标签 |

---

## 4. 不变的红线

- 前端依旧**不新增任何依赖**；接入配置独立存 `mailmessage-h5-adapters-v1`，坏配置不污染业务快照；远端素材只存内存，不落 localStorage。
- 邮箱凭据与三方接入完全隔离：广告/游戏/小程序接口拿不到账号、会话、地址簿中的任何内容。
- 三方内容永远只作为「素材」渲染：广告标识不可覆盖、落地页 `noopener`、游戏 iframe 沙箱化、小程序模板字段转义、上报失败静默。
- 未接联盟时 demo 三个页面的 DOM/文案/内联样式与接入前逐字一致（`node test/e2e-adapters.mjs` A1–A3、A9、A14–A15 锁死）。

## 5. 自测命令

```bash
cd mailmessage-h5
node --test src/*.test.mjs            # 抽象层纯函数 9 项（映射/丢弃/转义/上报/环境判定）
cd server && node --test test/*.test.mjs   # 服务端全量回归（含微信签名与预检命令）
cd .. && npm run build && node test/e2e-adapters.mjs   # 浏览器端到端 15 项（假联盟站 + headless Chrome）
npm run build && node test/e2e-live.mjs                # live 邮箱链路 7 项回归
```
