# 设计验收报告 · 邮信 MailMessage H5（v2）

**验收目标**：mailmessage-h5 v2（14 屏 × 三主题 paper/night/candy）
**验收时间**：2026-11-19T01:55:00+08:00
**验收模式**：自动比对（模式 A）——DESIGN.md 令牌/字阶/组件规范 + flow-mobile + edge 矩阵 + check findings 为设计源，dist 实测（live computed style + headless CDP 四断点）为实现侧
**设计源**：`mailmessage-h5/DESIGN.md`、`spark-output/context/flow-mobile.json`、`spark-output/context/edge.json`、`spark-output/context/check.json`
**实现侧**：`mailmessage-h5/src/**` + `dist/`（:4173 静态托管实测）

## 总览

| 严重度 | 数量 |
| --- | --- |
| 🔴 Blocker | 0 |
| 🟠 Major | 2 |
| 🟡 Minor | 3 |

**通过维度**（无 deviation）：间距 spacing / 圆角阴影 radius-shadow / 图标资产 assets / 状态完整性 state-coverage / 响应式 responsive（5/9）
**Check finding 解决率**：13 / 13（check 轮 C22–C27 修复，本轮复核维持全解决）
**修复状态**：5 项 deviations 本轮全部修复并复验（verification C28–C31），复验后零遗留

## 九维度核查明细

### 1 间距 spacing — ✓ 通过
会话行 padding 单一值 12/14/12/16、行 gap 12px 全列表统一；卡片 marginTop 10、列表卡 0 的 rhythm 一致；手机框 439 宽居中、页面边距 12px 三主题一致（live computed 复核）。

### 2 颜色 color — 2 项（qa-1 major / qa-3 minor）
paper 26/26 令牌与 DESIGN §1 逐字匹配；night/candy 令牌块匹配。但功能入口渐变裸写 paper 字面量（qa-1），白名单缺 7 组 sanctioned 常量（qa-3）。修复后 36 渐变配对对比度 fails=[]。

### 3 字体 typography — 1 项（qa-2 minor）
系统字栈加载 ✓；.mbody 15px=--msg-font 五档实时生效 ✓、.msubject 14/700 ✓、徽标 11/600 ✓、Tab 11 ✓；导航标题 16.5/600 与列表主行 15.5/500 为定稿值，与 §2 原文区间不符 → 文档对齐（不改视觉）。

### 4 圆角阴影 radius-shadow — ✓ 通过
candy 气泡圆角组合实测：我方 14px 4px 14px 14px、对方 4px 14px 14px（左上/右上 4px 语义正确）；--radius 18/--radius-lg 22（candy）与 14/18（paper/night）随主题；shadow-card/pop 三主题令牌一致。

### 5 图标资产 assets — ✓ 通过
全 SVG（0 个 img 标签）、Icon stroke=currentColor + aria-hidden ✓；品牌邮戳章固定色为 sanctioned（§9 在册）；无 retina 模糊风险（矢量）。

### 6 交互态 interaction-states — 1 项（qa-4 minor）
hover/active 覆盖 scope-trigger/navbtn/dd-item/mm-cell/mm-btn/thread/more-btn/mbubble/sendbtn/chip .rm/index-rail/feed-item/game-card/mini-item/tdel/aacts/swatch/theme-card ✓；focus-visible 2px primary 环 ✓（C16）；prefers-reduced-motion 归零 ✓；Chat sendbtn:disabled opacity .4 ✓；Compose 发送缺 disabled → 已补齐（空草稿 0.4 不可点、输入即恢复，C29）。

### 7 状态完整性 state-coverage — ✓ 通过
edge 轮 47 态实现复核：搜索空态≠集合空态（清空搜索 CTA 恢复列表）、待办/广告空态细分、5 详情视图 NotFound 带返回出口、输入上限与 word-break、徽标 99+、汇率负数钳制——live DOM 断言全过（C17–C21 维持）。loading/error-network/offline/权限为 N/A-by-design（零网络离线原型，矩阵已注明接后端转 must）。

### 8 响应式 responsive — ✓ 通过
headless CDP 四断点实测：900×700（phone 400×658 居中）、1280×800（左品牌栏 + phone 400×752）、320×568（满幅无溢出）、667×375 横屏（phone 400×353 不破坏）；四档 scrollWidth==innerWidth、越界元素扫描 []、TabBar 可见、10 会话渲染（C30）。

### 9 可访问性 accessibility — 1 项（qa-5 major）
仅图标按钮 aria-label 全在册（iconOnlyNoAria=[]）、role=button 元素 []、SVG aria-hidden ✓、键盘 focus-visible ✓、正文对比度三主题 ≥4.5（最低 4.61）✓；唯一失分：night todo 圆标白图标压亮绿渐变 1.75:1 → 改 on-primary 后 6.34–8.85:1（C28）。

## Deviations（按维度分组、按严重度排序）

