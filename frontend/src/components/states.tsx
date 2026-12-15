// 네 가지 상태와 불러오기 오류 (설계 5.2절)
import type { UseQueryResult } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { isLoginRequired, isServerTrouble, toApiError, type ApiError } from '../api/errors.ts'
import { inquiryLine, MESSAGES, optionsFailedMessage, refreshFailedMessage } from '../api/messages.ts'
import { recheckMe } from '../auth/session.ts'
import { formatKst } from '../lib/format.ts'
import type { FailedOption } from '../lib/options.ts'
import { shownData } from '../lib/refresh.ts'

export function Loading() {
  return (
    <p className="state" role="status">
      불러오는 중
    </p>
  )
}

export function NoResult() {
  return <p className="state">{MESSAGES.NO_RESULT}</p>
}

export function NoRows() {
  return <p className="state">{MESSAGES.NO_ROWS}</p>
}

/**
 * 서버 오류(500) 문구 아래의 “문의 번호: (번호) (계속 안 되면 이 번호를 관리자에게 알려 주세요)” 줄(2026-12-09 Q-202).
 * 번호는 응답의 trace_id다. 이름은 응답 필드(trace_id)에 맞춰 그대로 둔다. 번호가 없으면 아무것도 보이지 않는다.
 */
export function TraceId({ error }: { error: ApiError }) {
  return error.traceId ? <span className="trace">{inquiryLine(error.traceId)}</span> : null
}

/**
 * 반영된 결과가 하나도 없음(대시보드·목록·기간 비교, 2026-12-09 Q-206).
 * “반영된 결과가 없습니다” 뒤에 “관리자가 결과를 반영하면 볼 수 있습니다.”와 “새로고침” 단추.
 */
export function NoResultYet({ onRefresh }: { onRefresh: () => void }) {
  return (
    <div className="state no-result-yet">
      <p>{MESSAGES.NO_RESULT}</p>
      <p>{MESSAGES.NO_RESULT_WAIT}</p>
      <button type="button" className="btn" onClick={onRefresh}>
        새로고침
      </button>
    </div>
  )
}

function ListLink({ to }: { to?: string }) {
  return to ? (
    <Link className="btn" to={to}>
      목록으로
    </Link>
  ) : null
}

/** 403. 메뉴를 다시 확인하는 동안 기다린다. 메뉴가 그대로면 그 대상만 못 보는 것이다(Q-108). */
function Forbidden({ error, listPath }: { error: ApiError; listPath?: string }) {
  const [checked, setChecked] = useState(false)
  useEffect(() => {
    let live = true
    const done = () => {
      if (live) setChecked(true)
    }
    recheckMe().then(done, done)
    return () => {
      live = false
    }
  }, [])
  if (!checked) return <Loading />
  return (
    <div className="state" role="alert">
      <p>{error.message}</p>
      <ListLink to={listPath} />
    </div>
  )
}

/** 불러오지 못한 것을 짧게 알린다. */
export function ShortLoadError({ error: raw, onRetry }: { error: unknown; onRetry: () => void }) {
  const error = toApiError(raw)
  if (isLoginRequired(error)) return null
  return (
    <div className="notice notice-warn" role="alert">
      <span>{error.message}</span>
      <TraceId error={error} />
      <button type="button" className="btn btn-small" onClick={onRetry}>
        다시 시도
      </button>
    </div>
  )
}

/**
 * 선택지 실패 알림의 문구(요구사항 6절, Q-180·2026-12-09 Q-206).
 * 모두 연결 끊김이면 “서버에 연결할 수 없습니다”. 그 밖에는 실패한 것에 따라 “구역 목록…”·“기간 목록…”·“기간·구역 목록…을 불러오지 못했습니다”.
 */
export function optionsErrorText(failed: FailedOption[]): string {
  const all = failed.map((item) => toApiError(item.error))
  if (all.length > 0 && all.every((error) => error.status === 0)) return all[0]!.message
  return optionsFailedMessage(
    failed.some((item) => item.which === 'periods'),
    failed.some((item) => item.which === 'zones'),
  )
}

/**
 * 본 조회는 됐는데 기간·구역 선택지만 불러오지 못했다(Q-180). 조건 칸 위에 보인다. 아래 목록은 그대로 둔다.
 * 둘 다 실패했으면 한 번만 알리고 문의 번호는 모두 보인다. 다시 시도는 실패한 것만 다시 부른다(onRetry).
 */
