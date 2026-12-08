/* 统一线性/双色 SVG 图标集 —— 全部功能图标均为内联 SVG，不使用 emoji */
import React from 'react'

const P = {
  back: <path d="M15 5l-7 7 7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  dots: <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></g>,
  caret: <path d="M6 9l6 6 6-6" />,
  right: <path d="M9 5l7 7-7 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M4.5 12.5l5 5 10-11" />,
  chats: <><path d="M4 5h16v11H9l-5 4z" /><path d="M7.5 9h9M7.5 12h6" /></>,
  contacts: <><path d="M5 4h13a1 1 0 011 1v14a1 1 0 01-1 1H5z" /><path d="M5 8H3M5 12H3M5 16H3" /><circle cx="12" cy="10" r="2.2" /><path d="M8.5 16c.6-1.8 2-2.6 3.5-2.6s2.9.8 3.5 2.6" /></>,
  discover: <><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="currentColor" stroke="none" opacity=".85" /></>,
  me: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" /></>,
  clip: <path d="M8 12.5l6.2-6.2a3 3 0 014.3 4.3l-8 8a5 5 0 01-7.1-7.1l7.5-7.5" />,
  file: <><path d="M5 3.5h8l4 4V18a1 1 0 01-1 1H5a1 1 0 01-1-1V4.5a1 1 0 011-1z" /><path d="M13 3.5V8h4" opacity=".6" /></>,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 007 0" /><circle cx="9" cy="9.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="15" cy="9.5" r="1.1" fill="currentColor" stroke="none" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5L12 13l8.5-6.5" /></>,
  mailOpen: <><path d="M3 10l9-6 9 6v9a1 1 0 01-1 1H4a1 1 0 01-1-1z" /><path d="M3.5 10.5L12 16l8.5-5.5" /></>,
  send: <path d="M4 12l16-7-5 16-3.5-6.5L4 12z" />,
  group: <><circle cx="9" cy="8.5" r="3" /><path d="M3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5" /><circle cx="16.5" cy="9.5" r="2.4" opacity=".6" /><path d="M15.5 14.6c2.3.2 4 1.6 4.8 4.4" opacity=".6" /></>,
  tag: <><path d="M4 4h7l9 9-7 7-9-9z" /><circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" stroke="none" /></>,
  rss: <><path d="M5 11a8 8 0 018 8" /><path d="M5 5a14 14 0 0114 14" opacity=".6" /><circle cx="6" cy="18" r="1.8" fill="currentColor" stroke="none" /></>,
  ad: <><path d="M4 10v4l10 4V6L4 10z" /><path d="M14 8.5a4 4 0 010 7" opacity=".6" /><path d="M7 14.8V19l3 .8v-4" /></>,
  game: <><rect x="3" y="8" width="18" height="10" rx="5" /><path d="M8 11.5v3M6.5 13h3" /><circle cx="15.5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="18" cy="14" r="1" fill="currentColor" stroke="none" /></>,
  mini: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" opacity=".6" /><rect x="4" y="13" width="7" height="7" rx="2" opacity=".6" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  todo: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 12.5l2.8 2.8L16.5 9" /></>,
  fx: <><circle cx="12" cy="12" r="9" /><path d="M8.5 8l3.5 4.5L15.5 8M12 12.5V17M9.5 13.5h5M9.5 15.5h5" /></>,
  weather: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></>,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8l1.2 2.6 2.8-.6 1 2.7 2.6 1.2-1.2 2.6 1.2 2.6-2.6 1.2-1 2.7-2.8-.6L12 21.2l-1.2-2.6-2.8.6-1-2.7-2.6-1.2 1.2-2.6-1.2-2.6 2.6-1.2 1-2.7 2.8.6z" opacity=".6" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.7-1.5 1.2-1.5 2.3" /><circle cx="12" cy="16.8" r="1" fill="currentColor" stroke="none" /></>,
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 9.7l5.9-.8z" />,
  bell: <><path d="M6 16v-5a6 6 0 0112 0v5l1.5 2.5H4.5z" /><path d="M10 20a2 2 0 004 0" /></>,
  bellOff: <><path d="M6 16v-5a6 6 0 019.5-4.9M18 12v4l1.5 2.5H8" /><path d="M4 4l16 16" /><path d="M10 20a2 2 0 004 0" /></>,
  pin: <><path d="M9 4h6l-1 6 3 3H7l3-3z" /><path d="M12 13v7" /></>,
  trash: <><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" /><path d="M10.5 11v5M13.5 11v5" opacity=".6" /></>,
  broom: <><path d="M14 4l6 6-8 8-6-6z" opacity=".7" /><path d="M6 12l-3 8 8-3" /><path d="M13 9l2 2" /></>,
  edit: <><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z" /><path d="M14.5 6.5l3 3" opacity=".6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" /></>,
  qr: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h3v3h-3zM19 19h1M14 19h1M19 14h1" /></>,
  download: <><path d="M12 4v10M8 10.5l4 4 4-4" /><path d="M5 19h14" /></>,
  logout: <><path d="M14 4H6a1 1 0 00-1 1v14a1 1 0 001 1h8" /><path d="M10 12h10M17 8.5l3.5 3.5-3.5 3.5" /></>,
  inbox: <><path d="M4 5h16v14H4z" /><path d="M4 13h5l1.5 2h3L15 13h5" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  location: <><path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  palette: <><path d="M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a4 4 0 004-4c0-5.5-4-10-9-10z" /><circle cx="8" cy="10" r="1.1" fill="currentColor" stroke="none" /><circle cx="12" cy="7.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="16" cy="10" r="1.1" fill="currentColor" stroke="none" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></>,
  candy: <><circle cx="12" cy="12" r="4.5" /><path d="M7.5 12L3 8.5v7zM16.5 12L21 8.5v7z" opacity=".7" /></>,
  refresh: <><path d="M20 12a8 8 0 11-2.3-5.6" /><path d="M20 4v4h-4" /></>,
  bolt: <path d="M13 3L5 13.5h5L10 21l8-10.5h-5z" />,
chart: <><rect x="4" y="12" width="3.6" height="8" rx="1" /><rect x="10.2" y="7" width="3.6" height="13" rx="1" /><rect x="16.4" y="3.5" width="3.6" height="16.5" rx="1" /></>,
  stamp: <><rect x="5" y="4" width="14" height="16" rx="1.5" /><rect x="8" y="7" width="8" height="7" rx="1" opacity=".6" /><path d="M8 17h8" /></>,
}