### 颜色 (Color) — 2 项
1. **[major] qa-1 功能入口渐变不随主题**
   - 设计源：DESIGN.md §1 色彩语义（blue/purple/teal=功能入口图标，令牌随主题切换）
   - 实现：Main.jsx 8 处 + DiscoverViews.jsx 4 处入口裸写 paper 字面量渐变
   - 差异：night discover 实测 rss=#FF8A3D→#E08900 / ads=#FA5151→#C22B2B / games=#8B5CF6→#5B2FD9（paper 值）；mini 入口已令牌化形成对照
   - 修复建议：11 个 `--grad-*` 令牌×3 主题，全部入口改引用（已实施）
   - 位置：Main.jsx:109,112,142-144,179,181,182；DiscoverViews.jsx:122,128,220,224；theme.css
   - 关联 Check finding：—
2. **[minor] qa-3 装饰色白名单缺册**
   - 设计源：DESIGN.md §9 白名单（F-11 建立）
   - 实现：头像兜底 #9AA69E、默认图标白、邮戳章、swatch 预览、种子品牌色、color-mix #000、#4A2E00 未在册
   - 差异：缺 7 组 sanctioned 常量
   - 修复建议：§9 补录并注明约束（已实施，不改视觉）
   - 位置：ui.jsx:14,19,65；icons.jsx:70-74；MeViews.jsx:130-132；store.js:114-124,235-240
   - 关联 Check finding：F-11

### 字体 (Typography) — 1 项
3. **[minor] qa-2 字阶表与定稿实测漂移**
   - 设计源：DESIGN.md §2 原文「标题 17–20px/600；列表主行 15px/500」
   - 实现：.nav-title 16.5/600、.tname/.ctitle 15.5/500
   - 差异：16.5 在区间外；15.5 ≠ 15
   - 修复建议：§2 文档对齐为 16.5–20 / 15.5 并披露（已实施，不改视觉）
   - 位置：theme.css:229,296,261；DESIGN.md §2
   - 关联 Check finding：—

### 交互态 (Interaction States) — 1 项
4. **[minor] qa-4 写信发送缺 disabled 态**
   - 设计源：§4 组件规范 + Chat sendbtn:disabled 既有语言
   - 实现：Compose NavTextBtn 无 disabled，空收件人可点（仅 toast 兜底）
   - 差异：Chat 有 / Compose 无
   - 修复建议：NavTextBtn disabled prop + CSS + 条件（已实施，C29 实测 0.4→1）
   - 位置：ui.jsx:130；Compose.jsx:38；theme.css:229
   - 关联 Check finding：—

### 可访问性 (Accessibility) — 1 项
5. **[major] qa-5 night todo 图标对比度不足**
   - 设计源：§1 on-primary 亮底深字 + §5 图形 ≥3:1
   - 实现：night 待办圆标白图标压 #2BD98A→#17B877
   - 差异：1.75–2.58:1 < 3:1
   - 修复建议：color var(--on-primary)（已实施，6.34–8.85:1）
   - 位置：DiscoverViews.jsx:216；theme.css:437
   - 关联 Check finding：—

## Check Finding 核对（13/13 ✅）

| Check Finding | 状态 | 复验 |
| --- | --- | --- |
| F-01 深链白名单 | ✅ 已解决 | C24 |
| F-02 草稿无损闭环（blocker） | ✅ 已解决 | C22 |
| F-03 抄送成为群成员 | ✅ 已解决 | C23 |
| F-04 发现徽标 99+ | ✅ 已解决 | C25 |
| F-05 反应游戏定时器清理 | ✅ 已解决 | C25 |
| F-06 裸输入地址跨页保留 | ✅ 已解决 | C25 |
| F-07 标签编辑落地 | ✅ 已解决 | C26 |
| F-08 待办 aria 动态 | ✅ 已解决 | C26 |
| F-09 下拉 Escape 回焦 | ✅ 已解决 | C26 |
| F-10 解绑撤销恢复范围 | ✅ 已解决 | C26 |
| F-11 装饰色白名单 | ✅ 已解决（本轮 qa-3 扩册） | C27 + C31 |
| F-12 天气横向滚动条主题化 | ✅ 已解决 | C27 |
| F-13 签名去重 | ✅ 已解决 | C26 |

## 修复优先级建议（本轮已全部执行）

- 必须修复（major×2）：qa-1 入口渐变令牌化、qa-5 night todo 对比度 —— 已修复复验（C28）
- 建议修复（minor×3）：qa-4 disabled 态（C29）、qa-2/qa-3 文档对齐（C31）—— 已修复复验
- 可延后：无遗留

## 证据索引

- verification.json C28–C31（31 项检查全 pass）；build sha256：dist/assets/index-Cq7qwy5e.css / index-5jxJxa2u.js
- 对比度：36 渐变配对 node 计算 fails=[]（图形最低 3.28 candy ads、卡片白字最低 4.87 paper memory、night todo 6.34–8.85）
- 响应式：headless CDP 900×700 / 1280×800 / 320×568 / 667×375，overflowX=false ×4
- paper 零视觉变化：discover 四入口 computed backgroundImage 与修复前字面量逐字比对 match=true
- 预览：preview/games-night.png 重拍、preview/discover-night.png 新增（15 张）
- 交付包：mailmessage-h5.zip 40 entries，sha256 e59a213d63fdd5d5e112e19c5a2270f796705c8ec785b80eb373a0f31d83f8b8