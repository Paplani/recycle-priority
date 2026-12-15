import { request } from './client.ts'
import type { Profile } from './types.ts'

const PATH = '/api/me'

export function fetchProfile(signal?: AbortSignal): Promise<Profile> {
  return request<Profile>(PATH, { signal })
}

/** 고칠 수 있는 세 칸. 휴대전화를 빈 값으로 보내면 지워진다. */
export interface ProfileForm {
  display_name: string
  email: string
  phone: string
}

export function saveProfile(body: ProfileForm): Promise<Profile> {
  return request<Profile>(PATH, { method: 'PATCH', body })
}

export interface PasswordForm {
  current_password: string
  new_password: string
  new_password_confirm: string
}

export function changePassword(body: PasswordForm): Promise<void> {
  return request<void>(`${PATH}/password`, { method: 'PUT', body })
}
