// 샘플 원본 CSV로 설계 4.9절 모양의 재생 답을 만든다. 서버(backend/app/services/replay.py) 대신 쓰는 흉내다.
// 파일은 부르는 쪽이 읽어 넘긴다(node 시험은 readFileSync, Chrome 화면은 vite의 ?raw).
import type { ReplayData, ReplayMeasurement } from '../../src/api/replay.ts'
import { compareDecimal } from '../../src/lib/format.ts'

const START = '2026-09-01 00:00:00'
const END = '2026-11-30 12:00:00'
const GAP = 6 * 3_600

export const epoch = (time: string) => Date.parse(`${time.replace(' ', 'T')}Z`) / 1000
const seconds = (time: string) => epoch(time) - epoch(START)
const timeOf = (second: number) => new Date((epoch(START) + second) * 1000).toISOString().slice(0, 19).replace('T', ' ')

/** 서버의 소수 글자처럼 끝 0을 뺀다(87.80 → 87.8) */
const plain = (value: string) => (value.includes('.') ? value.replace(/\.?0+$/, '') : value)

export interface RawBin {
  bin_id: string
  bin_name: string
  zone_id: string
  zone_name: string
  threshold_pct: string
}
export interface RawRecords {
  bins: RawBin[]
  /** [수거함, 잰 시각, 적재율] */
  measurements: [string, string, string][]
  /** [수거함, 수거 시각] */
  collections: [string, string][]
}

/** 서버와 같은 거르기: 범위 끝 미만, 같은 시각은 큰 값 하나, 초과 0/1, 6시간 이상 빈 구간 */
export function replayAnswer({ bins, measurements, collections }: RawRecords): ReplayData {
  const thresholds = new Map(bins.map((bin) => [bin.bin_id, bin.threshold_pct]))
  const measured = new Map(bins.map((bin) => [bin.bin_id, new Map<number, string>()]))
  const collected = new Map(bins.map((bin) => [bin.bin_id, new Set<number>()]))
  const times = new Set<number>()
  const end = seconds(END)
  for (const [id, at, fill] of measurements) {
    const second = seconds(at)
    if (second >= end) continue
    const before = measured.get(id)!.get(second)
    if (before === undefined || compareDecimal(fill, before) > 0) measured.get(id)!.set(second, fill)
    times.add(second)
  }
  for (const [id, at] of collections) {
    const second = seconds(at)
    if (second >= end) continue
    collected.get(id)!.add(second)
    times.add(second)
  }
  const points = [...times].sort((a, b) => a - b)
  if (points.length === 0 || points[0]! >= 0) points.unshift(0)
  points.push(end)
  const gaps = points.slice(1).flatMap((to, at) => {
    const from = points[at]!
    return to - from >= GAP && to >= 0 ? [{ start: timeOf(from), end: timeOf(to) }] : []
  })
  const zoneIds = [...new Set(bins.map((bin) => bin.zone_id))].sort()
  return {
    has_raw: true,
    range: { start: START, end: END },
    step_minutes: 5,
    base: START,
    zones: zoneIds.map((id) => {
      const inZone = bins.filter((bin) => bin.zone_id === id).sort((a, b) => (a.bin_id < b.bin_id ? -1 : 1))
      return {
        zone_id: id,
        zone_name: inZone[0]!.zone_name,
        bins: inZone.map(({ bin_id, bin_name, threshold_pct }) => ({ bin_id, bin_name, threshold_pct })),
      }
    }),
    measurements: Object.fromEntries(
      [...measured].map(([id, rows]) => [
        id,
        [...rows]
          .sort((a, b) => a[0] - b[0])
          .map(([second, fill]): ReplayMeasurement => [second, plain(fill), compareDecimal(fill, thresholds.get(id)!) > 0 ? 1 : 0]),
      ]),
    ),
    collections: Object.fromEntries([...collected].map(([id, rows]) => [id, [...rows].sort((a, b) => a - b)])),
    gaps,
  }
}

function rows(csv: string): Record<string, string>[] {
  const [head = '', ...lines] = csv.replace(/^﻿/, '').trim().split(/\r?\n/)
  const names = head.split(',')
  return lines.map((line) => Object.fromEntries(line.split(',').map((value, at) => [names[at]!, value])))
}

/** 샘플 원본 세 파일(갱신 파일은 넣지 않음, Q-232)의 재생 답 */
export function sampleAnswer(files: { master: string; measurements: string; collections: string }): ReplayData {
  return replayAnswer({
    bins: rows(files.master) as unknown as RawBin[],
    measurements: rows(files.measurements).map((row) => [row.bin_id!, row.measured_at!, row.fill_pct!]),
    collections: rows(files.collections).map((row) => [row.bin_id!, row.collected_at!]),
  })
}

/** 시험 원본: 적은 수거함과 기록만. 기준은 80% */
export function testAnswer(ids: string[], measurements: RawRecords['measurements'], collections: RawRecords['collections'] = []): ReplayData {
  return replayAnswer({
    bins: ids.map((id) => ({ bin_id: id, bin_name: `시험 ${id}`, zone_id: 'PZ001', zone_name: '시험 구역', threshold_pct: '80' })),
    measurements,
    collections,
  })
}
