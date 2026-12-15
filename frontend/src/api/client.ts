// 서버 부르기는 이 파일 하나로만 한다.
import { errorFromResponse, isLoginRequired, noAnswerError, toApiError, withServerErrorMessage } from './errors.ts'
import { MESSAGES } from './messages.ts'

const API_BASE: string = import.meta.env?.VITE_API_BASE ?? 'http://localhost:8000'

type QueryValue = string | number | boolean | null | undefined

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, QueryValue>
  /** FormData면 그대로, 나머지는 JSON으로 보낸다. */
  body?: unknown
  signal?: AbortSignal
  /** 사람이 하지 않은 요청. 주소에 auto=1을 붙여 로그인 시간을 늘리지 않는다. */
  auto?: boolean
  /** 저장하는 요청인지. GET이 아니면 true. 로그인·로그아웃처럼 저장이 아니면 false로 준다. */
  saves?: boolean
  /** CSRF 토큰을 넣을지. GET이 아니면 true. 가입과 로그인은 false로 준다. */
  csrf?: boolean
  /** 401이 와도 로그인 화면으로 보내지 않는다. 부른 곳이 직접 다룬다. */
  keepOn401?: boolean
  /** 화면이 닫혀도 요청을 끝까지 보낸다. */
  keepalive?: boolean
}

// CSRF 토큰은 메모리에만 둔다. 받는 중에 또 필요하면 같은 것을 기다린다.
let csrfToken: Promise<string> | null = null
/** 401을 받은 요청이 저장·보내기였는지(saves). 로그인 화면에 붙일 글을 고를 때 쓴다(Q-190·Q-191). */
export type LoginRequiredHandler = (info: { saves: boolean }) => void

let onLoginRequired: LoginRequiredHandler = () => {}

export function setLoginRequiredHandler(handler: LoginRequiredHandler): void {
  onLoginRequired = handler
}

/**
 * 403을 받은 요청이 저절로 한 것(auto=1)인지. 메뉴를 다시 불러와 지금 화면의 메뉴가 없어졌는지 가를 때 쓴다
 * (2026-12-10 Q-220, 설계 5.2절 오류 표 “쓰던 메뉴의 권한이 사라진 뒤 사람이 그 화면에서 누른 단추”).
 */
export type ForbiddenHandler = (info: { auto: boolean }) => void

let onForbidden: ForbiddenHandler = () => {}

export function setForbiddenHandler(handler: ForbiddenHandler): void {
  onForbidden = handler
}

/** 로그인이 바뀌면 부른다. */
export function clearCsrfToken(): void {
  csrfToken = null
}

function getCsrfToken(): Promise<string> {
  if (csrfToken) return csrfToken
  const asked = request<{ csrf_token: string }>('/api/auth/csrf', { keepOn401: true }).then(
    (answer) => answer.csrf_token,
  )
  csrfToken = asked
  asked.catch(() => {
    if (csrfToken === asked) csrfToken = null
  })
  return asked
}

/** 로그인한 바로 뒤에 토큰을 받아 둔다. 실패하면 처음 저장할 때 다시 받는다. */
export function prepareCsrfToken(): void {
  clearCsrfToken()
  getCsrfToken().catch(() => {})
}

/** 토큰을 받다가 실패하면 저장 요청은 아직 보내지 않은 것이다. */
async function csrfTokenFor(saves: boolean, keepOn401: boolean): Promise<string> {
  try {
    return await (saves ? withServerErrorMessage(getCsrfToken(), MESSAGES.SAVE_FAILED) : getCsrfToken())
  } catch (error) {
    if (isLoginRequired(toApiError(error)) && !keepOn401) onLoginRequired({ saves })
    throw error
  }
}

function buildUrl(path: string, options: RequestOptions): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  if (options.auto) params.set('auto', '1')
  const text = params.toString()
  return API_BASE + path + (text ? `?${text}` : '')
}

/** 요청을 보내고 답을 끝까지 받는다. 답을 받지 못하면 ApiError를 던진다. */
async function send(path: string, options: RequestOptions): Promise<{ status: number; headers: Headers; blob: Blob }> {
  const method = options.method ?? 'GET'
  const changes = method !== 'GET'
  const saves = options.saves ?? changes
  const keepOn401 = options.keepOn401 ?? false

  const headers: Record<string, string> = { Accept: 'application/json' }
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  if (options.csrf ?? changes) headers['X-CSRF-Token'] = await csrfTokenFor(saves, keepOn401)

  try {
    const response = await fetch(buildUrl(path, options), {
      method,
      headers,
      body,
      credentials: 'include',
      cache: 'no-store',
      signal: options.signal,
      keepalive: options.keepalive,
    })
    return { status: response.status, headers: response.headers, blob: await response.blob() }
  } catch (cause) {
    // 화면을 떠나서 멈춘 요청은 오류가 아니다.
    if (options.signal?.aborted) throw cause
    throw noAnswerError(saves)
  }
}

function fail(status: number, data: unknown, saves: boolean, keepOn401 = false, auto = false): never {
  const error = errorFromResponse(status, data, saves)
  if (isLoginRequired(error) && !keepOn401) onLoginRequired({ saves })
  if (status === 403) onForbidden({ auto })
  throw error
}

/** path는 `/api`로 시작한다. 실패하면 ApiError를 던진다. 저절로 다시 보내지 않는다. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const saves = options.saves ?? (options.method ?? 'GET') !== 'GET'
  const answer = await send(path, options)
  let status = answer.status
  const text = await answer.blob.text()
  const ok = status >= 200 && status < 300
  if (ok && text === '') return undefined as T
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    // 성공이라면서 읽을 수 없는 답이면, 저장은 결과를 모르는 것이다.
    if (ok && saves) throw noAnswerError(true)
    data = null
    if (ok) status = 500
  }
  if (status >= 200 && status < 300) return data as T
  return fail(status, data, saves, options.keepOn401, options.auto)
}

/** 받은 파일과, 파일인지 JSON인지·이름을 알 수 있는 응답 머리글(설계 5.2절 “CSV 받기 공통”) */
export interface Download {
  blob: Blob
  contentType: string
  /** 파일 이름이 든 머리글 그대로. 없으면 null */
  disposition: string | null
}

/** 파일을 받는다. 글자로 바꾸면 맨 앞의 BOM이 사라지므로 받은 그대로 준다. */
export async function download(path: string, query?: Record<string, QueryValue>): Promise<Download> {
  const { status, headers, blob } = await send(path, { query })
  if (status >= 200 && status < 300) {
    return { blob, contentType: headers.get('Content-Type') ?? '', disposition: headers.get('Content-Disposition') }
  }
  let data: unknown = null
  try {
    data = JSON.parse(await blob.text())
  } catch {
    // 정한 모양이 아니면 서버 오류로 다룬다.
  }
  return fail(status, data, false)
}
