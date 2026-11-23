/* live 到件通知决策（node:test）：把「哪些信算新、该不该吵用户」钉成纯函数口径。
   先写用例再实现：首批只建基线不轰炸、我方副本静默、免打扰会话不响、同会话聚合成一条。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInboundTracker, planOf, permState, shouldAlert, PERM } from './notify.js'

const msg = (id, over = {}) => ({ id, from: 'peer@x.com', subject: '主题 ' + id, folder: 'INBOX', ...over })
const thread = (id, messages, over = {}) => ({ id, type: 'single', peer: 'peer@x.com', messages, ...over })

test('首批只建基线：一打开应用不该被历史邮件糊一脸', () => {
  const trk = createInboundTracker()
  const first = trk.diff([thread('t1', [msg('m1'), msg('m2')])])
  assert.deepEqual(first, [], '第一次 diff 必须为空')
  assert.equal(trk.baseline, true)
  // 基线之后新出现的才算新信
  const next = trk.diff([thread('t1', [msg('m1'), msg('m2'), msg('m3')]), thread('t2', [msg('m4')])])
  assert.deepEqual(next.map(m => m.id).sort(), ['m3', 'm4'])
  // 同一轮再 diff 一次不得重复报（SSE 与补拉会连着触发两次拉取）
  assert.deepEqual(trk.diff([thread('t1', [msg('m1'), msg('m2'), msg('m3')])]), [])
})

test('我方发出的副本与已发送文件夹静默', () => {
  const trk = createInboundTracker()
  trk.diff([]) // 先落基线（空列表）
  const fresh = trk.diff([thread('t1', [
    msg('s1', { from: 'me' }), // 回复后本地乐观气泡 / Sent 回显
    msg('s2', { folder: '已发送' }), // 163 的真实已发送文件夹名
    msg('n1'), // 真正的来信
  ])])
  assert.deepEqual(fresh.map(m => m.id), ['n1'])
})

test('发给自己的信仍是来信（folder 为 INBOX 且 from 不是 me）', () => {
  const trk = createInboundTracker()
  trk.diff([])
  const fresh = trk.diff([thread('self', [msg('a', { from: 'me@x.com' })])])
  assert.deepEqual(fresh.map(m => m.id), ['a'])
})

test('重置基线：切账号/解绑后不得把新账号的历史信当新信', () => {
  const trk = createInboundTracker()
  trk.diff([thread('t1', [msg('m1')])])
  trk.reset()
  assert.deepEqual(trk.diff([thread('t1', [msg('m1')])]), [], 'reset 之后第一次 diff 依旧只建基线')
})

test('免打扰会话不进通知计划；同会话多封聚合成一条', () => {
  const threads = [
    thread('muted', [msg('x1')], { muted: true }),
    thread('t1', [msg('a1'), msg('a2')]),
    thread('t2', [msg('b1')]),
  ]
  // 计划吃的是追踪器的输出（带 threadId），不是裸消息
  const trk = createInboundTracker()
  trk.diff([]) // 先落基线，否则这一轮只是建基线、什么都不报
  const fresh = trk.diff(threads)
  assert.deepEqual(fresh.map(m => m.id), ['x1', 'a1', 'a2', 'b1'])
  const plan = planOf(fresh, threads, t => (t.type === 'group' ? t.name : t.peer))
  assert.deepEqual(plan.map(p => p.threadId), ['t1', 't2'], '免打扰会话静默，其余按首次出现排序')
  assert.equal(plan[0].count, 2)
  assert.match(plan[0].body, /等 2 封/)
  assert.equal(plan[1].body, '主题 b1', '单封直接用主题')
  assert.equal(plan[0].tag, 't1', 'tag=会话 id：同一会话的新信替换旧通知，不堆一串')
  assert.equal(plan[0].title, 'peer@x.com')
})

test('标题取不到就回落：不留一条没有主语的通知；会话已被摘掉则不通知', () => {
  const trk = createInboundTracker()
  trk.diff([])
  const fresh = trk.diff([thread('gone', [msg('g1', { from: 'someone@x.com' })])])
  assert.deepEqual(planOf(fresh, [], () => '').map(p => p.threadId), [], '服务端下一轮把会话摘掉 → 没有可跳转的目标，静默')
  assert.equal(planOf(fresh, [thread('gone', [msg('g1')])], () => '')[0].title, 'someone@x.com', 'titleOf 给空串时回落到发件地址')
})

test('权限四态：不支持 / 已拒绝 / 待授权 / 已授权', () => {
  assert.equal(permState({ supported: false }), PERM.UNSUPPORTED)
  assert.equal(permState({ supported: true, permission: 'denied' }), PERM.DENIED)
  assert.equal(permState({ supported: true, permission: 'granted' }), PERM.GRANTED)
  assert.equal(permState({ supported: true, permission: 'default' }), PERM.PROMPT)
  assert.equal(permState({}), PERM.UNSUPPORTED, '问不到就当不支持：不能凭空弹通知')
})

test('该不该吵用户：总开关关掉静默；正在看这条会话就只出气泡', () => {
  assert.equal(shouldAlert({ notify: true, openThreadId: 't1', threadId: 't1' }), false)
  assert.equal(shouldAlert({ notify: true, openThreadId: 't2', threadId: 't1' }), true)
  assert.equal(shouldAlert({ notify: false, openThreadId: null, threadId: 't1' }), false)
  assert.equal(shouldAlert({ notify: true, openThreadId: undefined, threadId: 't1' }), true)
})
