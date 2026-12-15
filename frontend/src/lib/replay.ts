// 지난 자료 재생의 계산 (설계 3.6·4.9·5.3절, FR-32). 시각 t의 상태는 이 파일 한 곳에서만 정하고, 화면은 그 결과만 그린다.
// 시각은 모두 기준 시각(base)부터의 초로 다루고, 글자로 바꿀 때만 UTC로 계산한다(브라우저 시간대에 기대지 않음).
import type { BinState } from '../api/dashboard.ts'
import type { ReplayData, ReplayMeasurement } from '../api/replay.ts'
import { percentText, thresholdText } from './dashboard.ts'

const HOUR = 3_600
const DAY = 86_400

// ── 시각 글자 ──

/** `YYYY-MM-DD HH:mm:ss`이고 실제로 있는 날짜·시각이면 1970년부터의 초, 아니면 null */
export function parseTime(text: string): number | null {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(text)) return null
  const ms = Date.parse(`${text.replace(' ', 'T')}Z`)
  // 없는 날짜(2월 30일 등)를 다음 날로 넘겨 읽은 것은 글자가 달라진다.
  return Number.isNaN(ms) || timeText(ms / 1000) !== text ? null : ms / 1000
}

function timeText(epoch: number): string {
  return new Date(epoch * 1000).toISOString().slice(0, 19).replace('T', ' ')
}

/** 서버가 준 시각. 모양이 다르면 던진다(화면은 불러오지 못한 것으로 다룬다). */
function serverTime(text: string): number {
  const epoch = parseTime(text)
  if (epoch === null) throw new Error(`시각을 읽을 수 없습니다: ${text}`)
  return epoch
}

/** 칸 시각과 범위의 글자(`YYYY-MM-DD HH:mm`) */
export function minuteText(time: string): string {
  return time.slice(0, 16)
}

// ── 받은 자료 ──

interface ReplayBin {
  binId: string
  binName: string
  /** 경보 기준 글자(“80%”) */
  thresholdText: string
  /** 기준선의 자리(0~100). 그림에만 쓴다. */
  thresholdPct: number
  measurements: ReplayMeasurement[]
  collections: number[]
}

interface ReplayZone {
  zoneId: string
  zoneName: string
  bins: ReplayBin[]
}

interface ReplayGap {
  start: number
  end: number
  startText: string
  endText: string
}

export interface Replay {
  /** 기준 시각(1970년부터의 초). 아래의 초는 모두 이 시각부터 센다. */
  base: number
  /** 첫 칸의 시각(초) */
  start: number
  end: number
  startText: string
  endText: string
  /** 한 칸의 길이(초) */
  stepSeconds: number
  /** 끝 칸의 번호. 첫 칸은 0 */
  lastStep: number
  zones: ReplayZone[]
  gaps: ReplayGap[]
}

/** 0~100으로 자른 너비. 막대·기준선을 그리는 데만 쓰고, 상태는 서버가 준 초과 0/1로 정한다. */
function barWidth(value: string): number {
  return Math.min(100, Math.max(0, Number(value)))
}

export function buildReplay(data: ReplayData): Replay {
  const base = serverTime(data.base)
  const start = serverTime(data.range.start) - base
  const end = serverTime(data.range.end) - base
  const stepSeconds = data.step_minutes * 60
  return {
    base,
    start,
    end,
    startText: data.range.start,
    endText: data.range.end,
    stepSeconds,
    lastStep: Math.floor((end - start) / stepSeconds),
    zones: data.zones.map((zone) => ({
      zoneId: zone.zone_id,
      zoneName: zone.zone_name,
      bins: zone.bins.map((bin) => ({
        binId: bin.bin_id,
        binName: bin.bin_name,
        thresholdText: thresholdText(bin.threshold_pct),
        thresholdPct: barWidth(bin.threshold_pct),
        measurements: data.measurements[bin.bin_id] ?? [],
        collections: data.collections[bin.bin_id] ?? [],
      })),
    })),
    gaps: data.gaps.map((gap) => ({
      start: serverTime(gap.start) - base,
      end: serverTime(gap.end) - base,
      startText: gap.start,
      endText: gap.end,
    })),
  }
}

// ── 5분 칸 ──

function stepSecond(replay: Replay, step: number): number {
  return replay.start + step * replay.stepSeconds
}

/** 칸의 시각 글자 `YYYY-MM-DD HH:mm:ss`(주소에 쓰는 모양) */
export function stepTime(replay: Replay, step: number): string {
  return timeText(replay.base + stepSecond(replay, step))
}

/** 칸의 시각 글자 `YYYY-MM-DD HH:mm`(화면에 보이는 모양) */
export function stepLabel(replay: Replay, step: number): string {
  return minuteText(stepTime(replay, step))
}

