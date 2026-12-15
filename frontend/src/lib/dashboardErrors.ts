// 대시보드의 조회 오류를 어디에 보일지 정한다 (요구사항 6절). 같은 실패를 두 번 알리지 않는다.
import { isServerTrouble, toApiError, type ApiError } from '../api/errors.ts'

interface Answer {
  data: unknown
  error: unknown
  isPending: boolean
}

export interface ErrorPlaces {
  /** 조회 조건이 틀림(400). 칸에 보인다. */
  field: ApiError | null
  /** 값을 불러오지 못함. 본 화면 자리에 보인다. */
  main: ApiError | null
  /** 본 화면은 괜찮은데 고르는 목록만 불러오지 못함 */
  list: ApiError | null
  /** 보이고 있는 앞의 값이 없으면 새로고침 실패(Q-65)가 아니다. */
  canTellRefreshFailed: boolean
}

export function placeErrors(main: Answer, lists: Answer[]): ErrorPlaces {
  const mainError = main.error ? toApiError(main.error) : null
  const listErrors = lists
    .filter((list) => list.error && list.data === undefined)
    .map((list) => toApiError(list.error))
  const isBad = (error: ApiError | null) => error?.status === 400

  const keepsOld = mainError !== null && main.data !== undefined && isServerTrouble(mainError)
  const body = isBad(mainError) || keepsOld ? null : mainError
  const broken = body !== null && isServerTrouble(body)
  // 본 화면의 “다시 시도”가 목록도 다시 부른다. 본 화면의 답을 기다리는 동안에는 알리지 않는다.
  const others = listErrors.filter((error) => !isBad(error) && !broken && error.code !== body?.code)
  return {
    field: isBad(mainError) ? mainError : (listErrors.find(isBad) ?? null),
    main: body,
    list: main.isPending ? null : (others[0] ?? null),
    canTellRefreshFailed: !main.isPending && !broken,
  }
}
