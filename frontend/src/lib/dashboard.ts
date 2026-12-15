// 대시보드의 규칙 (요구사항 1.2절, 설계 3.6·5.3절). 숫자는 서버가 센 것을 그대로 쓴다.
import type { BinRow, DashboardData, DiffBlank, PrevDay, TrendData, ZoneRepeat } from '../api/dashboard.ts'
import { fieldMessage, type ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { compareDecimal, roundDecimal, shortDecimal } from './format.ts'

/** 초과 비율. 유효 관측이 0건이면 셀 수 없다. 0%와 다르다. */
export function rateText(rate: string | null): string {
  return rate === null ? '계산 불가' : `${roundDecimal(rate)}%`
}

export function percentText(value: string | null): string {
  return value === null ? '–' : `${roundDecimal(value)}%`
}

export function thresholdText(value: string | null): string {
  return value === null ? '–' : `${shortDecimal(value)}%`
}

export function overByText(value: string | null): string {
  if (value === null) return '–'
  const text = roundDecimal(value)
  return compareDecimal(value, '0') > 0 ? `+${text}` : text
}

/** 하루가 지났을 때만 보인다(Q-33). */
export function daysAgoText(days: number | null): string | null {
  return days !== null && days >= 1 ? `${days}일 전 측정` : null
}

/** “현재 초과” 옆에 붙이는 기준 시각(Q-34). 2026-11-28 12:00:00 → 11/28 12:00 */
export function baseTimeText(end: string): string {
  return `${Number(end.slice(5, 7))}/${end.slice(8, 10)} ${end.slice(11, 16)}`
}

export function hourText(hourStart: string): string {
  return hourStart.slice(11, 13)
}

/**
 * 추이에 보일 수거함. 고른 것이 지금 조건에 없으면 서버가 정한 처음 보이는 수거함(`default_bin_id`, Q-200):
 * 이 기간에 잰 값이 있는 수거함 중 수거 순서가 가장 앞. 그런 수거함이 없으면 수거 순서 1위.
 */
export function pickBin(data: DashboardData, chosen: string): string | null {
  return data.bins.some((bin) => bin.bin_id === chosen) ? chosen : data.default_bin_id
}

/** 조건에 맞는 줄이 하나도 없는지. 세어 보니 0인 것과 다르다. */
export function hasNoRows(data: DashboardData): boolean {
  return data.states.total === 0 && data.zones.length === 0 && data.bins.length === 0
}

const DIFF_BLANK: Record<DiffBlank, string> = {
  NO_PREV_PERIOD: MESSAGES.NO_PREV_DAY,
  NO_PREV_ZONE: MESSAGES.NO_PREV_DAY,
  BASE_ZERO: MESSAGES.NO_DIFF_BASE,
  PREV_ZERO: MESSAGES.NO_DIFF_PREV,
  BOTH_ZERO: MESSAGES.NO_DIFF_BOTH,
}

/** 차이 자리에 차이 대신 보일 글(설계 4.9절 표). 앞서는 차례는 서버가 정해 하나만 준다. 차이를 냈으면 null. */
export function diffBlankText(code: DiffBlank | null): string | null {
  return code === null ? null : DIFF_BLANK[code]
}

/** 초과 건수 카드의 “유효 관측 5건 · 전날 343건”. 전날 건수를 모르면 앞부분만(Q-284). */
export function prevCountText(count: number, prev: PrevDay): string {
  const now = `유효 관측 ${count}건`
  return prev.measurement_count === null ? now : `${now} · 전날 ${prev.measurement_count}건`
}

/**
 * 반복 초과의 까닭 글(Q-271·283): “최근 3일 같은 시각 중 2기간 10% 이상(11/28 11.11%, 11/29 12.50%)”.
 * 반복 초과가 아니면 null. 10% 이상인 기간이 하나 있어도(NOT_REPEAT) 반복 초과가 아니므로 state로만 본다.
 */
export function repeatReason(repeat: ZoneRepeat | null): string | null {
  if (repeat?.state !== 'REPEAT') return null
  const parts = repeat.periods.map(({ start, rate }) => `${start.slice(5, 7)}/${start.slice(8, 10)} ${rate}%`)
  return `최근 3일 같은 시각 중 ${parts.length}기간 10% 이상(${parts.join(', ')})`
}

/** 구역 상세에서 반복 초과를 판정하지 못한 까닭(Q-270). 판정했거나 전체 구역(null)이면 null. */
export function repeatUnknownText(repeat: ZoneRepeat | null): string | null {
  if (repeat?.state === 'FEW_PERIODS') return MESSAGES.REPEAT_FEW_PERIODS
  if (repeat?.state === 'FEW_OBS') return MESSAGES.REPEAT_FEW_OBS
  return null
}

export interface TrendDot {
  hourStart: string
  /** 점의 높이. 빈 시간은 null이라 선이 끊긴다(Q-11). */
  height: number | null
  text: string
  over: boolean
  /** 글자를 점 아래에 쓸지. 옆 점의 글자와 겹치지 않게 번갈아 쓴다. */
  below: boolean
}

export function trendDots(data: TrendData): TrendDot[] {
  const dots = data.points.map((point) => {
    const average = point.avg_fill_pct
    const height = average === null ? null : Number(average)
    return {
      hourStart: point.hour_start,
      height,
      text: average === null ? '' : roundDecimal(average),
      over: average !== null && data.threshold_pct !== null && compareDecimal(average, data.threshold_pct) > 0,
      below: false,
    }
  })
  // 기준선을 모를 때의 자리. 높이를 그대로 y로 써도 된다(기준선이 없으면 y는 보지 않음).
  const sides = labelSides(
    dots.map((dot) => ({ y: dot.height, roomBelow: hasRoomBelow(dot.height) })),
    null,
  )
  return dots.map((dot, index) => ({ ...dot, below: sides[index]! }))
}

/** 점이 바닥(0%)에 가까워 아래에 글자를 쓸 자리가 없으면 false */
export function hasRoomBelow(height: number | null): boolean {
  return height !== null && height >= 12
}

/**
 * 값 글자(굵은 12px)가 점 위·아래 어디에 놓이는지(px, 위가 작음). 위는 바탕선 점-11, 아래는 점+20(TrendCard).
 * 기준선(1.5px)이 글자 높이에 걸치는 범위를 2px 넉넉히 잡았다.
 */
const LABEL_BAND = { above: [-23, -8], below: [8, 23] } as const

/** 값 글자가 놓이는 y(글자 바닥선). TrendCard의 ValueText와 같은 수(위는 점-11, 아래는 점+20). */
export function labelY(dotY: number, below: boolean): number {
  return below ? dotY + 20 : dotY - 11
}

/** 두 값 글자가 위아래로 이보다 가까우면 겹친다고 본다(LABEL_BAND의 높이). */
const LABEL_HEIGHT = LABEL_BAND.above[1] - LABEL_BAND.above[0]

/** 값 글자 폭을 모를 때 쓰는 폭(px). “100.00”(굵은 12px)보다 조금 넓다. */
const LABEL_WIDTH = 44

/** 굵은 12px 값 글자(숫자와 점)의 대략 폭(px). 글자 상자가 꺾은선에 걸리는지 볼 때 쓴다. */
export function labelWidth(text: string): number {
  return text.length * 7 + 2
}

/** 글자 자리 비용 [글자끼리 겹침, 선(기준선·꺾은선 선분)과 겹친 수]. 앞 것을 먼저 줄인다. */
type SideCost = readonly [number, number]

/**
 * 고른 자리(preferred)와 반대쪽 가운데 비용이 작은 쪽. 같으면 고른 자리.
 * 아래 자리가 없는 점(roomBelow=false)에서 위를 골랐으면 그대로(바닥 밑으로 쓰지 않음).
 */
function cheaperSide(preferred: boolean, roomBelow: boolean, cost: (below: boolean) => SideCost): boolean {
  if (!preferred && !roomBelow) return preferred
  const [keepA, keepB] = cost(preferred)
  const [flipA, flipB] = cost(!preferred)
  return flipA < keepA || (flipA === keepA && flipB < keepB) ? !preferred : preferred
}

/** 경보 기준선(가로선)이 그 자리의 글자 높이를 지나가는지 */
function lineCrosses(dotY: number, below: boolean, lineY: number | null): boolean {
  if (lineY === null) return false
  const [from, to] = LABEL_BAND[below ? 'below' : 'above']
  return lineY > dotY + from && lineY < dotY + to
}

/**
 * 값 글자를 점 아래에 쓸지. 경보 기준선이 글자를 지나가면 반대쪽에 쓴다(화면 QA M-27, 원문 211행 “읽기 쉬운”).
 * below: 옆 점의 글자와 엇갈리게 고른 자리. lineY: 기준선의 y(px), 없으면 null.
 * roomBelow: 점이 바닥에 가까워 아래에 쓸 자리가 없으면 false. 반대쪽도 걸리면 고른 자리 그대로.
 * beside: 바로 앞 점 글자의 y(px, labelY). 글자끼리 겹치지 않는 것을 선과 겹치지 않는 것보다 앞에 둔다
 * (글자끼리 겹침이 선과 겹침보다 읽기 어렵다. 화면 QA 재확인 지적 1). 꺾은선까지 보는 것은 labelSides.
 */
export function labelBelow(
  dotY: number,
  below: boolean,
  lineY: number | null,
  roomBelow: boolean,
  beside?: number,
): boolean {
  return cheaperSide(below, roomBelow, (side) => [
    beside !== undefined && Math.abs(labelY(dotY, side) - beside) < LABEL_HEIGHT ? 1 : 0,
    lineCrosses(dotY, side, lineY) ? 1 : 0,
  ])
}

/**
 * 값 글자를 놓을 점 하나. y: 점의 y(px, 위가 작음), 점이 없으면(빈 시간) null.
 * x: 점의 x(px). 있으면 꺾은선 선분이 글자를 지나는지와 옆 글자와 가로로 겹치는지 실제로 보고,
 * 없으면 선분은 보지 않고 옆 글자는 늘 가로로 겹친다고 본다(390에서 점 간격 약 22.5px).
 * width: 글자 폭(px, labelWidth). 없으면 LABEL_WIDTH.
 */
export interface LabelSpot {
  y: number | null
  roomBelow: boolean
  x?: number
  width?: number
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/** 선분이 상자 안을 지나는지(끝이 닿기만 하는 것은 빼고). Liang–Barsky 자르기. */
export function segmentCrossesBox(x1: number, y1: number, x2: number, y2: number, box: Box): boolean {
  const dx = x2 - x1
  const dy = y2 - y1
  let enter = 0
  let leave = 1
  for (const [p, q] of [
    [-dx, x1 - box.left],
    [dx, box.right - x1],
    [-dy, y1 - box.top],
    [dy, box.bottom - y1],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false
      continue
    }
    const t = q / p
    if (p < 0) {
      if (t > leave) return false
      if (t > enter) enter = t
    } else {
      if (t < enter) return false
      if (t < leave) leave = t
    }
  }
  return enter < leave
}

/**
 * 값 글자 하나의 자리. dx: 점에서 글자 가운데까지의 가로 거리(px), dy: 점에서 글자 바닥선까지의 세로 거리(px).
 * below: 글자가 점 아래인지(옆 점과 엇갈리게 쓸 때 본다. 점 옆에 쓴 글자는 false).
 */
export interface LabelPlace {
  below: boolean
  dx: number
  dy: number
}

/** 글자를 옆으로 비킬 때 점 가운데에서 글자 가까운 끝까지(px). 점(반지름 5, 삼각형 7)과 2px쯤 띈다. */
const SHIFT_GAP = 3
/** 점 옆(같은 높이)에 쓸 때 점 가운데에서 글자 가까운 끝까지(px)와 바닥선(px). 글자 높이가 점 가운데에 오게 한다. */
const BESIDE_GAP = 9
const BESIDE_DY = 4
/** 점 하나가 차지하는 반 폭·반 높이(px). 삼각형(위 7, 아래 5)과 흰 테두리를 넉넉히 잡았다. */
const DOT_HALF = 6

/**
 * 비킨 글자를 둘 수 있는 범위(px). left·right: 차트 그림의 왼쪽(세로축 글자 오른쪽)과 오른쪽 끝.
 * bottom: 0%의 y(가로축 글자 바로 위). 있으면 점 옆 자리는 글자가 이 위에 들 때만 쓴다(없으면 roomBelow일 때만).
 */
export interface LabelBounds {
  left: number
  right: number
  bottom?: number
}

/**
 * 모든 점의 글자 자리를 한 번에 정한다(화면 QA M-27, 재확인 지적 1·화면-4, 재확인2 P1).
 * 점을 차례로 보며 앞 점 글자의 **최종** 자리를 보고 엇갈린 자리를 먼저 고른다
 * (앞이 위면 아래, 아래면 위, 앞 점이 없으면 위. 아래 자리가 없으면 위).
 * 후보는 그 자리 → 반대쪽 → (점의 x를 알 때만) 위·아래에서 왼쪽·오른쪽으로 비킨 자리 → 점의 오른쪽·왼쪽 옆.
 * 피할 순서: 글자끼리 겹침 > 기준선 반대쪽 > 선(기준선·꺾은선 선분)과 다른 점에 겹친 수. 같으면 앞 후보.
 * 기준선 반대쪽: 글자 상자의 가운데가 점과 기준선의 다른 쪽(기준 이하 값의 글자가 선 위, 넘은 값의 글자가 선 아래.
 * 점이 선 위에 딱 있으면 기준 이하로 봄). 기준선 가까운 점의 글자가 다른 쪽 값처럼 읽히지 않게 한다(재확인2 화면-3).
 * 그래서 보통 산(양옆이 낮음)은 위, 골(양옆이 높음)은 아래가 되고, 위·아래가 모두 선에 걸릴 때만 옆으로 비킨다.
 * 빈 시간에서는 엇갈림이 처음부터 다시 시작한다.
 * bounds: 비킨 자리와 옆 자리가 이 범위를 벗어나면 쓰지 않는다(위·아래 가운데 자리는 늘 쓸 수 있음).
 * 바닥에 가까워 아래 자리가 없는 점(roomBelow=false)도 글자가 0% 선 위에 들면 점 옆에 쓸 수 있다.
 */
export function labelPlaces(spots: readonly LabelSpot[], lineY: number | null, bounds?: LabelBounds): LabelPlace[] {
  // 그려진 선분: 이웃한 두 점이 모두 있을 때만(빈 시간은 선을 잇지 않음)
  const segments: [number, number, number, number][] = []
  spots.forEach((spot, at) => {
    const before = spots[at - 1]
    if (before && before.y !== null && before.x !== undefined && spot.y !== null && spot.x !== undefined) {
      segments.push([before.x, before.y, spot.x, spot.y])
    }
  })
  const dotBoxes: (Box & { at: number })[] = []
  spots.forEach((spot, at) => {
    if (spot.y !== null && spot.x !== undefined) {
      dotBoxes.push({ at, left: spot.x - DOT_HALF, right: spot.x + DOT_HALF, top: spot.y - DOT_HALF - 1, bottom: spot.y + DOT_HALF })
    }
  })
  // 이미 놓은 글자 상자(x를 알 때). x를 모르면 바로 앞 글자의 높이만 본다(옆 글자와 늘 가로로 겹친다고 봄).
  const placed: Box[] = []
  let previous: { below: boolean; baseline: number } | undefined
  return spots.map((spot, at) => {
    if (spot.y === null) {
      previous = undefined
      return { below: false, dx: 0, dy: labelY(0, false) }
    }
    const { y, x } = spot
    const width = spot.width ?? LABEL_WIDTH
    const chosen = previous !== undefined && !previous.below && spot.roomBelow
    const candidates: LabelPlace[] = [{ below: chosen, dx: 0, dy: labelY(0, chosen) }]
    if (spot.roomBelow) candidates.push({ below: !chosen, dx: 0, dy: labelY(0, !chosen) })
    if (x !== undefined) {
      const shift = width / 2 + SHIFT_GAP
      for (const below of spot.roomBelow ? [chosen, !chosen] : [false]) {
        for (const dx of [-shift, shift]) candidates.push({ below, dx, dy: labelY(0, below) })
      }
      if (spot.roomBelow || (bounds?.bottom !== undefined && y + BESIDE_DY + 3 <= bounds.bottom)) {
        const beside = width / 2 + BESIDE_GAP
        for (const dx of [beside, -beside]) candidates.push({ below: false, dx, dy: BESIDE_DY })
      }
    }
    // 글자 상자: 바닥선 12px 위부터 3px 아래까지(LABEL_BAND와 같은 높이)
    const boxOf = (place: LabelPlace): Box => {
      const center = (x ?? 0) + place.dx
      return { left: center - width / 2, right: center + width / 2, top: y + place.dy - 12, bottom: y + place.dy + 3 }
    }
    const fits = (place: LabelPlace) => {
      if (place.dx === 0 || !bounds) return true
      const box = boxOf(place)
      return box.left >= bounds.left && box.right <= bounds.right
    }
    const cost = (place: LabelPlace): PlaceCost => {
      const box = boxOf(place)
      let texts = 0
      if (x === undefined) {
        if (previous && Math.abs(y + place.dy - previous.baseline) < LABEL_HEIGHT) texts = 1
      } else {
        texts = placed.filter((other) => overlaps(box, other)).length
      }
      // 기준선이 글자 높이(위아래 2px 넉넉히, LABEL_BAND)를 지나가거나 그 끝에 닿는지(굵기 1.5px)
      const line = lineY !== null && lineY > box.top - 1 && lineY < box.bottom + 1 ? 1 : 0
      const crossing = x === undefined ? 0 : segments.filter(([x1, y1, x2, y2]) => segmentCrossesBox(x1, y1, x2, y2, box)).length
      const dots = x === undefined ? 0 : dotBoxes.filter((dot) => dot.at !== at && overlaps(box, dot)).length
      const middle = (box.top + box.bottom) / 2
      const side = lineY !== null && y < lineY !== middle < lineY ? 1 : 0
      return [texts, side, line + crossing + dots]
    }
    let best = candidates[0]!
    let bestCost = cost(best)
    for (const place of candidates.slice(1)) {
      if (!fits(place)) continue
      const next = cost(place)
      if (cheaper(next, bestCost)) {
        best = place
        bestCost = next
      }
    }
    if (x !== undefined) placed.push(boxOf(best))
    previous = { below: best.below, baseline: y + best.dy }
    return best
  })
}

/** labelPlaces의 자리 비용 [글자끼리 겹침, 기준선 반대쪽, 선(기준선·꺾은선 선분)과 다른 점에 겹친 수]. 앞 것을 먼저 줄인다. */
type PlaceCost = readonly [number, number, number]

function cheaper(a: PlaceCost, b: PlaceCost): boolean {
  for (let at = 0; at < a.length; at += 1) {
    if (a[at]! !== b[at]!) return a[at]! < b[at]!
  }
  return false
}

/** 두 상자가 겹치는지(변이 닿기만 하는 것은 빼고) */
function overlaps(a: Box, b: Box): boolean {
  return Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)
}

/** 모든 점의 글자를 아래에 쓸지(labelPlaces의 below). 점의 x가 없으면 위·아래 가운데 자리만 본다. */
export function labelSides(spots: readonly LabelSpot[], lineY: number | null): boolean[] {
  return labelPlaces(spots, lineY).map((place) => place.below)
}

function withQuery(path: string, query: Record<string, string>): string {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== ''))
  return `${path}?${params}`
}