/** 주소의 시각 글자(`?at`). 값이 비었으면(`?at=`) 시각이 없는 주소와 같다(Q-304). */
export function addressTime(search: string): string | null {
  return new URLSearchParams(search).get('at') || null
}

/** 주소의 시각(`?at`)으로 여는 칸. notice: 범위 밖(OUT_OF_RANGE, R-3), 읽을 수 없음(UNREADABLE, R-4) */
export interface Opened {
  step: number
  notice: 'OUT_OF_RANGE' | 'UNREADABLE' | null
}

/** 범위 밖은 끝 칸 뒤 5분 안도 포함한다(Q-286). 5분 칸이 아니면 문구 없이 앞 칸이다. */
export function openAt(replay: Replay, at: string | null): Opened {
  if (at === null) return { step: 0, notice: null }
  const epoch = parseTime(at)
  if (epoch === null) return { step: 0, notice: 'UNREADABLE' }
  const second = epoch - replay.base
  if (second < replay.start) return { step: 0, notice: 'OUT_OF_RANGE' }
  if (second > replay.end) return { step: replay.lastStep, notice: 'OUT_OF_RANGE' }
  return { step: Math.floor((second - replay.start) / replay.stepSeconds), notice: null }
}

// ── 시각 t의 상태 ──

/** UNMEASURED는 측정 전(t 전에 한 번도 재지 않음, Q-240) */
export type ReplayState = BinState | 'UNMEASURED'

/** 한 칸에서 한 수거함에 보일 값. 글자는 모두 화면에 그대로 쓴다. */
export interface ReplayCell {
  binId: string
  binName: string
  state: ReplayState
  /** 적재율 “87.80%”. 미확인·측정 전은 “–”(숫자 없음, Q-233·240·285) */
  fillText: string
  /** 적재율 막대의 너비(0~100). 미확인·측정 전은 null */
  fillPct: number | null
  thresholdText: string
  thresholdPct: number
  /** 마지막으로 잰 시각 `YYYY-MM-DD HH:mm:ss`. 미확인은 수거 전 마지막 측정(Q-285), 측정 전은 “–” */
  measuredText: string
  /** “n시간 전 측정” 등. 측정 전은 “–” */
  agoText: string
  /** 마지막 수거 시각 `YYYY-MM-DD HH:mm:ss`. 없으면 “수거 기록 없음”(Q-275) */
  collectedText: string
  /** 미확인 칸에 적는 “수거 HH:mm”(Q-233). 다른 상태는 null */
  collectedShort: string | null
}

export interface ReplayCounts {
  over: number
  normal: number
  unknown: number
  unmeasured: number
}

export interface ReplayZoneView {
  zoneId: string
  zoneName: string
  counts: ReplayCounts
  cells: ReplayCell[]
}

/** 한 칸에 보일 모든 값 */
export interface ReplayView {
  counts: ReplayCounts
  zones: ReplayZoneView[]
  /** 이 칸에 보일 빈 구간 안내 */
  gaps: string[]
}

/** 시각 t보다 앞선(미만) 것의 수. 시각의 차례로 놓인 배열에서 이분 탐색으로 찾는다. */
function countBefore<T>(items: T[], second: (item: T) => number, t: number): number {
  let low = 0
  let high = items.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (second(items[middle]!) < t) low = middle + 1
    else high = middle
  }
  return low
}

/** 지난 시간(Q-241·Q-274). 끝수는 버린다. */
export function agoText(seconds: number): string {
  if (seconds < HOUR) return '1시간 안에 측정'
  if (seconds < DAY) return `${Math.floor(seconds / HOUR)}시간 전 측정`
  return `${Math.floor(seconds / DAY)}일 전 측정`
}

/** 시각 t의 칸에는 t 미만의 측정·수거만 쓴다(Q-237). */
function cellAt(replay: Replay, bin: ReplayBin, t: number): ReplayCell {
  const measured = bin.measurements[countBefore(bin.measurements, (item) => item[0], t) - 1]
  const collected = bin.collections[countBefore(bin.collections, (item) => item, t) - 1]
  const collectedText = collected === undefined ? '수거 기록 없음' : timeText(replay.base + collected)
  const cell: ReplayCell = {
    binId: bin.binId,
    binName: bin.binName,
    state: 'UNMEASURED',
    fillText: percentText(null),
    fillPct: null,
    thresholdText: bin.thresholdText,
    thresholdPct: bin.thresholdPct,
    measuredText: '–',
    agoText: '–',
    collectedText,
    collectedShort: null,
  }
  if (!measured) return cell // 수거 기록이 있어도 측정 전(Q-279)
  const [second, fill, over] = measured
  cell.measuredText = timeText(replay.base + second)
  cell.agoText = agoText(t - second)
  if (collected !== undefined && second <= collected) {
    // 수거 뒤 아직 재지 않음. 수거와 같은 초에 잰 값도 쓰지 않는다(1.2절).
    cell.state = 'UNKNOWN'
    cell.collectedShort = `수거 ${collectedText.slice(11, 16)}`
    return cell
  }
  cell.state = over === 1 ? 'OVER' : 'NORMAL'
  cell.fillText = percentText(fill)
  cell.fillPct = barWidth(fill)
  return cell
}

