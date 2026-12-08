// 京粉签名与网关解析：离线自洽（不联网、不需要真实凭据）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jdSign, buildJdQuery, jdTimestamp, DEFAULT_METHOD } from '../jd.mjs'

test('jdSign：secret 包裹 + 按 key ASCII 升序拼接后 MD5 大写，结果稳定', () => {
  const params = { b: '2', a: '1', sign: '忽略我', c: '3' }
  const s1 = jdSign(params, 'secret-x')
  const s2 = jdSign({ a: '1', c: '3', b: '2' }, 'secret-x') // 键序无关
  assert.equal(s1, s2)
  assert.match(s1, /^[0-9A-F]{32}$/, 'MD5 为大写 32 位 HEX')
  assert.notEqual(s1, jdSign(params, 'secret-y'), '密钥不同签名必须不同')
})

test('jdTimestamp：输出北京时间 .000+0800 后缀（对齐官方 SDK）', () => {
  const s = jdTimestamp(new Date('2026-12-07T04:30:00Z')) // UTC 04:30 = 北京 12:30
  assert.equal(s, '2026-12-07 12:30:00.000+0800')
})

test('buildJdQuery：必填参数齐备、siteId 可缺省、sign 可被复算', () => {
  const q = buildJdQuery({ appKey: 'ak', secretKey: 'sk', siteId: '' })
  assert.equal(q.method, DEFAULT_METHOD)
  assert.equal(q.app_key, 'ak')
  assert.equal(q.v, '1.0')
  assert.match(q.timestamp, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\+0800$/, '时间戳需为北京时间带毫秒时区后缀')
  assert.equal(q.siteId, undefined)
  const payload = JSON.parse(q['360buy_param_json'])
  assert.equal(payload.goodsReqDTO.pageIndex, 1, '业务参数须包一层 goodsReqDTO')
  assert.equal(payload.goodsReqDTO.sortType, 3)
  const { sign, ...rest } = q
  assert.equal(sign, jdSign(rest, 'sk'), 'sign 必须等于对自身参数重算的结果')
  const q2 = buildJdQuery({ appKey: 'ak', secretKey: 'sk', siteId: 's1' })
  assert.equal(q2.siteId, 's1')
})
