// 실제 결과 CSV(docs/syncbox/<날짜>/bin_hourly.csv·bin_latest.csv)의 수거함마다 시간대 차트의 값 글자 자리를 labelPlaces로 정하고,
// 글자 상자가 다른 글자·꺾은선 선분·경보 기준선·다른 점에 겹치는지, 차트 밖으로 나가는지, 점과 기준선의 반대쪽에 놓이는지 센다.
// 차트 모양은 TrendCard와 같다: 높이 300, 위 여백 26, 가로축 30 → 0~100%가 270~26px(1%당 2.44px).
// 세로축 글자 칸 38px + 가로축 안쪽 여백 14px에서 첫 점, 오른쪽 여백 18px + 14px 앞에서 마지막 점.
// 글자 상자는 labelPlaces가 보는 것과 같다(바닥선 12px 위부터 3px 아래, 폭 labelWidth).
import { readFileSync } from 'node:fs'
import { labelPlaces, labelWidth, segmentCrossesBox, type LabelSpot } from '../../src/lib/dashboard.ts'

type Row = Record<string, string>

function readCsv(day: string, name: string): Row[] {
  const url = new URL(`../../../docs/syncbox/${day}/${name}.csv`, import.meta.url)
  const [head = '', ...lines] = readFileSync(url, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/)
  const cells = (line: string) => line.slice(1, -1).split('","')
  const columns = cells(head)
  return lines.map((line) => Object.fromEntries(cells(line).map((cell, at) => [columns[at], cell])))
}

export interface CsvBin {
  id: string
  threshold: number
  /** 시간대 평균 적재율(소수 둘째 자리 글자). 재지 않은 시간은 null */
  values: (string | null)[]
}

/** 그날 결과의 수거함 전부(수거함 번호 순서는 CSV 그대로) */
export function csvBins(day: string): CsvBin[] {
  const thresholds = new Map(readCsv(day, 'bin_latest').map((row) => [row.bin_id!, Number(row.threshold_pct)]))
  const bins = new Map<string, CsvBin>()
  for (const row of readCsv(day, 'bin_hourly')) {
    const id = row.bin_id!
    if (!bins.has(id)) bins.set(id, { id, threshold: thresholds.get(id) ?? 80, values: [] })
    bins.get(id)!.values.push(row.avg_fill_pct === '' ? null : Number(row.avg_fill_pct).toFixed(2))
  }
  return [...bins.values()]
}

export const chartY = (percent: number) => 26 + (100 - percent) * 2.44
const Y_AXIS_WIDTH = 38

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

const overlaps = (a: Box, b: Box) =>
  Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)

export interface LabelCheck {
  /** 값 글자 수 */
  labels: number
  /** 겹친 것마다 “수거함 값” */
  texts: string[]
  segments: string[]
  line: string[]
  dots: string[]
  outside: string[]
  /** 글자 상자의 가운데가 점과 기준선의 반대쪽(기준 이하 값의 글자가 선 위, 넘은 값의 글자가 선 아래) */
  side: string[]
}

/** 차트 폭(px) 하나에서 수거함 하나의 값 글자를 놓고 센다. */
export function checkBin(bin: CsvBin, chartWidth: number, out: LabelCheck): void {
  const count = bin.values.length
  const step = (chartWidth - 32 - 52) / (count - 1)
  const spots: (LabelSpot & { x: number; width: number })[] = bin.values.map((value, at) => {
    const height = value === null ? null : Number(value)
    return {
      y: height === null ? null : chartY(height),
      x: 52 + step * at,
      width: labelWidth(value ?? ''),
      roomBelow: height !== null && height >= 12,
    }
  })
  const lineY = chartY(bin.threshold)
  const bottom = chartY(0)
  const places = labelPlaces(spots, lineY, { left: Y_AXIS_WIDTH, right: chartWidth - 2, bottom })
  const boxes: { name: string; box: Box; at: number; y: number }[] = []
  spots.forEach((spot, at) => {
    if (spot.y === null) return
    const place = places[at]!
    const center = spot.x + place.dx
    const base = spot.y + place.dy
    const box = { left: center - spot.width / 2, right: center + spot.width / 2, top: base - 12, bottom: base + 3 }
    boxes.push({ name: `${bin.id} ${bin.values[at]}`, box, at, y: spot.y })
  })
  out.labels += boxes.length
  for (const [i, one] of boxes.entries()) {
    for (const other of boxes.slice(i + 1)) if (overlaps(one.box, other.box)) out.texts.push(`${one.name}/${other.name.split(' ')[1]}`)
    for (let next = 1; next < spots.length; next += 1) {
      const [a, b] = [spots[next - 1]!, spots[next]!]
      if (a.y !== null && b.y !== null && segmentCrossesBox(a.x, a.y, b.x, b.y, one.box)) out.segments.push(one.name)
    }
    // 기준선(굵기 1.5px)이 글자 상자를 지나거나 닿음
    if (lineY > one.box.top - 1 && lineY < one.box.bottom + 1) out.line.push(one.name)
    for (const dot of boxes) {
      if (dot.at === one.at) continue
      const x = spots[dot.at]!.x
      const dotBox = { left: x - 6, right: x + 6, top: dot.y - 7, bottom: dot.y + 6 }
      if (overlaps(one.box, dotBox)) out.dots.push(one.name)
    }
    // 세로축 글자 칸 왼쪽 끝·차트 오른쪽 끝·차트 위·가로축 글자(0% 선 아래 6px부터)
    if (one.box.left < 0 || one.box.right > chartWidth || one.box.top < 0 || one.box.bottom > bottom + 6) out.outside.push(one.name)
    const middle = (one.box.top + one.box.bottom) / 2
    if (one.y < lineY !== middle < lineY) out.side.push(one.name)
  }
}

export function checkDay(day: string, chartWidth: number): LabelCheck {
  const out: LabelCheck = { labels: 0, texts: [], segments: [], line: [], dots: [], outside: [], side: [] }
  for (const bin of csvBins(day)) checkBin(bin, chartWidth, out)
  return out
}