const COUNT_OF = { OVER: 'over', NORMAL: 'normal', UNKNOWN: 'unknown', UNMEASURED: 'unmeasured' } as const

function noCounts(): ReplayCounts {
  return { over: 0, normal: 0, unknown: 0, unmeasured: 0 }
}

/**
 * 빈 구간 안내를 보일지(Q-293): 시작 < t ≤ 끝. 범위 처음에서 시작하는 구간은 첫 칸부터(Q-298).
 * 범위 앞에서 시작해 범위 처음에 끝나는 구간은 이 규칙으로 첫 칸에만 보인다(Q-302).
 */
function inGap(replay: Replay, gap: ReplayGap, t: number): boolean {
  return (gap.start === replay.start ? gap.start <= t : gap.start < t) && t <= gap.end
}

export function viewAt(replay: Replay, step: number): ReplayView {
  const t = stepSecond(replay, step)
  const counts = noCounts()
  const zones = replay.zones.map((zone) => {
    const zoneCounts = noCounts()
    const cells = zone.bins.map((bin) => {
      const cell = cellAt(replay, bin, t)
      zoneCounts[COUNT_OF[cell.state]] += 1
      counts[COUNT_OF[cell.state]] += 1
      return cell
    })
    return { zoneId: zone.zoneId, zoneName: zone.zoneName, counts: zoneCounts, cells }
  })
  const gaps = replay.gaps
    .filter((gap) => inGap(replay, gap, t))
    .map((gap) => `이 구간은 측정·수거 자료가 없습니다(${gap.startText} ~ ${gap.endText})`)
  return { counts, zones, gaps }
}

// ── 재생 ──

/** 속도 네 단계(Q-235). perSecond는 실제 1초에 나아가는 초 */
export const SPEEDS = [
  { name: '1초에 5분', perSecond: 300 },
  { name: '1초에 1시간', perSecond: 3_600 },
  { name: '1초에 6시간', perSecond: 21_600 },
  { name: '1초에 1일', perSecond: 86_400 },
] as const

export type Speed = (typeof SPEEDS)[number]['perSecond']
/** 처음 속도(FR-32) */
export const FIRST_SPEED: Speed = 3_600

/** 한 그림에서 쓰는 실제 시간의 최대(밀리초). 탭이 숨었다 돌아와도 크게 건너뛰지 않는다. */
const MAX_FRAME_MS = 250
/** 재생 중 주소를 고치는 가장 짧은 사이(밀리초) */
const ADDRESS_EVERY_MS = 1_000

/** 재생하는 동안의 값. 그림을 그릴 때마다 nextFrame이 다음 것을 준다. */
export interface Playback {
  /** 첫 칸부터 나아간 초. 칸 안의 남은 시간까지 담아 느린 속도에서도 밀리지 않는다. */
  position: number
  /** 앞 그림의 시각(밀리초). 아직 그리지 않았으면 null */
  frameAt: number | null
  /** 마지막으로 주소를 고친 시각(밀리초) */
  addressAt: number
}

export interface PlaybackFrame {
  playback: Playback
  step: number
  /** 끝 칸에 닿음 */
  ended: boolean
  /** 주소를 고칠 때가 됨(1초에 한 번까지) */
  writes: boolean
}

/** 그 칸에서 재생을 시작한다. 끝 칸이면 첫 칸부터(Q-296). */
export function startPlayback(replay: Replay, step: number): Playback {
  return { position: step >= replay.lastStep ? 0 : step * replay.stepSeconds, frameAt: null, addressAt: 0 }
}

export function nextFrame(replay: Replay, playback: Playback, now: number, speed: Speed): PlaybackFrame {
  const first = playback.frameAt === null
  const spent = playback.frameAt === null ? 0 : Math.min(MAX_FRAME_MS, Math.max(0, now - playback.frameAt))
  const last = replay.lastStep * replay.stepSeconds
  const position = Math.min(last, playback.position + (spent * speed) / 1000)
  const ended = position >= last
  const writes = !first && now - playback.addressAt >= ADDRESS_EVERY_MS
  return {
    playback: { position, frameAt: now, addressAt: first || writes ? now : playback.addressAt },
    step: Math.floor(position / replay.stepSeconds),
    ended,
    writes,
  }
}