export function Icon({ name, size = 22, className = '', style, strokeWidth = 1.8 }) {
  return (
    <svg className={'mm-ic ' + className} style={style} width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name] || null}
    </svg>
  )
}

/* 品牌标志：邮票齿孔 + 信封 */
export function BrandLogo({ size = 88 }) {
  return (
    <div className="brand-stamp" style={{ width: size, height: size }}>
      <div className="brand-inner">
        <svg viewBox="0 0 48 48" width={size * 0.56} height={size * 0.56} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <rect x="7" y="12" width="34" height="24" rx="3" />
          <path d="M8 14l16 12 16-12" />
          <circle cx="36" cy="10" r="6" fill="#FFB020" stroke="none" opacity=".95" />
          <path d="M33.5 10l1.8 1.8 3.2-3.6" stroke="#3A2600" strokeWidth="1.8" />
        </svg>
      </div>
    </div>
  )
}

/* 邮戳 motif：空状态 / 登录页装饰 */
export function Postmark({ size = 96, className = '' }) {
  return (
    <svg className={'postmark ' + className} width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <circle cx="42" cy="50" r="27" stroke="currentColor" strokeWidth="2" opacity=".55" />
      <circle cx="42" cy="50" r="21" stroke="currentColor" strokeWidth="1.2" opacity=".4" />
      <text x="42" y="46" textAnchor="middle" fontSize="9" fill="currentColor" opacity=".7" fontWeight="700">MAILMESSAGE</text>
      <text x="42" y="58" textAnchor="middle" fontSize="8" fill="currentColor" opacity=".55">邮信 · 已投递</text>
      <path d="M72 38c6 2 12 2 18 0M72 46c6 2 12 2 18 0M72 54c6 2 12 2 18 0M72 62c6 2 12 2 18 0" stroke="currentColor" strokeWidth="2" opacity=".45" strokeLinecap="round" />
    </svg>
  )
}