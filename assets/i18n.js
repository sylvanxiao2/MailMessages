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

      'hero.badge.html': 'v0.1.1 · <b>Windows / macOS 已发布</b> · 移动端开发中',
      'hero.h1.html': '邮信 <span class="en">MailMessage</span>',
      'hero.slogan.html': '邮件，就该像微信一样简单。<br />把 QQ、163、Gmail、Outlook 收进同一个会话式收件箱，数据只留在你的电脑上。',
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
      'dl.sub': '目前为首个公开版本 v0.1.1，全部免费。',
      'dl.win_meta.html': 'Windows 10 / 11 x64 · 约 124 MB<br />v0.1.1 · 已发布',
      'dl.mac_meta.html': 'Apple Silicon / Intel 通用<br />v0.1.1 · dmg 安装',
      'dl.and_meta.html': 'Android 8.0+ · 约 3.6 MB<br />v0.1.1 · 已签名安装包（侧载）',
      'dl.ios_meta.html': '即将推出<br />不进 App Store，侧载方式另行公布',
      'dl.soon': '即将推出 · 敬请期待',
      'dl.now': '立即下载',
      'dl.warn.html': 'Windows / macOS 安装包暂未做代码签名：Windows 首次运行可能弹出 SmartScreen 拦截（点「更多信息」→「仍要运行」即可），macOS 首次打开需在 Finder 右键选「打开」（详见<a href="./install.html">安装指南</a>）；Android 侧载安装需在系统弹窗中允许「未知来源」。所有安装包均来自官方 GitHub Release，可对照 sha256 校验。',

      'ins.title': '装不上？看这里',
      'ins.sub': '从下载安装到绑定第一个邮箱，手把手教你。',
      'ins.open': '打开安装与使用指南 →',

      'foot.version': '当前版本 v0.1.1',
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

      'hero.badge.html': 'v0.1.1 · <b>Windows / macOS out now</b> · Mobile in progress',
      'hero.h1.html': '<span class="en">MailMessage</span>',
      'hero.slogan.html': 'Email should be as simple as messaging.<br />QQ, 163, Gmail and Outlook in one chat-style inbox — and your data never leaves your computer.',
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
      'dl.sub': 'First public release v0.1.1 — everything free.',
      'dl.win_meta.html': 'Windows 10 / 11 x64 · ~124 MB<br />v0.1.1 · Released',
      'dl.mac_meta.html': 'Apple Silicon / Intel universal<br />v0.1.1 · dmg',
      'dl.and_meta.html': 'Android 8.0+ · ~3.6 MB<br />v0.1.1 · signed installer (sideload)',
      'dl.ios_meta.html': 'Coming soon<br />Not on App Store — sideload details TBA',
      'dl.soon': 'Coming soon',
      'dl.now': 'Download now',
      'dl.warn.html': 'The Windows / macOS installers are not code-signed yet: Windows may show a SmartScreen prompt ("More info" → "Run anyway"), macOS requires a right-click “Open” in Finder (see the <a href="./install.html">install guide</a>), and Android sideloading needs “unknown sources” allowed. All packages come from the official GitHub Release; verify against the listed sha256.',

      'ins.title': 'Trouble installing? Start here',
      'ins.sub': 'From download to your first connected account — step by step.',
      'ins.open': 'Open the install guide →',

      'foot.version': 'v0.1.1',
      'foot.copy': '© 2026 MailMessage',
    },
  }

  // ---------- 安装指南页 ----------
  const INSTALL_DICT = {
    zh: {
      'ins.page.title': '安装与使用指南 · 邮信 MailMessage',
      'ins.block.title': '安装与使用指南',
      'ins.block.ver': '当前版本 v0.1.1 · Windows / macOS',
      'ins.toc.win': 'Windows',
      'ins.toc.mac': 'macOS',
      'ins.toc.and': 'Android',
      'ins.toc.ios': 'iOS',
      'ins.toc.faq': '常见问题',

      'ins.win.h3': 'Windows 10 / 11（x64）',
      'ins.win.s1.t': '下载安装包',
      'ins.win.s1.b.html': '在本指南顶部或<a href="./">官网首页</a>点「下载 Windows 版」，进入 GitHub Release 页面后下载 <code>MailMessage-0.1.1-setup.exe</code>（约 124 MB）。也可以直接使用固定链接：<code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.1.1-setup.exe</code>。',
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
      'ins.mac.s1.b.html': '在<a href="./">官网首页</a>或 GitHub Release 页下载 <code>MailMessage-0.1.1-mac-universal.dmg</code>。通用包同时支持 Apple 芯片（M 系列）与 Intel 芯片，无需区分机型。',
      'ins.mac.s2.t': '安装到「应用程序」',
      'ins.mac.s2.b.html': '双击 dmg 挂载磁盘映像，把 <strong>邮信 MailMessage</strong> 图标拖入「应用程序」（Applications）文件夹即可完成安装；可以推出 dmg 后删除它。',
      'ins.mac.s3.t': '首次打开被拦截怎么办（重要）',
      'ins.mac.s3.b.html': '由于当前暂无 Apple 开发者账号，安装包<strong>未签名、未公证</strong>，macOS Gatekeeper 会提示「无法验证开发者」甚至「已损坏，应移到废纸篓」。处理方法任选其一：<br />· <strong>右键打开</strong>：在 Finder 的「应用程序」里<strong>右键点按 App</strong> → 选「打开」→ 弹窗中再点「打开」，本次放行后以后正常双击即可；<br />· <strong>终端放行</strong>：打开「终端」执行 <code>sudo xattr -rd com.apple.quarantine /Applications/MailMessage.app</code>，输入开机密码后启动 App。',
      'ins.mac.s4.t': '绑定邮箱与升级',
      'ins.mac.s4.b.html': '使用方式与 Windows 版一致：空邮箱引导绑定 QQ / 163 / Gmail / Outlook，「我 → 设置 → AI」可启用 Agnes / DeepSeek 助手；客户端每 24 小时自动检查更新，也可在设置页手动检查。',

      'ins.and.h3': 'Android',
      'ins.and.t': '即将推出',
      'ins.and.b.html': 'Android 版本正在开发中，不进应用市场，将在本官网提供 <strong>APK 侧载包</strong> 与图文教程。届时安装流程为：下载 APK → 系统弹出「未知来源」提示时在设置中允许该浏览器/文件管理器安装 → 打开后绑定邮箱使用。可以先收藏本页，上线后会第一时间更新。',
      'ins.ios.h3': 'iOS',
      'ins.ios.t': '即将推出 · 受苹果政策限制',
      'ins.ios.b.html': 'iPhone / iPad 侧载比安卓复杂：苹果要求安装包必须经开发者账号签名。不进 App Store 的可行方式为自签工具（如 AltStore / Sideloadly，需 Apple ID、签名 7 天后需续签）或 TestFlight 测试名额。项目组正在评估最省事的方案，包体与教程将在上线时随官网一同公布。可以关注 GitHub 仓库动态。',

      'ins.faq.h3': '常见问题',
      'ins.faq.1.q': '安装包会被杀毒软件 / SmartScreen 报毒吗？',
      'ins.faq.1.a': '安装包为 NSIS 打包、当前未购买代码签名证书，Windows SmartScreen 与部分杀软可能拦截或误报。安装包仅从官方 GitHub Release 分发，可用 sha256 校验完整性。团队后续会补充正式签名以消除提示。',
      'ins.faq.2.q': '我的邮件和数据存在哪里？会上传吗？',
      'ins.faq.2.a': '邮信坚持「数据留本机」：没有云端聚合服务，邮件、通讯录与 AI 密钥都只存在你自己的电脑上。唯一的外发场景是你主动点击 AI 按钮把正文发给所选模型处理。',
      'ins.faq.3.q': 'AI 助手要收费吗？',
      'ins.faq.3.a': '软件本身免费（含广告位）。AI 功能由你自选模型并自持密钥：Agnes 目前注册后 API 全免费；DeepSeek 按平台规则计费。不填密钥也能完整使用邮件功能。',
      'ins.faq.4.q': '有 Mac 版吗？',
      'ins.faq.4.a.html': '有，已随 v0.1.1 提供 Apple Silicon / Intel 通用 dmg（见上方 macOS 章节）。由于暂无 Apple 开发者账号，安装包未签名未公证，首次打开需按指南放行 Gatekeeper；待后续购得证书后会补签名与公证。',
      'ins.faq.5.q': '更新失败 / 装不上旧版本怎么办？',
      'ins.faq.5.a.html': '直接到<a href="https://github.com/sylvanxiao2/MailMessages/releases/latest" target="_blank" rel="noopener">最新版本页</a>重新下载安装包，双击覆盖安装即可，原有邮件数据不受影响。',
    },

    en: {
      'ins.page.title': 'Install & Usage Guide · MailMessage',
      'ins.block.title': 'Install & Usage Guide',
      'ins.block.ver': 'Current version v0.1.1 · Windows / macOS',
      'ins.toc.win': 'Windows',
      'ins.toc.mac': 'macOS',
      'ins.toc.and': 'Android',
      'ins.toc.ios': 'iOS',
      'ins.toc.faq': 'FAQ',

      'ins.win.h3': 'Windows 10 / 11 (x64)',
      'ins.win.s1.t': 'Download the installer',
      'ins.win.s1.b.html': 'Click "Download Windows" at the top of this guide or on the <a href="./">official site</a>, then on the GitHub Releases page download <code>MailMessage-0.1.1-setup.exe</code> (~124 MB). You can also use the direct link: <code>github.com/sylvanxiao2/MailMessages/releases/latest/download/MailMessage-0.1.1-setup.exe</code>.',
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
      'ins.mac.s1.b.html': 'Get <code>MailMessage-0.1.1-mac-universal.dmg</code> from the <a href="./">official site</a> or the GitHub Releases page. The universal build runs on both Apple silicon (M-series) and Intel — no need to pick a variant.',
      'ins.mac.s2.t': 'Install into Applications',
      'ins.mac.s2.b.html': 'Open the dmg, drag the <strong>MailMessage</strong> icon into the Applications folder, and you\'re done. You can eject and delete the dmg afterwards.',
      'ins.mac.s3.t': 'If macOS blocks the first launch (important)',
      'ins.mac.s3.b.html': 'Without an Apple Developer account yet, the package is <strong>unsigned and not notarized</strong>, so Gatekeeper may say it "cannot be verified" or is "damaged". Either of these fixes works:<br />· <strong>Right-click open</strong>: in Finder → Applications, <strong>right-click the app</strong> → "Open" → confirm "Open" in the dialog; after that it opens normally;<br />· <strong>Terminal</strong>: run <code>sudo xattr -rd com.apple.quarantine /Applications/MailMessage.app</code>, enter your login password, then launch the app.',
      'ins.mac.s4.t': 'Accounts & updates',
      'ins.mac.s4.b.html': 'Same experience as Windows: guided setup connects QQ / 163 / Gmail / Outlook, and "Me → Settings → AI" enables the Agnes / DeepSeek assistants. Updates are checked every 24 hours and can also be triggered from Settings.',

      'ins.and.h3': 'Android',
      'ins.and.t': 'Coming soon',
      'ins.and.b.html': 'The Android app is in development. It will not ship on app stores — this site will provide an <strong>APK for sideloading</strong> with illustrated instructions. Expected flow: download the APK → allow installs from that browser/file manager when prompted → sign in and connect your email. Bookmark this page; it will be updated on release.',
      'ins.ios.h3': 'iOS',
      'ins.ios.t': 'Coming soon · Limited by Apple policy',
      'ins.ios.b.html': 'Sideloading on iPhone / iPad is harder: Apple requires packages to be signed with a developer account. Off-store options include self-signing tools (AltStore / Sideloadly — need an Apple ID, re-sign every 7 days) or a TestFlight beta slot. We\'re evaluating the simplest route; the package and guide will be published here at launch. Watch the GitHub repository for news.',

      'ins.faq.h3': 'FAQ',
      'ins.faq.1.q': 'Will antivirus software flag the installer?',
      'ins.faq.1.a': 'The installer uses NSIS and has no code-signing certificate yet, so SmartScreen and some AV tools may warn about it. It is distributed only through the official GitHub Release and can be verified by sha256. A proper signature is planned to remove these prompts.',
      'ins.faq.2.q': 'Where is my mail and data stored? Is anything uploaded?',
      'ins.faq.2.a': 'MailMessage keeps everything on your device: there is no cloud aggregation service, and mail, contacts and AI keys never leave your computer. The only outbound request happens when you actively click an AI button to send the message text to your chosen model.',
      'ins.faq.3.q': 'Is the AI assistant paid?',
      'ins.faq.3.a': 'The app itself is free (ad-supported). AI is opt-in with your own keys: Agnes is currently free after registration; DeepSeek bills per its platform rules. Skipping the keys still gives you the full email experience.',
      'ins.faq.4.q': 'Is there a Mac version?',
      'ins.faq.4.a.html': 'Yes — v0.1.1 ships a universal dmg for Apple Silicon and Intel (see the macOS section above). Without an Apple Developer account yet, it is unsigned and unnotarized, so the first launch needs the Gatekeeper steps in this guide; signing and notarization will be added once a certificate is in place.',
      'ins.faq.5.q': 'What if an update fails or an old version won\'t install?',
      'ins.faq.5.a.html': 'Just grab the latest installer from the <a href="https://github.com/sylvanxiao2/MailMessages/releases/latest" target="_blank" rel="noopener">latest release page</a> and run it over the old copy — your existing mail data is unaffected.',
    },
  }
  for (const lang of Object.keys(INSTALL_DICT)) {
    Object.assign(DICT[lang], INSTALL_DICT[lang])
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
    const titleEl = document.getElementById('i18n-title')
    if (titleEl) titleEl.textContent = t('page.title')
    const descEl = document.getElementById('i18n-desc')
    if (descEl) descEl.setAttribute('content', t('page.desc'))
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
