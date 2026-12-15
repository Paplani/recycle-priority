// SYNCBOX에서 받은 11/28 CSV로 설계 4.3절 모양의 답을 만든다. 서버 대신 쓰는 흉내다.
import { readFileSync } from 'node:fs'
import type { BinDetail, BinList, ZoneDetail } from '../../src/api/bins.ts'
import type { BinRow, DashboardData, TrendData, ZoneCount } from '../../src/api/dashboard.ts'
import { FEW_PERIODS, NO_HISTORY } from './prevDay.ts'

type Row = Record<string, string>

function readCsv(name: string): Row[] {
  const url = new URL(`../../../docs/syncbox/2026-11-28/${name}.csv`, import.meta.url)
  const [head = '', ...lines] = readFileSync(url, 'utf8').trim().split(/\r?\n/)
  const cells = (line: string) => line.slice(1, -1).split('","')
  const columns = cells(head)
  return lines.map((line) => Object.fromEntries(cells(line).map((cell, at) => [columns[at], cell])))
}

const latest = readCsv('bin_latest')
const hourly = readCsv('bin_hourly')
const period = { start: '2026-11-28 00:00:00', end: '2026-11-28 12:00:00' }
const head = { result_state: 'OK' as const, period, uploaded_at: '2026-12-04 10:00:00' }

function sum(rows: Row[], column: string): number {
  return rows.reduce((total, row) => total + Number(row[column]), 0)
}

function rate(over: number, all: number): string | null {
  return all === 0 ? null : String((over / all) * 100)
}

function zoneCounts(): ZoneCount[] {
  const ids = [...new Set(hourly.map((row) => row.zone_id!))]
  return ids
    .map((id) => {
      const rows = hourly.filter((row) => row.zone_id === id)
      const over = sum(rows, 'over_count')
      const all = sum(rows, 'measurement_count')
      return { zone_id: id, zone_name: rows[0]!.zone_name!, over_count: over, measurement_count: all, over_rate: rate(over, all), repeat: FEW_PERIODS }
    })
    .sort(
      (a, b) =>
        b.over_count - a.over_count ||
        Number(b.over_rate ?? -1) - Number(a.over_rate ?? -1) ||
        a.zone_id.localeCompare(b.zone_id),
    )
}

const overOfZone = new Map(zoneCounts().map((zone) => [zone.zone_id, zone.over_count]))
const ORDER = { OVER: 0, NORMAL: 1, UNKNOWN: 2 }

const ranked: BinRow[] = latest
  .map((row): BinRow => {
    const state = row.fill_pct === '' ? 'UNKNOWN' : row.is_over_threshold === '1' ? 'OVER' : 'NORMAL'
    const days = Math.floor((Date.parse(period.end) - Date.parse(row.measured_at!)) / 86_400_000)
    return {
      rank: 0,
      bin_id: row.bin_id!,
      bin_name: row.bin_name!,
      zone_id: row.zone_id!,
      zone_name: row.zone_name!,
      bin_type: row.bin_type!,
      fill_pct: row.fill_pct || null,
      threshold_pct: row.threshold_pct!,
      over_by: row.fill_pct ? (Number(row.fill_pct) - Number(row.threshold_pct)).toFixed(2) : null,
      measured_at: row.measured_at || null,
      days_ago: row.measured_at ? days : null,
      last_collected_at: row.last_collected_at || null,
      state,
    }
  })
  .sort(
    (a, b) =>
      ORDER[a.state] - ORDER[b.state] ||
      overOfZone.get(b.zone_id)! - overOfZone.get(a.zone_id)! ||
      Number(b.over_by ?? 0) - Number(a.over_by ?? 0) ||
      Number(b.fill_pct ?? 0) - Number(a.fill_pct ?? 0) ||
      a.bin_id.localeCompare(b.bin_id),
  )
  .map((row, at) => ({ ...row, rank: at + 1 }))

export function csvZones() {
  const names = zoneCounts().map(({ zone_id, zone_name }) => ({ zone_id, zone_name }))
  return { ...head, zones: names.sort((a, b) => a.zone_id.localeCompare(b.zone_id)) }
}

export function csvDashboard(zone = ''): DashboardData {
  const inZone = (row: { zone_id?: string }) => zone === '' || row.zone_id === zone
  const bins = ranked.filter(inZone)
  const hours = hourly.filter(inZone)
  const count = (state: BinRow['state']) => bins.filter((row) => row.state === state).length
  const over = sum(hours, 'over_count')
  const all = sum(hours, 'measurement_count')
  return {
    ...head,
    kpi: { over_bins: count('OVER'), over_count: over },
    measurement_count: all,
    over_rate: rate(over, all),
    ...NO_HISTORY,
    states: { over: count('OVER'), normal: count('NORMAL'), unknown: count('UNKNOWN'), total: bins.length },
    zones: zoneCounts().filter(inZone),
    recommended: bins.filter((row) => row.state === 'OVER').slice(0, 5),
    bins: bins
      .map(({ bin_id, bin_name }) => ({ bin_id, bin_name }))
      .sort((a, b) => a.bin_id.localeCompare(b.bin_id)),
    default_bin_id: bins[0]?.bin_id ?? null,
  }
}

export function csvTrend(bin: string): TrendData {
  const row = ranked.find((item) => item.bin_id === bin)!
  return {
    ...head,
    bin: { bin_id: bin, bin_name: row.bin_name },
    threshold_pct: row.threshold_pct,
    points: hourly
      .filter((item) => item.bin_id === bin)
      .map((item) => ({
        hour_start: item.hour_start!,
        measurement_count: Number(item.measurement_count),
        over_count: Number(item.over_count),
        avg_fill_pct: item.avg_fill_pct || null,
      })),
  }
}

/** 구역 상세(설계 4.3절). `all`이면 전체 구역 */
export function csvZone(zone: string): ZoneDetail {
  const inZone = (row: { zone_id?: string }) => zone === 'all' || row.zone_id === zone
  const hours = hourly.filter(inZone)
  const over = sum(hours, 'over_count')
  const all = sum(hours, 'measurement_count')
  return {
    ...head,
    zone_id: zone,
    zone_name: zone === 'all' ? null : (ranked.find(inZone)?.zone_name ?? null),
    over_count: over,
    measurement_count: all,
    over_rate: rate(over, all),
    repeat: zone === 'all' ? null : FEW_PERIODS,
    bins: ranked.filter(inZone),
  }
}

/** 목록 한 쪽(20줄). 상태로만 거른다. 수거 순서대로 */
export function csvBinList(state = '', page = 1): BinList {
  const rows = ranked.filter((row) => state === '' || row.state === state)
  return { ...head, result_version: '1-1', items: rows.slice((page - 1) * 20, page * 20), total: rows.length, page, size: 20 }
}

export function csvBinDetail(bin: string): BinDetail {
  const row = ranked.find((item) => item.bin_id === bin)!
  return { ...head, ...row, points: csvTrend(bin).points, is_latest_period: true, my_request: null }
}
