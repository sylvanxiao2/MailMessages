/* 远程访问门禁的前端判定：把 GET /api/auth/status 的返回与归一错误码翻译成界面状态。
   纯函数、不碰 DOM——store 决定要不要拦，视图只负责把状态说成人话。 */

export const GATE = {
  OPEN: 'open', // 本机来源或已登录：应用照常
  LOCKED: 'locked', // 远程且已设口令：出登录页
  UNCONFIGURED: 'unconfigured', // 远程且未设口令：通道关闭，登录也没意义（须在电脑上设口令）
  OFFLINE: 'offline', // 状态问不到：不拦，交给同步横幅
}

export function gateStateOf(st) {
  // 只认完整形状：local/configured 缺一个就当「没问到状态」，绝不能把半截响应读成「未设口令」而把远程通道凭空关掉
  if (!st || typeof st !== 'object' || typeof st.local !== 'boolean' || typeof st.configured !== 'boolean') return GATE.OFFLINE
  if (st.local || st.signedIn) return GATE.OPEN
  return st.configured ? GATE.LOCKED : GATE.UNCONFIGURED
}

/** 只有这两种状态需要用户先处理，才把应用挡在登录页之后；offline 属于服务层问题，不该伪装成「未授权」 */
export const isGated = g => g === GATE.LOCKED || g === GATE.UNCONFIGURED

/** 服务端「门禁在说话」的码（401/403）：请求撞上它们说明会话没了或通道被关，须重新问一次状态，
    而不是当成业务失败弹 toast。服务商侧 AUTH_FAILED（邮箱凭据）与 LOGIN_FAILED（口令敲错）都不在此列。 */
const GATE_CODES = new Set([
  'AUTH_REQUIRED', // 会话缺失/过期
  'AUTH_NOT_CONFIGURED', // 电脑上撤了口令
  'AUTH_LOCKED', // 连续敲错进入锁定窗口
])
export const isGateError = code => GATE_CODES.has(code)