// 누르면 가는 곳. 보던 조건을 그대로 넘긴다(설계 5.2절).
export function binsPath(period: string, zone: string, state: BinRow['state'] | '' = ''): string {
  return withQuery('/bins', { period, zone, state })
}

export function binPath(period: string, bin: string): string {
  return withQuery(`/bins/${encodeURIComponent(bin)}`, { period })
}

export function zonePath(period: string, zone: string): string {
  return withQuery(`/zones/${encodeURIComponent(zone || 'all')}`, { period })
}

/**
 * 대시보드를 연 뒤 더 새로운 기간이 반영됐으면 그 기간(Q-140). 화면은 바꾸지 않고 알리기만 한다.
 * known: 화면을 열 때(또는 가장 새 기간을 본 때) 알던 가장 새 기간. newest: 지금 받은 기간 목록의 첫째.
 */
export function newerPeriod(known: string | undefined, newest: string | undefined, showing: string): string | null {
  if (known === undefined || newest === undefined) return null
  return newest > known && newest > showing ? newest : null
}

/** 고른 것 하나(구역이나 수거함)와 그것을 고른 기간 */
export interface Choice {
  period: string
  id: string
}

/**
 * 기간을 바꿨더니 앞 기간에서 고른 구역이나 수거함이 그 기간에 없는지(Q-147). 그러면 화면이 전체로 돌린다.
 * okAt: 그것이 있다고 안 기간. listed: 지금 기간의 목록(아직 모르면 undefined). rejected: 서버가 그 칸을 400으로 거절함.
 * 기간을 바꾸지 않았으면 돌리지 않는다(주소에 잘못 쓴 구역은 지금처럼 칸에 오류를 보인다).
 */
export function goneAfterPeriodChange(
  chosen: Choice,
  okAt: Choice | undefined,
  listed: string[] | undefined,
  rejected = false,
): boolean {
  if (chosen.id === '' || okAt === undefined || okAt.id !== chosen.id || okAt.period === chosen.period) return false
  return (listed !== undefined && !listed.includes(chosen.id)) || rejected
}

/** 서버가 이 조회 칸을 400으로 거절했는지 */
export function rejectsField(error: ApiError | null, field: string): boolean {
  return error?.status === 400 && fieldMessage(error, field) !== undefined
}
