// 邮信官网中英双语：根据浏览器语言自动展示，可手动切换并记忆选择。
// 词典内嵌以避免 file:// 预览时 fetch 受限；无外部依赖。
(function () {
  const DICT = {
    zh: {
      'page.title': '邮信 MailMessage · 邮件即消息',
      'page.desc': '邮信 MailMessage：把 QQ、163、Gmail、Outlook 收进同一个像微信一样的收件箱。数据只留在你的电脑上，AI 帮你读信写信。',

      'nav.features': '功能',
      'nav.download': '下载',
      'nav.install': '安装指南',
      'brand.html': '邮信<small>MailMessage</small>',
      'nav.cta': '下载桌面版',
      'hero.cta': '下载桌面版',
      'hero.cta_win': '下载 Windows 版',
      'hero.cta_mac': '下载 macOS 版',

      'hero.badge.html': 'v0.2.0 · <b>四端安装包已就绪</b>（桌面 + 移动）',
      'hero.h1.html': '邮信 <span class="en">MailMessage</span>',
      'hero.slogan.html': '邮件，就该像微信一样简单。<br />把 QQ、163、Gmail、Outlook 收进同一个会话式收件箱，数据只留在你自己的设备上。',
      'hero.cta_guide': '查看安装指南',
      'hero.note': 'Windows 10 / 11（x64）· macOS 12+ 通用 · 免费下载使用',

      'feat.title': '为什么是邮信',
      'feat.sub': '不做云端聚合，不碰你的隐私，只把邮箱变得顺手。',
      'feat.1.t': '微信式会话收件箱',
      'feat.1.d': '邮件按会话聚拢、未读角标、滑动处理，像聊天一样回邮件，告别传统三栏邮箱。',
      'feat.2.t': '多邮箱聚合',
      'feat.2.d': 'QQ、163、Gmail、Outlook 一个客户端全搞定，顶部一点即可切换账号。',
      'feat.3.t': 'AI 速览与写信助手',
      'feat.3.d': '内置 Agnes / DeepSeek 双模型预设（默认关闭、密钥自持）：长邮件一键总结，帮你起草、润色、精简回复。',
      'feat.4.t': '数据留本机',
      'feat.4.d': '没有云端聚合服务，邮件与 AI 密钥只存在你自己的设备上，网断了照样收发本地邮件。',
      'feat.5.t': '发现页',
      'feat.5.d': '精选游戏、小工具与优惠好价，逛完即走，是邮箱也是轻量生活入口。',
      'feat.6.t': '跨端进行中',
      'feat.6.d': 'Windows 已上架；Android 与 iOS 正在路上，官网将提供侧载安装包与完整图文教程。',

      'dl.title': '下载',
      'dl.sub': '目前为首个公开版本 v0.2.0，全部免费。',
      'dl.win_meta.html': 'Windows 10 / 11 x64 · 约 124 MB<br />v0.2.0 · 已发布',
      'dl.mac_meta.html': 'Apple Silicon / Intel 通用<br />v0.2.0 · dmg 安装',
      'dl.and_meta.html': 'Android 8.0+ · 约 3.6 MB<br />v0.2.0 · 已签名安装包（侧载）',
      'dl.ios_meta.html': 'v0.2.0 · ipa 已就绪<br />未签名 · 需侧载工具安装',
      'dl.ios_guide': '查看侧载教程',
      'dl.now': '立即下载',
      'dl.warn.html': 'Windows / macOS 安装包暂未做代码签名：Windows 首次运行可能弹出 SmartScreen 拦截（点「更多信息」→「仍要运行」即可），macOS 首次打开需在 Finder 右键选「打开」（详见<a href="./install.html">安装指南</a>）；Android 侧载安装需在系统弹窗中允许「未知来源」。所有安装包均来自官方 GitHub Release，可对照 sha256 校验。',

      'ins.title': '装不上？看这里',
      'ins.sub': '从下载安装到绑定第一个邮箱，手把手教你。',
      'ins.open': '打开安装与使用指南 →',

      'foot.version': '当前版本 v0.2.0',
      'foot.copy': '© 2026 邮信 MailMessage',
    },

    en: {
      'page.title': 'MailMessage · Email, messaged.',
      'page.desc': 'MailMessage unifies QQ, 163, Gmail and Outlook into one chat-style inbox. Your data never leaves your computer; AI helps you read and write.',

      'nav.features': 'Features',
      'nav.download': 'Download',
      'nav.install': 'Install Guide',
      'brand.html': 'MailMessage',
      'nav.cta': 'Download',
      'hero.cta': 'Download Desktop',
      'hero.cta_win': 'Download for Windows',
      'hero.cta_mac': 'Download for macOS',

      'hero.badge.html': 'v0.2.0 · <b>Ready for all four platforms</b> (desktop + mobile)',
      'hero.h1.html': '<span class="en">MailMessage</span>',
      'hero.slogan.html': 'Email should be as simple as messaging.<br />QQ, 163, Gmail and Outlook in one chat-style inbox — and your data never leaves your own devices.',
      'hero.cta_guide': 'View install guide',
      'hero.note': 'Windows 10 / 11 (x64) · macOS 12+ universal · Free to download',

      'feat.title': 'Why MailMessage',
      'feat.sub': 'No cloud aggregation, no privacy trade-offs — just a smoother inbox.',
      'feat.1.t': 'Chat-style inbox',
      'feat.1.d': 'Threaded conversations, unread badges and swipe actions — reply like chatting, and say goodbye to the classic three-pane mailbox.',
      'feat.2.t': 'Unified multi-account inbox',
      'feat.2.d': 'QQ, 163, Gmail and Outlook in one client; switch accounts with one tap up top.',
      'feat.3.t': 'AI digest & writing assistant',
      'feat.3.d': 'Built-in Agnes / DeepSeek presets (off by default, your own keys): one-tap summaries for long emails, plus drafting, polishing and shortening replies.',
      'feat.4.t': 'Your data stays local',
      'feat.4.d': 'No cloud aggregation — mail and AI keys live only on your device, and it keeps working even offline.',
      'feat.5.t': 'Discover',
      'feat.5.d': 'Hand-picked games, mini tools and deals — a light lifestyle feed built right into your email.',
      'feat.6.t': 'Cross-platform, coming soon',
      'feat.6.d': 'Windows is out; Android and iOS are on the way, with sideload packages and full guides here.',

      'dl.title': 'Download',
      'dl.sub': 'First public release v0.2.0 — everything free.',
      'dl.win_meta.html': 'Windows 10 / 11 x64 · ~124 MB<br />v0.2.0 · Released',
      'dl.mac_meta.html': 'Apple Silicon / Intel universal<br />v0.2.0 · dmg',
      'dl.and_meta.html': 'Android 8.0+ · ~3.6 MB<br />v0.2.0 · signed installer (sideload)',
      'dl.ios_meta.html': 'v0.2.0 · ipa ready<br />Unsigned — sideload required',
      'dl.ios_guide': 'Sideload guide',
      'dl.now': 'Download now',
      'dl.warn.html': 'The Windows / macOS installers are not code-signed yet: Windows may show a SmartScreen prompt ("More info" → "Run anyway"), macOS requires a right-click “Open” in Finder (see the <a href="./install.html">install guide</a>), and Android sideloading needs “unknown sources” allowed. All packages come from the official GitHub Release; verify against the listed sha256.',

      'ins.title': 'Trouble installing? Start here',
      'ins.sub': 'From download to your first connected account — step by step.',
      'ins.open': 'Open the install guide →',

      'foot.version': 'v0.2.0',
      'foot.copy': '© 2026 MailMessage',
    },
  }

  // ---------- 安装指南页 ----------
  const INSTALL_DICT = {
    zh: {
      'ins.page.title': '安装与使用指南 · 邮信 MailMessage',
      'ins.block.title': '安装与使用指南',
      'ins.block.ver': '当前版本 v0.2.0 · Windows / macOS / Android / iOS',
      'ins.toc.win': 'Windows',
      'ins.toc.mac': 'macOS',
      'ins.toc.and': 'Android',
      'ins.toc.ios': 'iOS',
      'ins.toc.faq': '常见问题',

      'ins.win.h3': 'Windows 10 / 11（x64）',
      'ins.win.s1.t': '下载安装包',
      'ins.win.s1.b.html': '在本指南顶部或<a href="./">官网首页</a>点「下载 Windows 版」，进入 GitHub Release 页面后下载 <code>MailMessage-0.2.0-setup.exe</code>（约 124 MB）。也可以直接使用固定链接：<code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-setup.exe</code>。',
      'ins.win.s2.t': '运行安装器（处理 SmartScreen）',
      'ins.win.s2.b.html': '双击安装包。如果 Windows 弹出蓝色提示「Windows 已保护你的电脑」，这是未签名安装包的正常现象：点击「<strong>更多信息</strong>」→「<strong>仍要运行</strong>」即可继续。安装包来自官方 GitHub Release，可对照 Release 页面提供的 sha256 校验值确认完整性。',
      'ins.win.s3.t': '完成安装',
      'ins.win.s3.b.html': '安装向导保持默认设置点「下一步」即可，完成后会自动打开邮信，开始菜单也会生成快捷方式。卸载可在系统「设置 → 应用」中操作。',
      'ins.win.s4.t': '绑定你的第一个邮箱',
      'ins.win.s4.b.html': '首次打开是空邮箱，按引导绑定即可：<br />· <strong>QQ / 163 邮箱</strong>：需在邮箱网页版「设置 → 账号」开启 POP3/SMTP 服务并获取<strong>授权码</strong>，用授权码代替密码登录；<br />· <strong>Gmail</strong>：需先在 Google 账号开启两步验证，再生成「应用专用密码」；<br />· <strong>Outlook / Hotmail</strong>：直接用账号密码登录。',
      'ins.win.s5.t': '（可选）开启 AI 助手',
      'ins.win.s5.b.html': '进入「我 → 设置 → AI」，模型选择 <strong>Agnes 3.0 Flash</strong> 或 <strong>DeepSeek</strong>，填入对应平台申请的 API Key（Agnes：<code>platform.agnes-ai.com</code>；DeepSeek：<code>platform.deepseek.com</code>，均注册即用）。密钥只保存在本机，且只有你主动点击 AI 按钮时才会发送内容。不填也不影响任何邮件功能。',
      'ins.win.s6.t': '以后如何升级',
      'ins.win.s6.b.html': '客户端每 24 小时自动检查一次新版本，发现后弹窗提示「立即更新 / 稍后提醒 / 跳过此版本」；也可在「我 → 关于邮信 → 检查更新」手动检查。点击「立即更新」会自动下载安装包并覆盖安装。',

      'ins.mac.h3': 'macOS 12+（Apple Silicon / Intel 通用）',
      'ins.mac.s1.t': '下载 dmg',
      'ins.mac.s1.b.html': '在<a href="./">官网首页</a>或 GitHub Release 页下载 <code>MailMessage-0.2.0-mac-universal.dmg</code>。通用包同时支持 Apple 芯片（M 系列）与 Intel 芯片，无需区分机型。',
      'ins.mac.s2.t': '安装到「应用程序」',
      'ins.mac.s2.b.html': '双击 dmg 挂载磁盘映像，把 <strong>邮信 MailMessage</strong> 图标拖入「应用程序」（Applications）文件夹即可完成安装；可以推出 dmg 后删除它。',
      'ins.mac.s3.t': '首次打开被拦截怎么办（重要）',
      'ins.mac.s3.b.html': '由于当前暂无 Apple 开发者账号，安装包<strong>未签名、未公证</strong>，macOS Gatekeeper 会提示「无法验证开发者」甚至「已损坏，应移到废纸篓」。处理方法任选其一：<br />· <strong>右键打开</strong>：在 Finder 的「应用程序」里<strong>右键点按 App</strong> → 选「打开」→ 弹窗中再点「打开」，本次放行后以后正常双击即可；<br />· <strong>终端放行</strong>：打开「终端」执行 <code>sudo xattr -rd com.apple.quarantine /Applications/MailMessage.app</code>，输入开机密码后启动 App。',
      'ins.mac.s4.t': '绑定邮箱与升级',
      'ins.mac.s4.b.html': '使用方式与 Windows 版一致：空邮箱引导绑定 QQ / 163 / Gmail / Outlook，「我 → 设置 → AI」可启用 Agnes / DeepSeek 助手；客户端每 24 小时自动检查更新，也可在设置页手动检查。',

      'ins.and.h3': 'Android',
      'ins.and.s1.t': '下载 APK 安装包',
      'ins.and.s1.b.html': '在<a href="./">官网首页</a>点「下载 Android 版」，或从 GitHub Release 下载 <code>MailMessage-0.2.0-android.apk</code>（约 3.6 MB，Android 8.0+）。也可直接访问固定链接：<code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-android.apk</code>。',
      'ins.and.s2.t': '允许「未知来源」并安装',
      'ins.and.s2.b.html': '点开下载好的 APK，系统会询问是否允许该浏览器 / 文件管理器安装应用，按提示开启后继续（不同品牌的入口略有差异，一般就在弹窗内）。安装包已用项目自签证书签名，可对照 Release 页面提供的 sha256 校验。',
      'ins.and.s3.t': '打开使用',
      'ins.and.s3.b.html': '首次打开可先用内置演示数据体验会话式收件箱；在「我 → 设置」绑定你的邮箱即可真实收发，全部数据只留在这台手机上。后续版本会继续以 APK 形式在本页更新。',
      'ins.ios.h3': 'iOS',
      'ins.ios.b.html': 'iPhone / iPad 采用同一个安装包（ipa）。当前包体为<b>未签名</b>状态：不进 App Store，需用侧载工具以你的 Apple ID 自签安装。以下为最省事的路径（AltStore 同理）。',
      'ins.ios.s1.t': '下载 ipa 安装包',
      'ins.ios.s1.b.html': '安装包为<b>未签名 ipa</b>（iPhone / iPad 通用，约 0.8 MB）。推荐直接用固定链接下载：<code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-ios-unsigned.ipa</code>；也可以在 <a href="https://github.com/sylvanxiao2/MailMessages/actions/workflows/build-ios.yml">Actions · build-ios</a> 最新一次成功运行的 Artifacts 里取 <code>ios-ipa-unsigned</code>（保留 90 天）。',
      'ins.ios.s2.t': '用 Sideloadly 安装',
      'ins.ios.s2.b.html': '电脑安装 <a href="https://sideloadly.io" target="_blank" rel="noopener">Sideloadly</a>（支持 Windows / macOS），iPhone 用数据线连接并在弹窗里点「信任」。打开 Sideloadly 把 ipa 拖进去，输入你的 Apple ID（仅用于自签名），点 <b>Start</b> 等待完成。',
      'ins.ios.s3.t': '信任开发者证书',
      'ins.ios.s3.b.html': '首次打开前先信任证书：设置 → 通用 → VPN与设备管理 → 选中你的 Apple ID 证书 → 点「信任」。之后即可正常打开邮信。',
      'ins.ios.s4.t': '关于 7 天签名',
      'ins.ios.s4.b.html': '免费 Apple ID 自签有效期 <b>7 天</b>：到期后重新用 Sideloadly 安装一遍即可，应用内数据不受影响。若日后注册苹果开发者账号（$99/年），可自行签名一年，我们也会改用 TestFlight 分发正式包。',

      'ins.faq.h3': '常见问题',
      'ins.faq.1.q': '安装包会被杀毒软件 / SmartScreen 报毒吗？',
      'ins.faq.1.a': '安装包为 NSIS 打包、当前未购买代码签名证书，Windows SmartScreen 与部分杀软可能拦截或误报。安装包仅从官方 GitHub Release 分发，可用 sha256 校验完整性。团队后续会补充正式签名以消除提示。',
      'ins.faq.2.q': '我的邮件和数据存在哪里？会上传吗？',
      'ins.faq.2.a': '邮信坚持「数据留本机」：没有云端聚合服务，邮件、通讯录与 AI 密钥都只存在你自己的电脑上。唯一的外发场景是你主动点击 AI 按钮把正文发给所选模型处理。',
      'ins.faq.3.q': 'AI 助手要收费吗？',
      'ins.faq.3.a': '软件本身免费（含广告位）。AI 功能由你自选模型并自持密钥：Agnes 目前注册后 API 全免费；DeepSeek 按平台规则计费。不填密钥也能完整使用邮件功能。',
      'ins.faq.4.q': '有 Mac 版吗？',
      'ins.faq.4.a.html': '有，已随 v0.2.0 提供 Apple Silicon / Intel 通用 dmg（见上方 macOS 章节）。由于暂无 Apple 开发者账号，安装包未签名未公证，首次打开需按指南放行 Gatekeeper；待后续购得证书后会补签名与公证。',
      'ins.faq.5.q': '更新失败 / 装不上旧版本怎么办？',
      'ins.faq.5.a.html': '直接到<a href="https://github.com/sylvanxiao2/MailMessages/releases/latest" target="_blank" rel="noopener">最新版本页</a>重新下载安装包，双击覆盖安装即可，原有邮件数据不受影响。',
    },

    en: {
      'ins.page.title': 'Install & Usage Guide · MailMessage',
      'ins.block.title': 'Install & Usage Guide',
      'ins.block.ver': 'Current version v0.2.0 · Windows / macOS / Android / iOS',
      'ins.toc.win': 'Windows',
      'ins.toc.mac': 'macOS',
      'ins.toc.and': 'Android',
      'ins.toc.ios': 'iOS',
      'ins.toc.faq': 'FAQ',

      'ins.win.h3': 'Windows 10 / 11 (x64)',
      'ins.win.s1.t': 'Download the installer',
      'ins.win.s1.b.html': 'Click "Download Windows" at the top of this guide or on the <a href="./">official site</a>, then on the GitHub Releases page download <code>MailMessage-0.2.0-setup.exe</code> (~124 MB). You can also use the direct link: <code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-setup.exe</code>.',
      'ins.win.s2.t': 'Run the installer (handling SmartScreen)',
      'ins.win.s2.b.html': 'Double-click the installer. If Windows shows the blue "Windows protected your PC" prompt, that\'s normal for an unsigned package: click "<strong>More info</strong>" → "<strong>Run anyway</strong>" to continue. The installer comes from the official GitHub Release; verify integrity against the sha256 shown there.',
      'ins.win.s3.t': 'Finish setup',
      'ins.win.s3.b.html': 'Keep the defaults and click "Next" through the wizard. MailMessage launches when done and adds a Start-menu shortcut. Uninstall anytime via Windows Settings → Apps.',
      'ins.win.s4.t': 'Connect your first account',
      'ins.win.s4.b.html': 'The app opens with an empty mailbox — just follow the prompts:<br />· <strong>QQ / 163</strong>: enable POP3/SMTP in the webmail settings (Settings → Account) and use the generated <strong>authorization code</strong> instead of your password;<br />· <strong>Gmail</strong>: turn on 2-Step Verification, then create an "App password";<br />· <strong>Outlook / Hotmail</strong>: sign in with your regular password.',
      'ins.win.s5.t': '(Optional) Enable the AI assistant',
      'ins.win.s5.b.html': 'Go to "Me → Settings → AI", pick <strong>Agnes 3.0 Flash</strong> or <strong>DeepSeek</strong>, and paste an API key from the provider (Agnes: <code>platform.agnes-ai.com</code>; DeepSeek: <code>platform.deepseek.com</code> — both free to register). Keys stay on this machine and are only sent when you actively click an AI button. Leaving them blank changes nothing.',
      'ins.win.s6.t': 'Keeping up to date',
      'ins.win.s6.b.html': 'The client checks for new releases every 24 hours and offers "Update now / Remind me later / Skip this version"; you can also check manually under "Me → About → Check for updates". "Update now" downloads and installs over the current copy automatically.',

      'ins.mac.h3': 'macOS 12+ (Apple Silicon / Intel universal)',
      'ins.mac.s1.t': 'Download the dmg',
      'ins.mac.s1.b.html': 'Get <code>MailMessage-0.2.0-mac-universal.dmg</code> from the <a href="./">official site</a> or the GitHub Releases page. The universal build runs on both Apple silicon (M-series) and Intel — no need to pick a variant.',
      'ins.mac.s2.t': 'Install into Applications',
      'ins.mac.s2.b.html': 'Open the dmg, drag the <strong>MailMessage</strong> icon into the Applications folder, and you\'re done. You can eject and delete the dmg afterwards.',
      'ins.mac.s3.t': 'If macOS blocks the first launch (important)',
      'ins.mac.s3.b.html': 'Without an Apple Developer account yet, the package is <strong>unsigned and not notarized</strong>, so Gatekeeper may say it "cannot be verified" or is "damaged". Either of these fixes works:<br />· <strong>Right-click open</strong>: in Finder → Applications, <strong>right-click the app</strong> → "Open" → confirm "Open" in the dialog; after that it opens normally;<br />· <strong>Terminal</strong>: run <code>sudo xattr -rd com.apple.quarantine /Applications/MailMessage.app</code>, enter your login password, then launch the app.',
      'ins.mac.s4.t': 'Accounts & updates',
      'ins.mac.s4.b.html': 'Same experience as Windows: guided setup connects QQ / 163 / Gmail / Outlook, and "Me → Settings → AI" enables the Agnes / DeepSeek assistants. Updates are checked every 24 hours and can also be triggered from Settings.',

      'ins.and.h3': 'Android',
      'ins.and.s1.t': 'Download the APK',
      'ins.and.s1.b.html': 'Tap "Download Android" on the <a href="./">official site</a>, or grab <code>MailMessage-0.2.0-android.apk</code> (~3.6 MB, Android 8.0+) from the GitHub Release. Direct link: <code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-android.apk</code>.',
      'ins.and.s2.t': 'Allow "unknown sources" and install',
      'ins.and.s2.b.html': 'Open the downloaded APK; the system asks whether to allow that browser / file manager to install apps — follow the prompt (the exact path varies by brand, usually right in the dialog). The package is signed with our own certificate; verify against the sha256 on the Release page.',
      'ins.and.s3.t': 'Launch and use',
      'ins.and.s3.b.html': 'First launch offers built-in demo data so you can try the chat-style inbox; bind your mailbox under Me → Settings to start real sync — everything stays on this phone. Future releases keep shipping as APKs on this page.',
      'ins.ios.h3': 'iOS',
      'ins.ios.b.html': 'iPhone and iPad share a single package (ipa). The current build is <b>unsigned</b>: it does not go on the App Store; you install it with a sideload tool that re-signs it using your Apple ID. The easiest route is below (AltStore works the same way).',
      'ins.ios.s1.t': 'Download the ipa',
      'ins.ios.s1.b.html': 'The package is an <b>unsigned ipa</b> (universal for iPhone / iPad, ~0.8 MB). The easiest way is the fixed link: <code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.2.0-ios-unsigned.ipa</code>. Alternatively, grab <code>ios-ipa-unsigned</code> from the Artifacts of the latest successful run on <a href="https://github.com/sylvanxiao2/MailMessages/actions/workflows/build-ios.yml">Actions · build-ios</a> (kept 90 days).',
      'ins.ios.s2.t': 'Install with Sideloadly',
      'ins.ios.s2.b.html': 'Install <a href="https://sideloadly.io" target="_blank" rel="noopener">Sideloadly</a> (Windows / macOS) on your computer, connect the iPhone over USB and tap Trust. Drag the ipa into Sideloadly, enter your Apple ID (used only for self-signing), then click <b>Start</b>.',
      'ins.ios.s3.t': 'Trust the developer certificate',
      'ins.ios.s3.b.html': 'Before the first launch: Settings → General → VPN & Device Management → pick your Apple ID certificate → tap Trust. Then open MailMessage normally.',
      'ins.ios.s4.t': 'About the 7-day signature',
      'ins.ios.s4.b.html': 'A free Apple ID signature lasts <b>7 days</b>: after expiry just reinstall with Sideloadly — your in-app data survives. With an Apple Developer account ($99/year) you can sign for a year; we will move to TestFlight for official builds once one is in place.',

      'ins.faq.h3': 'FAQ',
      'ins.faq.1.q': 'Will antivirus software flag the installer?',
      'ins.faq.1.a': 'The installer uses NSIS and has no code-signing certificate yet, so SmartScreen and some AV tools may warn about it. It is distributed only through the official GitHub Release and can be verified by sha256. A proper signature is planned to remove these prompts.',
      'ins.faq.2.q': 'Where is my mail and data stored? Is anything uploaded?',
      'ins.faq.2.a': 'MailMessage keeps everything on your device: there is no cloud aggregation service, and mail, contacts and AI keys never leave your computer. The only outbound request happens when you actively click an AI button to send the message text to your chosen model.',
      'ins.faq.3.q': 'Is the AI assistant paid?',
      'ins.faq.3.a': 'The app itself is free (ad-supported). AI is opt-in with your own keys: Agnes is currently free after registration; DeepSeek bills per its platform rules. Skipping the keys still gives you the full email experience.',
      'ins.faq.4.q': 'Is there a Mac version?',
      'ins.faq.4.a.html': 'Yes — v0.2.0 ships a universal dmg for Apple Silicon and Intel (see the macOS section above). Without an Apple Developer account yet, it is unsigned and unnotarized, so the first launch needs the Gatekeeper steps in this guide; signing and notarization will be added once a certificate is in place.',
      'ins.faq.5.q': 'What if an update fails or an old version won\'t install?',
      'ins.faq.5.a.html': 'Just grab the latest installer from the <a href="https://github.com/sylvanxiao2/MailMessages/releases/latest" target="_blank" rel="noopener">latest release page</a> and run it over the old copy — your existing mail data is unaffected.',
    },
  }
  for (const lang of Object.keys(INSTALL_DICT)) {
    Object.assign(DICT[lang], INSTALL_DICT[lang])
  }

  const LEGAL_DICT = {
    zh: {
      'foot.privacy': '隐私政策',
      'foot.terms': '用户协议',

      'page.privacy.title': '隐私政策 · 邮信 MailMessage',
      'page.privacy.desc': '邮信 MailMessage 隐私政策：数据只留在你的设备上，不设云端聚合服务；说明我们存储什么、不收集什么、以及你可以行使的权利。',
      'page.privacy.h2': '隐私政策',
      'legal.updated': '最后更新：2026 年 12 月 11 日',
      'priv.body.html': `
<h2>一、我们的立场</h2>
<p>邮信 MailMessage（运营主体：小辉哥投资（文昌）集团有限公司，「我们」）把「数据留本机」作为产品底线：<b>不设云端聚合服务、没有账号体系、没有任何服务器存储你的邮件</b>。本政策说明产品如何处理信息，以及你可以行使的权利。</p>

<h2>二、存在哪里</h2>
<p>以下数据只保存在你自己的设备上，删除应用即彻底消失：</p>
<ul>
<li><b>邮箱凭据</b>（授权码 / OAuth 令牌）：PC 端存放在系统用户数据目录（Windows 为 %APPDATA%\\MailMessage）；Android 端存放在应用私有目录。</li>
<li><b>邮件缓存与通讯录</b>：同步后在上述目录内做本地缓存。</li>
<li><b>AI 模型密钥</b>：仅在你主动填写后保存，可随时清除。</li>
<li><b>应用设置</b>与（演示模式下的）演示数据。</li>
</ul>

<h2>三、不收集什么</h2>
<ul>
<li>不上传邮件正文、附件或通讯录；</li>
<li>不建账号、不设数据库、不做行为画像；</li>
<li>不接入行为定向广告；</li>
<li>除你主动点击 AI 功能外，没有任何内容离开设备。</li>
</ul>

<h2>四、会发生的网络请求</h2>
<ol>
<li><b>邮件收发</b>：由你自己的邮箱服务商（QQ、163、Gmail、Outlook 等）完成，我们仅按你的操作连接其服务器；</li>
<li><b>AI 功能</b>：填入密钥并开启后，所选邮件文本发送到对应模型服务商（Agnes / DeepSeek 等），默认关闭；</li>
<li><b>版本检查</b>：客户端定期请求一份公开的版本清单文件（托管于 GitHub Releases），<b>不含任何用户标识与邮件数据</b>；</li>
<li><b>「连接电脑」</b>：手机与电脑处于同一局域网时，手机通过 HTTP 直接访问电脑上运行的邮信服务。<b>该链路为明文传输</b>，邮件正文与附件在局域网内可见，请仅在可信网络下使用；服务默认只监听本机，需你在电脑端显式开启「允许手机连接」。</li>
<li><b>发现页三方内容</b>：如启用第三方来源，其内容加载自对应服务，可能按对方自身政策处理设备信息；启用前可在「设置 → 三方接入」查看来源。</li>
</ol>

<h2>五、广告与赞助</h2>
<p>当前版本不含第三方广告 SDK；发现页广告位仅展示上下文/展示类内容（包括来自你邮箱的赞助商邮件），不根据你的行为定向投放。</p>

<h2>六、儿童与敏感信息</h2>
<p>本软件面向 14 岁及以上用户；邮件内容属于他人信息，请确保你有合法来源与使用权。</p>

<h2>七、你的权利与数据删除</h2>
<p>由于我们不持有你的数据，你无需向我们申请导出：卸载应用（或清除应用数据）即删除全部本地信息；PC 端可手动删除 %APPDATA%\\MailMessage 目录。我们的运营主体位于中国并将遵循 PIPL 相关要求；对境外用户，因我方不持有个人数据，GDPR 项下的访问/导出请求无对应数据可提供。</p>

<h2>八、政策更新</h2>
<p>本政策的更新以官网发布为准；重大变更将在应用内提示。</p>

<h2>九、联系我们</h2>
<p>通过 GitHub 仓库 <a href="https://github.com/sylvanxiao2/MailMessages" target="_blank" rel="noopener">sylvanxiao2/MailMessages</a> 提交 Issue，或通过<a href="./">官网</a>获取帮助。</p>
`,

      'page.terms.title': '用户协议 · 邮信 MailMessage',
      'page.terms.desc': '邮信 MailMessage 用户协议：服务内容、你的义务、开源许可、免责声明与适用法律。',
      'page.terms.h2': '用户协议',
      'terms.body.html': `
<h2>一、协议范围</h2>
<p>本用户协议（「本协议」）是你与小辉哥投资（文昌）集团有限公司（「我们」）就下载、安装和使用邮信 MailMessage（含 Windows / macOS / Android 客户端，「本软件」）所订立的协议。继续使用即表示你已阅读并同意本协议。</p>

<h2>二、服务内容</h2>
<ul>
<li>本软件是本地优先的邮件客户端：聚合你自己的邮箱、会话式阅读与写信、可选的 AI 辅助，以及「连接电脑」等能力。</li>
<li>本软件免费使用，可包含展示类广告与赞助入口；部分能力未来可能以订阅或内购提供，届时代价与范围会明确标示。</li>
</ul>

<h2>三、你的义务</h2>
<ul>
<li>不得利用本软件从事违反适用法律的行为（发送垃圾邮件、钓鱼、传播恶意内容等）；</li>
<li>使用你的邮箱账号须遵守对应服务商的条款，且你对邮件内容拥有合法来源与处置权；</li>
<li>不得对本软件进行逆向、去除开源许可标识或冒用品牌分发（个人修改以不违反所用开源许可证为限）。</li>
</ul>

<h2>四、开源与知识产权</h2>
<p>本软件基于开源组件构建（Electron、React、Ant Design Mobile、Vite、imapflow、nodemailer、Capacitor 等），各组件版权归其作者并按各自许可证授权，清单见应用内「关于 → 开源许可」。本软件的名称、图标与界面设计权利归我们所有。</p>

<h2>五、免责声明</h2>
<ul>
<li>本软件按「现状」提供，我们不对适销性或特定用途适用性作默示保证；</li>
<li>邮件同步依赖你的邮箱服务商，我们不对第三方服务的可用性、安全性或合规性负责；</li>
<li>「连接电脑」链路为局域网明文传输，启用前请自行评估风险（详见隐私政策第四节）。</li>
</ul>

<h2>六、责任限制</h2>
<p>在法律允许的范围内，我们对因使用或无法使用本软件而产生的间接、衍生或利润损失不承担责任；累计赔偿责任不超过你已为使用本软件实际支付的费用（当前免费，则责任限于零元）。</p>

<h2>七、协议变更</h2>
<p>我们可能不时更新本协议；重大变更将在官网或应用内明示，变更后继续使用视为接受。</p>

<h2>八、适用法律与联系</h2>
<p>本协议适用中华人民共和国法律。联系与反馈渠道：GitHub 仓库 <a href="https://github.com/sylvanxiao2/MailMessages" target="_blank" rel="noopener">sylvanxiao2/MailMessages</a>。</p>
`,
    },

    en: {
      'foot.privacy': 'Privacy Policy',
      'foot.terms': 'Terms of Service',

      'page.privacy.title': 'Privacy Policy · MailMessage',
      'page.privacy.desc': 'MailMessage keeps your data on your device only — no cloud aggregation. This policy explains what is stored, what is never collected, and your rights.',
      'page.privacy.h2': 'Privacy Policy',
      'legal.updated': 'Last updated: December 11, 2026',
      'priv.body.html': `
<h2>1. Our stance</h2>
<p>MailMessage (operated by Xiaohui Ge Investment (Wenchang) Group Co., Ltd., "we") treats "data stays on your device" as a hard line: <b>no cloud aggregation service, no account system, no server storing your mail.</b></p>

<h2>2. What is stored, and where</h2>
<ul>
<li><b>Mailbox credentials</b> (app passwords / OAuth tokens): in the per-user app data folder (Windows: %APPDATA%\\MailMessage; Android: the app-private directory).</li>
<li><b>Mail cache and contacts</b>: local caches in the same folder.</li>
<li><b>AI model keys</b>: saved only after you enter them; removable at any time.</li>
<li><b>App settings</b> and demo data in demo mode.</li>
</ul>

<h2>3. What we never collect</h2>
<ul>
<li>No mail bodies, attachments or contacts are uploaded;</li>
<li>No accounts, no databases, no behavioral profiling;</li>
<li>No behavior-targeted advertising;</li>
<li>Nothing leaves the device except when you explicitly click an AI action.</li>
</ul>

<h2>4. Network requests that can occur</h2>
<ol>
<li><b>Sending/receiving mail</b>: performed with your own providers (QQ, 163, Gmail, Outlook, etc.) on your instruction;</li>
<li><b>AI features</b>: once enabled with your own keys, the selected text is sent to the chosen provider (Agnes / DeepSeek, etc.). Off by default;</li>
<li><b>Update checks</b>: the client periodically fetches a public version manifest hosted on GitHub Releases — it contains <b>no user identifiers or mail data</b>;</li>
<li><b>"Connect to PC"</b>: on the same LAN, your phone talks to the MailMessage service running on your computer over HTTP. <b>This link is unencrypted</b>: message bodies and attachments are visible within the LAN. Use trusted networks only. The service listens on localhost by default; you must explicitly enable "Allow mobile connection" on the PC;</li>
<li><b>Discover page sources</b>: if third-party sources are enabled, their content loads from those services and may be handled under their own policies. Check Settings → Integrations before enabling.</li>
</ol>

<h2>5. Ads and sponsorship</h2>
<p>The current release ships no third-party ad SDK. Ad slots show contextual/display content only (including sponsor mails already in your mailbox), never behavior-targeted.</p>

<h2>6. Children and sensitive information</h2>
<p>Intended for users aged 14+. Mail content belongs to others — ensure you have a lawful source and the right to use it.</p>

<h2>7. Your rights and deletion</h2>
<p>Because we hold none of your data, there is nothing to export from us: uninstalling (or clearing app data) deletes everything locally; on Windows you can also delete the %APPDATA%\\MailMessage folder. Our operating entity is based in China and follows PIPL requirements; for users outside China, GDPR access/export requests have no corresponding data on our side.</p>

<h2>8. Changes</h2>
<p>Updates are published on this site; material changes will be announced in-app.</p>

<h2>9. Contact</h2>
<p>Open an issue at <a href="https://github.com/sylvanxiao2/MailMessages" target="_blank" rel="noopener">sylvanxiao2/MailMessages</a>, or reach us via the <a href="./">official site</a>.</p>
`,

      'page.terms.title': 'Terms of Service · MailMessage',
      'page.terms.desc': 'MailMessage Terms of Service: what the software does, your obligations, open-source licenses, disclaimers and governing law.',
      'page.terms.h2': 'Terms of Service',
      'terms.body.html': `
<h2>1. Scope</h2>
<p>These Terms of Service ("Terms") form an agreement between you and Xiaohui Ge Investment (Wenchang) Group Co., Ltd. ("we") for downloading, installing and using MailMessage (the "Software"), covering the Windows / macOS / Android clients. By continuing to use it you acknowledge and accept these Terms.</p>

<h2>2. The service</h2>
<ul>
<li>MailMessage is a local-first email client: aggregating your own mailboxes, chat-style reading and composing, optional AI assistance, and features such as "Connect to PC".</li>
<li>It is free to use and may contain display ads and sponsorship entries. Some capabilities may later be offered via subscription or in-app purchase, with pricing and scope clearly indicated.</li>
</ul>

<h2>3. Your obligations</h2>
<ul>
<li>Do not use the Software for unlawful purposes (spam, phishing, malware distribution, etc.);</li>
<li>Your use of each mailbox account must comply with that provider's terms, and you must have a lawful source of and right to use the mail content;</li>
<li>Do not reverse-engineer, strip open-source notices, or redistribute under our brand. Personal modifications are allowed as long as the applicable open-source licenses are respected.</li>
</ul>

<h2>4. Open source and IP</h2>
<p>The Software is built on open-source components (Electron, React, Ant Design Mobile, Vite, imapflow, nodemailer, Capacitor, etc.), whose copyrights remain with their authors under their respective licenses (see About → Open Source in the app). Our name, logo and interface design rights belong to us.</p>

<h2>5. Disclaimers</h2>
<ul>
<li>The Software is provided "as is"; we make no implied warranties of merchantability or fitness for a particular purpose;</li>
<li>Mail sync depends on your providers; we are not responsible for third-party availability, security or compliance;</li>
<li>The "Connect to PC" link is unencrypted on the LAN — assess the risk before enabling (see Privacy Policy section 4).</li>
</ul>

<h2>6. Limitation of liability</h2>
<p>To the extent permitted by law, we are not liable for indirect, consequential or lost-profit damages arising from use or inability to use the Software. Our aggregate liability is capped at the amount you actually paid for the Software (currently free, so the cap is zero).</p>

<h2>7. Changes to the Terms</h2>
<p>We may update these Terms from time to time; material changes will be announced on the official site or in-app. Continued use after a change means acceptance.</p>

<h2>8. Governing law and contact</h2>
<p>These Terms are governed by the laws of the People's Republic of China. Contact and feedback: <a href="https://github.com/sylvanxiao2/MailMessages" target="_blank" rel="noopener">sylvanxiao2/MailMessages</a>.</p>
`,
    },
  }
  for (const lang of Object.keys(LEGAL_DICT)) {
    Object.assign(DICT[lang], LEGAL_DICT[lang])
  }

  // ---------- 引擎 ----------
  const STORE_KEY = 'mm-lang'
  let cur = null

  function detect() {
    try {
      const saved = localStorage.getItem(STORE_KEY)
      if (saved === 'zh' || saved === 'en') return saved
    } catch (_) {}
    const nav = ((navigator.language || navigator.userLanguage || '') + '').toLowerCase()
    return nav.startsWith('zh') ? 'zh' : 'en'
  }

  function t(key) {
    const table = DICT[cur] || {}
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key]
    return DICT.zh[key] !== undefined ? DICT.zh[key] : ''
  }

  function apply(lang) {
    cur = lang
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n) })
    document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml) })
    // 页面级标题/描述：body[data-page="xxx"] 时优先取 'page.xxx.title'，缺省回退全站通用
    const pageKey = (document.body && document.body.dataset.page) || ''
    const titleEl = document.getElementById('i18n-title')
    if (titleEl) titleEl.textContent = (pageKey && t('page.' + pageKey + '.title')) || t('page.title')
    const descEl = document.getElementById('i18n-desc')
    if (descEl) descEl.setAttribute('content', (pageKey && t('page.' + pageKey + '.desc')) || t('page.desc'))
    const btn = document.getElementById('langBtn')
    if (btn) {
      btn.textContent = lang === 'zh' ? 'EN' : '中文'
      btn.setAttribute('aria-label', lang === 'zh' ? 'Switch to English' : '切换到中文')
      btn.setAttribute('title', btn.getAttribute('aria-label'))
    }
    document.dispatchEvent(new CustomEvent('i18n:change', { detail: { lang } }))
  }

  window.MM_I18N = {
    get lang() { return cur },
    set(lang) {
      if (lang !== 'zh' && lang !== 'en') return
      try { localStorage.setItem(STORE_KEY, lang) } catch (_) {}
      apply(lang)
    },
    toggle() { this.set(cur === 'zh' ? 'en' : 'zh') },
  }

  function boot() {
    apply(detect())
    const btn = document.getElementById('langBtn')
    if (btn) btn.addEventListener('click', () => window.MM_I18N.toggle())
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
