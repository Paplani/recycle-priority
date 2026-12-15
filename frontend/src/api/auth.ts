import { markSignedIn } from '../auth/loginNotice.ts'
import { request } from './client.ts'
import { withServerErrorMessage } from './errors.ts'
import { MESSAGES } from './messages.ts'
import type { Me } from './types.ts'

interface FetchMeOptions {
  /** 권한 다시 확인처럼 사람이 하지 않은 요청 */
  auto?: boolean
  /** 로그인하지 않았어도 로그인 화면으로 보내지 않는다. 로그인·가입 화면에서 쓴다. */
  keepOn401?: boolean
}

/** 로그인 정보를 받으면 이 창이 “쓰던 창”이 된다. 그 뒤의 401에만 문구를 붙인다(Q-190, auth/loginNotice.ts). */
export async function fetchMe(options: FetchMeOptions = {}): Promise<Me> {
  const me = await request<Me>('/api/auth/me', options)
  markSignedIn()
  return me
}

export async function login(loginId: string, password: string): Promise<Me> {
  const body = { login_id: loginId, password }
  const me = await withServerErrorMessage(
    request<Me>('/api/auth/login', { method: 'POST', body, saves: false, csrf: false }),
    MESSAGES.LOGIN_ERROR,
  )
  markSignedIn()
  return me
}

export function logout(): Promise<void> {
  return withServerErrorMessage(
    request<void>('/api/auth/logout', { method: 'POST', saves: false, keepOn401: true }),
    MESSAGES.LOGOUT_ERROR,
  )
}

export interface SignupForm {
  login_id: string
  display_name: string
  email: string
  phone: string
  password: string
  password_confirm: string
}

export function signup(form: SignupForm): Promise<{ login_id: string }> {
  const { phone, ...required } = form
  // 휴대전화는 선택이라 비었으면 보내지 않는다.
  const body = phone.trim() === '' ? required : form
  return request('/api/auth/signup', { method: 'POST', body, csrf: false })
}
