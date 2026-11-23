import { test } from 'node:test'
import assert from 'node:assert/strict'
import { GATE, gateStateOf, isGated, isGateError } from './gate.js'

test('gateStateOf：本机与已登录放行，其余按是否设过口令分流', () => {
  assert.equal(gateStateOf({ local: true, configured: false, signedIn: false }), GATE.OPEN, '本机免登录：连口令都没设也放行')
  assert.equal(gateStateOf({ local: true, configured: true, signedIn: false }), GATE.OPEN)
  assert.equal(gateStateOf({ local: false, configured: true, signedIn: true }), GATE.OPEN, '远程已登录')
  assert.equal(gateStateOf({ local: false, configured: true, signedIn: false }), GATE.LOCKED, '远程未登录 → 出登录页')
  assert.equal(gateStateOf({ local: false, configured: false, signedIn: false }), GATE.UNCONFIGURED, '远程且未设口令 → 通道关闭，登录页无意义')
  // 状态问不到（服务没起来/返回怪东西）：不得凭空把人锁住，离线提示由同步横幅负责
  for (const bad of [null, undefined, {}, 'x', 0]) assert.equal(gateStateOf(bad), GATE.OFFLINE, String(bad))
})

test('isGated：只有需要用户先处理的两种状态才挡在应用之前', () => {
  assert.equal(isGated(GATE.LOCKED), true)
  assert.equal(isGated(GATE.UNCONFIGURED), true)
  for (const g of [GATE.OPEN, GATE.OFFLINE, undefined, '', 'local']) assert.equal(isGated(g), false, String(g))
})

test('isGateError：只认门禁自己的码，服务商 AUTH_FAILED 不得混为一谈', () => {
  for (const code of ['AUTH_REQUIRED', 'AUTH_NOT_CONFIGURED', 'AUTH_LOCKED']) assert.equal(isGateError(code), true, code)
  // AUTH_FAILED=邮箱凭据失效（400，走重新绑定），LOGIN_FAILED=口令错（表单就地提示），
  // NETWORK=服务未启动（离线横幅）——三者都不代表「应用被门禁锁住」
  for (const code of ['AUTH_FAILED', 'LOGIN_FAILED', 'NETWORK', 'REAUTH_NEEDED', 'NOT_FOUND', 'VALIDATION', undefined, null]) {
    assert.equal(isGateError(code), false, String(code))
  }
})
