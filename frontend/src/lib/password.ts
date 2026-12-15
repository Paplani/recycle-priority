// 비밀번호 칸의 규칙 (요구사항 6절)
import type { ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'

/** 다 쓴 비밀번호의 길이를 본다. 아직 비었으면 보지 않는다. 이모지도 한 글자로 센다. */
export function passwordLengthMessage(value: string): string | undefined {
  const length = [...value].length
  return length === 0 || (length >= 12 && length <= 128) ? undefined : MESSAGES.PASSWORD_LENGTH
}

/**
 * 실패한 뒤 비밀번호 칸을 비울지. 서버의 답을 못 받았으면 쓴 글을 모두 남긴다.
 * 403(권한 없음 등)은 쓴 글을 지우지 않는다: 회원 등록 권한을 거둔 뒤 “등록”의 403에서도 비밀번호 칸을 남긴다(설계 5.2절 “그 밖의 403”, 재점검 E2-11).
 */
export const clearsPassword = {
  login: (error: ApiError) => error.status >= 500,
  signup: (error: ApiError) => error.status > 0 && error.status !== 403,
  change: (error: ApiError) => error.status === 400 || error.status >= 500,
  /** 관리자가 회원의 새 비밀번호를 정함. 서버가 답했으면 실패를 받은 것이므로 비운다. 답을 못 받았거나 403이면 남긴다(가입과 같게). */
  issue: (error: ApiError) => error.status > 0 && error.status !== 403,
}

// 비운 비밀번호 칸의 문구 가운데 다시 입력 안내를 붙이지 않고 그대로 보일 것(2026-12-10 Q-219):
// 비워서 보낸 칸(“필수 항목입니다”), 답을 못 받은 뒤 다시 보낸 경우의 문구(Q-216 문구만)
const SHOWN_AS_IS: readonly string[] = [
  MESSAGES.REQUIRED,
  MESSAGES.PASSWORD_MISMATCH_AFTER_UNKNOWN,
  MESSAGES.SIGNUP_DUPLICATE_AFTER_UNKNOWN,
]
// 서버 문구를 비운 칸에서는 다른 글로 보인다(확인값이 다름: “확인값이 달랐습니다”, Q-219)
const SHOWN_AS: Record<string, string> = { '확인값이 다릅니다': MESSAGES.PASSWORD_CONFIRM_WAS }

/** 입력 오류로 비운 비밀번호 칸의 서버 문구가 “필수 항목입니다”(비워서 보낸 칸)인지(Q-219). 도움말을 숨기지 않는다. */
export function isRequiredMessage(message: string): boolean {
  return message === MESSAGES.REQUIRED
}

/**
 * 입력 오류로 비운 비밀번호 칸이 틀린 칸이면 그 칸 아래 한 줄(2026-12-10 Q-219).
 * 그 칸의 문구와 “비밀번호를 다시 입력해 주세요”를 한 줄로: “확인값이 달랐습니다. 비밀번호를 다시 입력해 주세요”,
 * “비밀번호는 12~128자로 입력하세요. 비밀번호를 다시 입력해 주세요”, “현재 비밀번호가 맞지 않습니다. 비밀번호를 다시 입력해 주세요”.
 * “필수 항목입니다”와 Q-216 문구는 그대로.
 */
export function passwordAgainLine(message: string): string {
  if (SHOWN_AS_IS.includes(message)) return message
  const head = (SHOWN_AS[message] ?? message).replace(/[.\s]+$/, '')
  return `${head}. ${MESSAGES.PASSWORD_AGAIN}`
}

/**
 * 입력 오류(400·409)로 비밀번호 칸을 비웠는지(Q-204). 그때만 비운 칸 아래에 “비밀번호를 다시 입력해 주세요”를 보인다.
 * 저장 중 서버 오류(500 등)로 비울 때는 보이지 않는다(저장 실패 문구만). clears는 그 화면이 칸을 비우는 규칙(clearsPassword의 하나).
 */
export function clearedByInputError(error: ApiError | null, clears: (error: ApiError) => boolean): boolean {
  return error !== null && (error.status === 400 || error.status === 409) && clears(error)
}
