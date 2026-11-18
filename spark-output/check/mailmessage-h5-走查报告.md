# 设计走查报告

**走查目标**：mailmessage-h5 v2（14 屏 × 三主题 paper/night/candy，含 edge 轮补全）
**走查时间**：2026-11-18 夜 – 2026-11-19 凌晨（check 轮；复验证据时间戳见 verification.json checked_at）
**走查模式**：模式 A 自动走查（Read 源码逐类静态检查 + 真实浏览器实测复验）
**上游依据**：brief.json 设计标准（对比度 ≥4.5:1 / 触控 ≥44px / 转场 180–220ms + reduced-motion / 零运行时网络）+ flow-mobile.json 14 屏 + edge.json 47 态矩阵

## 总览

| 严重度 | 数量 |
| --- | --- |
| 🔴 Blocker | 1 |
| 🟠 Major | 7 |
| 🟡 Minor | 5 |
| ✅ Pass（类别无发现） | 4（信息架构 / 视觉层级 / 响应式 / 与 Brief 一致性） |

**本轮 13 项发现已全部修复并真实浏览器复验**（verification.json C22–C27；320×568 九屏无溢出复扫见 `spark-output/check/shots/`）。

## Findings（按严重度排序，含修复与复验状态）

### 🔴 Blocker

1. **[链路通畅性 1.4] F-02 草稿死胡同**：写信返回只存摘要字符串，会话页无恢复入口——收件人/抄送/主题/正文/附件全部丢失且不可恢复。
   - 出现位置：`mailmessage-h5/src/store.js pop()` + `src/views/Chat.jsx`
   - 修复建议：pop() 持久化完整 draftData；会话页提供「继续编辑」全量回填。
   - ✅ 已修复复验（C23）：draftData+摘要+时间戳写 localStorage；**draft-bar 固定于导航栏与滚动区之间**（首版置于滚动区内被自动滚底隐藏，截图复拍暴露后改固定位）；resumeDraft 全量回填实测（主题/正文/收件人 chip 恢复）；改收件人清旧来源草稿；clearChat 撤销链备份/恢复 draftData。固定位三主题对比度 5.24/9.16/5.61，钮高 44px。

### 🟠 Major

2. **[链路通畅性 1.3] F-01 深链无白名单**：view/tab/scope 非法值压入不存在视图或坏范围，落登录页/空列表。
   - 出现位置：`src/store.js bootFromHash`
   - 修复建议：VIEW_NAMES/TAB_NAMES/账号 id 白名单校验，非法值忽略。
   - ✅ 已修复复验（C22）：非法 view/tab/scope 深链实测忽略、正常进主壳。
3. **[链路通畅性 1.2] F-03 抄送被忽略**：cc 地址不成为会话成员、邮件详情无抄送行，与种子叙事「抄送全组」矛盾。
   - 出现位置：`src/store.js sendMail` + `src/views/Chat.jsx MailDetail` + `src/views/Compose.jsx`
   - 修复建议：to∪cc 建/复用会话、存 m.cc、详情增抄送行、写信增说明。
   - ✅ 已修复复验（C24）：群成员含 cc 地址、详情抄送行可见、compose-note 说明在位。
4. **[异常态 5.4] F-04 发现徽标无上限**：122 未读显示原始数字撑破徽标。
   - 出现位置：`src/views/Main.jsx`
   - 修复建议：徽标 99+ 上限。
   - ✅ 已修复复验（C25）：scope=all 下 122 未读，tab 与 RSS cell 均显示「99+」。
5. **[反馈 8.4] F-05 反应游戏定时器泄漏**：眼疾手快待触发态退出视图后重入残留 go/假成绩。
   - 出现位置：`src/views/DiscoverViews.jsx Reaction`
   - 修复建议：unmount 清全部定时器。
   - ✅ 已修复复验（C25）：单脚本内 进入→wait 态退出→重入 实测为 idle，无残留 go/成绩。
