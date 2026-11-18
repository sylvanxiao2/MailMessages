# MailMessage 邮信 · 启发评估报告（改版前走查）

- 走查对象：`prototype/index.html` 单文件交互原型（19 个页面态）+ `prototype/preview/` 实测截图
- 框架：Nielsen 10 启发式 + 响应式 + 性能（12 维）
- 日期：2026-11-17 · 入口：product-design / audit（入口 C，改版项目）
- 结论：**0 blocker / 2 major / 8 minor**。功能闭环与错误恢复（撤销链路）健全；问题集中在视觉语言统一性、表面深度与信息层级——即「美观」改版的主战场。

## 一、Findings

| ID | 维度 | 严重度 | 问题 | 证据 | 建议 | 工作量 |
|---|---|---|---|---|---|---|
| F1 | 一致性 | major | 图标三套混用：Tab 线性 SVG / 功能格 emoji+渐变 / 头像汉字+渐变 | m-main.png Tab vs 发现功能格；MAIN_TABS.discover cicon | 统一线性/双 tone SVG 体系；功能格浅底单色图标 | medium |
| F2 | 美学 | major | 表面单层扁平（白底+发丝线），无 elevation/纹理；登录页通用渐变堆叠 | m-main/m-chat 全平；VIEWS.login | 三级 paper 表面+柔和阴影+邮票齿孔/邮戳 motif；登录品牌化构图 | medium |
| F3 | 美学 | minor | 来源标签 9.5px 白字压饱和底，过小且挤占标题行 | .src-tag；m-main 名字行 | 10px 浅底深字或移 meta 行 | quick-win |
| F4 | 一致性 | minor | emoji 作功能图标跨平台不一致 | 各 VIEWS cicon/llogo/empty | 功能图标全换内联 SVG；emoji 仅内容性场景 | medium |
| F5 | 识别 | minor | 范围入口 affordance 弱：caret 13px、胶囊 132px 截断 | .scope-btn/.scope-pill；m-dd | 胶囊并入触发器整块可点；caret 加大 | quick-win |
| F6 | 帮助 | minor | 界面内嵌大段原型说明（发现卡/游戏脚注/账号脚注）成噪音 | m-discover-qq 说明卡 | 收敛为一行 hint 或「?」气泡/侧栏 | quick-win |
| F7 | 灵活 | minor | 写信芯片触区 24-28px < 44px | compose .chip | 最小高度+padding 补触区；删除叉独立热区 | quick-win |
| F8 | 可见 | minor | 置顶/删除仅长按，无可见入口 | data-longpress=thread；提示仅在侧栏 | 行内「⋯」按钮开既有动作面板；长按保留 | quick-win |
| F9 | 美学 | minor | 字阶平：品牌/标题无 display 处理 | 字阶变量；m-login | display 字阶（品牌/登录/空状态），正文不变 | quick-win |
| F10 | 美学 | minor | 视图 push/pop 硬切，无过渡 | renderApp 重建 #app | 180-220ms 位移+淡入；尊重 reduced-motion | medium |

## 二、机会点矩阵（改版主题）

| 机会点 | 覆盖 findings | 优先级 | 理由 |
|---|---|---|---|
| O1 统一视觉语言（一套图标+字阶+品牌 motif） | F1 F4 F9 | high | 「美观」最直接杠杆，不动信息架构 |
| O2 层叠表面与深度（elevation+阴影+邮票纹理+导航动效） | F2 F10 | high | 从微信仿制升级为有品牌识别的现代界面 |
| O3 信息层级清理（标签/meta 重排+说明收敛+范围入口强化） | F3 F5 F6 | medium | 来源区分更清晰而非更挤 |
| O4 触达与可发现性（44px 触区+会话可见动作） | F7 F8 | medium | 小改动显著提升可用性与可探索性 |

## 三、走查中确认的优势（改版不得破坏）

- 错误恢复：删除/解绑/忽略/广告/待办全链路 toast+撤销，隔离复测通过。
- 错误预防：地址格式校验、发送门槛提示、清空/解绑二次确认。
- 现实匹配：邮件=气泡、群发=群聊、Re: 引用、附件芯片，隐喻完整。
- 用户控制：范围全局单一开关、写信发件可手动改、深色/字号持久化。
- 响应式：≤520 移动断点与 ≥1060 桌面手机框+侧栏均实测无溢出。
- 性能：单文件零外部请求；localStorage 同步写入规模小，无卡顿证据。

## 四、下游建议

Audit → Brief（v2 方向锚点：O1/O2 为策略主维，F1-F10 进 constraints「不得再犯」）→ 在现有单文件原型上实施视觉层重设计（载体待用户确认）→ Check/QA 走查新稿 → 重拍预览与验证记录。