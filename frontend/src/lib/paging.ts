// 주소의 쪽 번호가 틀리거나 마지막 쪽을 넘을 때 (설계 5.2절 “조건은 주소에 남긴다”, 2026-12-09 Q-206 오류점검 R-34·R-35).
// 문구 없이 고친 주소로 바꾼다(뒤로 가기에 틀린 주소가 남지 않게 replace).
import { useEffect } from 'react'
import { useNavigate } from 'react-router'

/** 서버가 받는 쪽 번호의 위 끝으로 둔 값. 이보다 크면 이 쪽으로 물어 마지막 쪽을 안다. */
const MAX_PAGE = 999_999

/**
 * 주소의 쪽 번호. 1 이상의 정수가 아니면(빈칸, 0, 음수, 글자, 소수) 1쪽(빈 글자)이다.
 * 너무 큰 수는 MAX_PAGE로 줄여 물은 뒤 pageBeyond가 마지막 쪽으로 옮긴다.
 */
export function fixedPage(page: string): string {
  if (!/^[1-9]\d*$/.test(page)) return ''
  if (page.length > String(MAX_PAGE).length || Number(page) > MAX_PAGE) return String(MAX_PAGE)
  return page === '1' ? '' : page
}

/** 마지막 쪽(건수가 0이면 1쪽) */
export function lastPage(answer: { total: number; size: number }): number {
  return Math.max(1, Math.ceil(answer.total / Math.max(1, answer.size)))
}

/** 물은 쪽이 마지막 쪽보다 크면 옮겨 갈 마지막 쪽. 아니면 null */
export function pageBeyond(page: string, answer: { total: number; size: number }): number | null {
  const asked = page === '' ? 1 : Number(page)
  const last = lastPage(answer)
  return Number.isFinite(asked) && asked > last ? last : null
}

/** 고친 주소(fixed)가 지금 주소와 다르면 문구 없이 바꾼다. fixed가 null이면 그대로 둔다. */
export function useFixedAddress(current: string, fixed: string | null): void {
  const navigate = useNavigate()
  useEffect(() => {
    if (fixed !== null && fixed !== current) void navigate(fixed, { replace: true, preventScrollReset: true })
  }, [current, fixed])
}