6. **[链路通畅性 1.4] F-06 裸输入地址跨页丢失**：写信半截收件人地址进选择器再返回即丢。
   - 出现位置：`src/views/Compose.jsx` + `src/store.js ui`
   - 修复建议：rawTo 移入 ui store。
   - ✅ 已修复复验（C25）：半截地址→选择器→返回，输入框原值保留。
7. **[文案 6.2] F-07 标签承诺落空**：标签空态承诺「设置标签」但无编辑 UI。
   - 出现位置：`src/views/ContactsViews.jsx contactDetail`
   - 修复建议：标签行可点 + 菜单项 setContactTag。
   - ✅ 已修复复验（C26）：标签行点击与更多菜单均可改标签，清空归未分组。
8. **[异常态 5.4] F-13 签名二次追加**：邮件详情对我方新发邮件重复追加签名；空签名留悬空分隔线。
   - 出现位置：`src/views/Chat.jsx MailDetail`
   - 修复建议：endsWith(signature) 去重、空签名跳过分隔线。
   - ✅ 已修复复验（C24）：新发邮件详情 sigCount=1；空签名无悬空线。

### 🟡 Minor

9. **[无障碍 9.4] F-08 待办 aria 静态**：勾选 aria-label 不随 done 切换。
   - 出现位置：`src/views/DiscoverViews.jsx todos`
   - 修复建议：动态「完成/标记未完成」。
   - ✅ 已修复复验（C26）。
10. **[无障碍 9.3] F-09 下拉无 Escape**：邮箱范围下拉不支持 Escape 关闭、不回焦触发器。
    - 出现位置：`src/views/Main.jsx ScopeDD`
    - 修复建议：Escape 关闭 + 回焦。
    - ✅ 已修复复验（C26）。
11. **[异常态 5.4] F-10 解绑撤销丢范围**：撤销不恢复此前邮箱范围 filter。
    - 出现位置：`src/store.js delAccount`
    - 修复建议：备份 prevFilter 并在撤销恢复。
    - ✅ 已修复复验（C25，单脚本 5s 撤销窗内完成 del→undo→读）：filter 由 a2 删除回 all、撤销恢复 a2。
12. **[组件 3.4] F-11 装饰固定 hex 未文档化**：舞台/边框/游戏语义色看似 token 漂移。
    - 出现位置：`src/theme.css` + `DESIGN.md`
    - 修复建议：sanctioned 白名单文档化（不改视觉）。
    - ✅ 已文档化（DESIGN.md §9）；其上文字经 C13 全视图×三主题对比度复扫 fails=[]。
13. **[组件 3.4] F-12 天气横向滚动条默认灰**：.wx-days 在 320px 下为浏览器默认灰条带箭头，脱离主题视觉语言。
    - 出现位置：`src/theme.css .wx-days`
    - 修复建议：主题化细滚动条（webkit + Firefox）。
    - ✅ 已修复复验（C27）：320-weather 复拍为绿色 5px 细条。

## 修复优先级建议

- 必须修复（Blocker + 影响主流程的 Major）：8 项 —— **本轮已全部完成**（F-02/01/03/04/05/06/07/13）。
- 建议修复（其余 Minor 中影响一致性/可达者）：4 项 —— **本轮已全部完成**（F-08/09/10/12）。
- 可延后：1 项文档化（F-11）—— **本轮已文档化闭环**。

## 复验证据索引

- verification.json C22（深链白名单）/ C23（草稿闭环+固定 draft-bar+headless CDP 真实输入 fixture）/ C24（抄送+签名去重）/ C25（99+/定时器/rawTo/撤销范围，单脚本）/ C26（标签/aria/Escape）/ C27（320×568 九屏+滚动条+固定位对比度）。
- 320×568 九屏截图：`spark-output/check/shots/320-{main,contacts,chat,compose,chatinfo,weather,settings,contact,chat-draft}.png`，目视无溢出/裁切；天气日卡为有意横向滚动。
- 预览重拍：preview/chat.png（含固定草稿横幅 fixture）、chat-night.png、compose.png。
- 局限：toast 撤销窗 5s，跨 MCP 调用间隙会过期 → 撤销类断言均在单 async 脚本内完成；headless fixture 经真实写信→返回输入流创建（非 localStorage 直改）。