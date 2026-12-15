import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatKst, roundDecimal, splitDateTime } from '../src/lib/format.ts'

test('5부터 올린다', () => {
  assert.equal(roundDecimal('51.815'), '51.82')
  assert.equal(roundDecimal('51.8149999'), '51.81')
  assert.equal(roundDecimal('1.005'), '1.01')
  assert.equal(roundDecimal('99.995'), '100.00')
  assert.equal(roundDecimal('5.35714286'), '5.36')
})

test('자릿수를 채우고 0은 0으로 보인다', () => {
  assert.equal(roundDecimal('75'), '75.00')
  assert.equal(roundDecimal('0'), '0.00')
  assert.equal(roundDecimal('-0.004'), '0.00')
  assert.equal(roundDecimal('-1.005'), '-1.01')
  assert.equal(roundDecimal('2.5', 0), '3')
})

test('십진수가 아니면 멈춘다', () => {
  for (const bad of ['', 'abc', '1e3', '.5']) assert.throws(() => roundDecimal(bad))
})

test('한국시간으로 보인다', () => {
  assert.equal(formatKst(Date.UTC(2026, 10, 27, 15, 0, 0)), '2026-11-28 00:00:00')
})

test('Q-175: 표의 시각은 날짜와 시각으로 나눠 좁으면 두 줄로 보인다. 빈칸이 없으면 나누지 않는다', () => {
  assert.deepEqual(splitDateTime('2026-11-28 13:00:00'), ['2026-11-28', '13:00:00'])
  assert.equal(splitDateTime('2026-11-28'), null)
  assert.equal(splitDateTime(' 13:00:00'), null)
  assert.equal(splitDateTime('2026-11-28 '), null)
})
