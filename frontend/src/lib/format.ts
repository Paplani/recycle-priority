// 반올림과 시각 모양은 이 파일 하나에서만 정한다.

/**
 * 소수 글자를 십진수로 반올림한다(5부터 올림). 실수로 바꾸지 않는다.
 * 음수는 부호를 떼고 반올림한 뒤 다시 붙인다.
 */
export function roundDecimal(value: string, digits = 2): string {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value.trim())
  if (!match) throw new Error('십진수 글자가 아닙니다')
  const [, sign, whole = '0', fraction = ''] = match
  const kept = fraction.padEnd(digits, '0').slice(0, digits)
  let scaled = BigInt(whole + kept)
  if ((fraction[digits] ?? '0') >= '5') scaled += 1n
  const text = scaled.toString().padStart(digits + 1, '0')
  const body = digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`
  return sign === '-' && scaled !== 0n ? `-${body}` : body
}

/** 브라우저가 어느 시간대에 있든 한국시간 `YYYY-MM-DD HH:mm:ss` */
export function formatKst(epochMs: number): string {
  return new Date(epochMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')
}

/** 한국시간 `HH:mm:ss`(목록 제목 줄의 “(마지막 12:47:22)”, 2026-12-09 Q-206) */
export function formatKstTime(epochMs: number): string {
  return formatKst(epochMs).slice(11)
}

/** 두 십진수 글자를 견준다. a가 크면 1, 같으면 0, 작으면 -1. 실수로 바꾸지 않는다. */
export function compareDecimal(a: string, b: string): number {
  const digits = Math.max(...[a, b].map((text) => text.split('.')[1]?.length ?? 0))
  const [left, right] = [a, b].map((text) => BigInt(roundDecimal(text, digits).replace('.', '')))
  return left! > right! ? 1 : left! < right! ? -1 : 0
}

/** 둘째 자리까지 반올림하고, 끝에 붙은 0은 뺀다. 기준값에 쓴다(75.00 → 75). */
export function shortDecimal(value: string): string {
  return roundDecimal(value).replace(/\.?0+$/, '')
}

/**
 * “2026-11-28 13:00:00”을 날짜와 시각으로 나눈다. 좁은 표에서 두 줄로 보이게 한다(Q-175).
 * 사이에 빈칸이 없으면 나누지 않는다(null).
 */
export function splitDateTime(value: string): [string, string] | null {
  const at = value.indexOf(' ')
  if (at <= 0 || at === value.length - 1) return null
  return [value.slice(0, at), value.slice(at + 1)]
}
