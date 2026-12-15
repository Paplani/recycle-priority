// 저장할 때의 오류 (설계 5.2절). 쓴 글은 부르는 화면이 그대로 들고 있는다.
import { useId, type CSSProperties, type ReactNode } from 'react'
import { fieldMessage, isLoginRequired, otherMessages, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { isRequiredMessage, passwordAgainLine } from '../lib/password.ts'
import { TraceId } from './states.tsx'

interface FieldProps {
  label: string
  /** 서버가 주는 field 이름 */
  name: string
  error?: unknown
  /** 쓰는 법(사유 칸은 글자 수 조각을 함께 넣는다, ReasonHint) */
  hint?: ReactNode
  /** 화면에서 먼저 찾은 잘못. 아래가 밀려 단추를 놓치지 않게 쓰는 법의 자리에 보인다. */
  localError?: string
  /** 칸 상자에 더 붙일 class(예: 목록 조건 줄의 시작 시각 칸 너비) */
  className?: string
  /** 칸 상자에 더 붙일 모양(예: 목록 조건 줄의 구역 칸 최소 너비) */
  style?: CSSProperties
  /**
   * 입력 오류로 비운 비밀번호 칸이 아직 비어 있음(Q-204). 칸 아래 한 줄(2026-12-10 Q-219):
   * 틀린 칸은 도움말을 숨기고 그 칸의 문구와 “비밀번호를 다시 입력해 주세요”를 한 줄로(경고색),
   * 비워서 보낸 칸은 “필수 항목입니다”(경고색), 틀리지 않은 칸은 회색 글자·테두리로 “비밀번호를 다시 입력해 주세요”.
   */
  again?: boolean
  children: (props: {
    id: string
    name: string
    'aria-invalid': boolean
    'aria-describedby': string | undefined
  }) => ReactNode
}

/** 입력 칸 하나. 400이나 409의 field나 errors에 이 칸이 있으면 바로 아래에 문구를 보인다. */
export function Field({ label, name, error, hint: hintText, localError, className, style, again, children }: FieldProps) {
  const id = useId()
  const serverMessage = localError === undefined && error ? fieldMessage(toApiError(error), name) : undefined
  // 비운 비밀번호 칸이 틀린 칸이면 그 칸의 문구와 다시 입력 안내를 한 줄로(Q-219)
  const wrongAgain = again && serverMessage !== undefined && !isRequiredMessage(serverMessage)
  const message = localError ?? (wrongAgain && serverMessage !== undefined ? passwordAgainLine(serverMessage) : serverMessage)
  // 틀리지 않고 비우기만 한 칸: 회색 안내(Q-219)
  const greyAgain = again && message === undefined
  const hint = localError || wrongAgain ? undefined : hintText
  const describedBy = [hint && `${id}-hint`, message && `${id}-error`, greyAgain && `${id}-again`].filter(Boolean).join(' ')
  const classes = ['field', className, greyAgain && 'field-cleared'].filter(Boolean).join(' ')
  return (
    <div className={classes} style={style}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        name,
        'aria-invalid': message !== undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {hint && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {message && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {message}
        </p>
      )}
      {greyAgain && (
        <p className="field-again" id={`${id}-again`}>
          {MESSAGES.PASSWORD_AGAIN}
        </p>
      )}
    </div>
  )
}

interface SaveErrorProps {
  error: unknown
  /** 화면에 있는 칸의 이름. 이 칸의 오류는 칸 아래에 보이므로 여기서는 뺀다. */
  fields?: string[]
  /** 연결할 수 없을 때 사람이 눌러 다시 보낸다. */
  onRetry?: () => void
  /** 저장됐는지 모를 때 사람이 눌러 지금 상태를 다시 불러온다. */
  onReload?: () => void
  /** 409의 current를 사람이 읽을 글자로 바꾼다. 읽을 수 없으면 undefined */
  currentText?: (current: unknown) => string | undefined
  /**
   * “지금 상태 확인”도 실패함. 저장 경고와 단추를 그대로 두고 그 아래 한 줄 “지금 상태를 불러오지 못했습니다”(2026-12-09 Q-203).
   * 경고는 이 상자 하나만 보인다(새로고침 실패·연결 안 됨 알림을 따로 겹쳐 보이지 않는다).
   */
  reloadFailed?: boolean
}

export function SaveError({ error: raw, fields = [], onRetry, onReload, currentText, reloadFailed = false }: SaveErrorProps) {
  if (!raw) return null
  const error = toApiError(raw)
  if (isLoginRequired(error)) return null
  const messages = otherMessages(error, fields)
  const current =
    error.status === 409 && error.current !== undefined
      ? (currentText?.(error.current) ?? (typeof error.current === 'string' ? error.current : undefined))
      : undefined
  if (messages.length === 0 && current === undefined) return null
  return (
    <div className="notice notice-warn" role="alert">
      {messages.map((message) => (
        <span key={message}>{message}</span>
      ))}
      {current !== undefined && <span>지금 상태: {current}</span>}
      <TraceId error={error} />
      {error.code === 'NETWORK' && onRetry && (
        <button type="button" className="btn btn-small" onClick={onRetry}>
          다시 시도
        </button>
      )}
      {error.code === 'RESULT_UNKNOWN' && onReload && (
        <button type="button" className="btn btn-small" onClick={onReload}>
          지금 상태 확인
        </button>
      )}
      {error.code === 'RESULT_UNKNOWN' && onReload && reloadFailed && <span className="check-failed">{MESSAGES.CHECK_FAILED}</span>}
    </div>
  )
}