export function OptionsLoadError({ failed, onRetry }: { failed: FailedOption[]; onRetry: () => void }) {
  const all = failed.map((item) => toApiError(item.error))
  if (all.length === 0 || all.some(isLoginRequired)) return null
  return (
    <div className="notice notice-warn" role="alert">
      <span>{optionsErrorText(failed)}</span>
      {all.map((error, index) => (
        <TraceId key={index} error={error} />
      ))}
      <button type="button" className="btn btn-small" onClick={onRetry}>
        다시 시도
      </button>
    </div>
  )
}

/** 새로고침이 실패해 앞의 값을 보이고 있다는 알림(Q-65) */
export function RefreshFailed({ error, at, onRetry }: { error: unknown; at: number; onRetry: () => void }) {
  return (
    <div className="notice notice-warn" role="alert">
      <span>{refreshFailedMessage(formatKst(at))}</span>
      <TraceId error={toApiError(error)} />
      <button type="button" className="btn btn-small" onClick={onRetry}>
        다시 시도
      </button>
    </div>
  )
}

interface LoadErrorProps {
  error: unknown
  onRetry?: () => void
  /** 어떤 오류든 다시 시도 단추를 보인다. 다른 길이 없는 화면에서 쓴다. */
  alwaysRetry?: boolean
  /** 상세 화면이면 돌아갈 목록의 주소 */
  listPath?: string
}

export function LoadError({ error: raw, onRetry, alwaysRetry = false, listPath }: LoadErrorProps) {
  const error = toApiError(raw)
  if (isLoginRequired(error)) return null // 로그인 화면으로 가는 중
  if (error.code === 'FORBIDDEN' && !alwaysRetry) return <Forbidden error={error} listPath={listPath} />
  const canRetry = alwaysRetry || isServerTrouble(error)
  return (
    <div className="state" role="alert">
      <p>{error.message}</p>
      <TraceId error={error} />
      {canRetry && onRetry && (
        <button type="button" className="btn" onClick={onRetry}>
          다시 시도
        </button>
      )}
      {error.code === 'NOT_FOUND' && <ListLink to={listPath} />}
    </div>
  )
}

interface QueryViewProps<T> {
  query: UseQueryResult<T>
  isEmpty?: (data: T) => boolean
  listPath?: string
  /**
   * 처음 불러올 때 404면 부른다(관리자에게 공개된 대상, 요구사항 6절 459행 “목록 다시 조회”, 오류점검 R-4).
   * 주면 “목록으로” 단추 대신 이것이 목록으로 옮긴다. 수거함·구역 주소(506행)는 주지 않는다.
   */
  onNotFound?: (error: ApiError) => void
  children: (data: T) => ReactNode
}

export function hasNoResult(data: unknown): data is { result_state: 'NO_RESULT' } {
  return typeof data === 'object' && data !== null && 'result_state' in data && data.result_state === 'NO_RESULT'
}

/** 불러온 값을 네 가지 상태 가운데 하나로 보인다. 실패를 0이나 빈 목록으로 보이지 않는다. */
export function QueryView<T>({ query, isEmpty, listPath, onNotFound, children }: QueryViewProps<T>) {
  const { error } = query
  const retry = () => void query.refetch()
  // 같은 조건의 재조회가 서버 오류·연결 끊김으로 실패하면 앞의 값을 둔다(Q-178). 제목 줄도 같은 규칙(lib/refresh.ts)을 쓴다.
  const data = shownData(query)
  const gone = Boolean(onNotFound && error && data === undefined && toApiError(error).status === 404)
  useEffect(() => {
    if (gone && error) onNotFound?.(toApiError(error))
    // 같은 오류로는 한 번만 옮긴다(onNotFound는 그릴 때마다 새로 만들어져 넣지 않음).
  }, [gone, error])

  if (gone) return <Loading />
  if (error && data === undefined) return <LoadError error={error} onRetry={retry} listPath={listPath} />
  if (data === undefined) return <Loading />
  return (
    <>
      {error && <RefreshFailed error={error} at={query.dataUpdatedAt} onRetry={retry} />}
      {hasNoResult(data) ? <NoResult /> : isEmpty?.(data) ? <NoRows /> : children(data)}
    </>
  )
}
