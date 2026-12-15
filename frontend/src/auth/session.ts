import { useMutation, useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router'
import { fetchMe, login, logout } from '../api/auth.ts'
import { clearCsrfToken, prepareCsrfToken } from '../api/client.ts'
import { ApiError, toApiError } from '../api/errors.ts'
import type { Action, Me, MenuCode } from '../api/types.ts'
import { askBeforeLeave, forgetLeaveGuard } from '../lib/leaveGuard.ts'
import { queryClient } from '../lib/queryClient.ts'
import { markSignedIn, markSignedOut, noticeFor401 } from './loginNotice.ts'

const ME_KEY = ['me']
const GUEST_KEY = ['guest']

/** 시작할 때 로그인 상태를 묻는다. 로그인했으면 CSRF 토큰도 받아 둔다. */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => {
      const me = await fetchMe()
      prepareCsrfToken()
      return me
    },
    staleTime: Infinity,
  })
}

/** 그 메뉴에서 이 기능을 쓸 수 있는지. 서버도 다시 확인한다. */
export function useCan(menu: MenuCode): (action: Action) => boolean {
  const actions = useMe().data?.menus.find((item) => item.code === menu)?.actions ?? []
  return (action) => actions.includes(action)
}

/**
 * 처음 넣은 메뉴 이름(설계 3.2절 표, 서버 `migrations/versions/0002_first_menus.py`, 지난 자료 재생은 `0005`).
 * 화면 제목에 메뉴 이름을 쓸지 가르는 데만 쓴다. 서버 메뉴 데이터와 같아야 한다.
 */
export const FIRST_MENU_NAMES: Readonly<Partial<Record<MenuCode, string>>> = {
  DASHBOARD: '대시보드·기간 비교',
  REPLAY: '지난 자료 재생',
  BINS: '목록·상세',
  INSPECTIONS: '점검 요청·내 점검 요청',
  MEMBERS: '회원 관리',
  PERMISSIONS: '권한·메뉴 관리',
  RESULTS: '전처리 결과 관리',
  RAW: '별도 데이터 관리',
  ACTIONS: '조치 요청 관리',
  QUEUE: '수거 작업 대기 목록',
}

/**
 * 메뉴 주소의 첫 화면 제목과 대시보드 탭 이름(설계 5.2절, Q-199). 메뉴 코드로 찾는다.
 * 관리자가 메뉴 이름을 처음 이름에서 바꿨을 때만 그 지금 이름을 쓴다.
 * 처음 이름 그대로이거나(앞뒤 빈칸 무시), 메뉴를 못 찾거나, 이름이 비었으면 화면이 정한 이름(fallback)을 쓴다.
 */
export function menuName(me: Pick<Me, 'menus'> | undefined, menu: MenuCode, fallback: string): string {
  const name = me?.menus.find((item) => item.code === menu)?.name.trim() ?? ''
  if (name === '' || name === FIRST_MENU_NAMES[menu]) return fallback
  return name
}

export function useMenuName(menu: MenuCode, fallback: string): string {
  return menuName(useMe().data, menu, fallback)
}

/** 로그인·가입 화면에서 이미 로그인했는지 본다. 로그인하지 않았어도 이 화면에 머문다. */
export function useGuestCheck() {
  return useQuery({ queryKey: GUEST_KEY, queryFn: () => fetchMe({ keepOn401: true }), gcTime: 0 })
}

/** 위쪽에 보이는 이름을 저장한 값으로 바꾼다. */
export function setMyName(displayName: string): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) => me && { ...me, user: { ...me.user, display_name: displayName } })
}

/** 앞사람의 값을 모두 지운다. 로그인·가입 화면이 지금 쓰는 것은 남긴다. */
function forgetAll(): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== GUEST_KEY[0] })
}

export async function startSession(loginId: string, password: string): Promise<void> {
  const me = await login(loginId, password)
  forgetAll()
  queryClient.setQueryData(ME_KEY, me)
  prepareCsrfToken()
}

/** 지금 알고 있는 메뉴(다시 묻지 않음). 로그인 정보를 아직 받지 않았으면 undefined */
export function knownMe(): Me | undefined {
  return queryClient.getQueryData<Me>(ME_KEY)
}

/** 403을 받으면 메뉴를 다시 물어본다. 메뉴나 조회가 사라졌으면 Layout이 권한 없음 화면으로 바꾼다. */
export function recheckMe() {
  return queryClient.fetchQuery({ queryKey: ME_KEY, queryFn: () => fetchMe({ auto: true }), staleTime: 0 })
}

// ── 쓰던 메뉴의 권한이 사라짐(2026-12-10 Q-220, 설계 5.2절 오류 표, 설계 담당 결정 8) ──
// 사람이 그 화면에서 누른 단추(“조회” 등)가 403이면 메뉴를 다시 불러와, 지금 화면의 메뉴가 없어졌으면
// 안내 화면(→ 로그아웃) 대신 위쪽 띠·메뉴 줄 안에 “이 메뉴를 볼 권한이 없어졌습니다”를 보이고 로그인을 유지한다.
// 주소로 들어온 경우(메뉴를 처음부터 모름)와 저절로 하는 새로고침(auto=1)의 403은 지금대로 안내 화면이다.

/** 사람이 한 요청이 403을 받은 화면의 경로. 없으면 null */
let lostPath: string | null = null
const lostListeners = new Set<() => void>()
/** 지금 화면의 메뉴. Layout이 알려 준다. */
let screenMenu: MenuCode | undefined

function setLostPath(path: string | null): void {
  if (lostPath === path) return
  lostPath = path
  for (const listener of lostListeners) listener()
}

/** 마지막 403 뒤 메뉴를 다시 묻는 일. 끝나면(실패해도) 풀린다. */
let forbiddenCheck: Promise<void> = Promise.resolve()

function canRead(me: Pick<Me, 'menus'>, menu: MenuCode): boolean {
  return me.menus.find((item) => item.code === menu)?.actions.includes('READ') ?? false
}

/** 지금 화면의 메뉴를 적어 둔다(Layout). 메뉴가 없는 화면은 undefined */
export function setScreenMenu(menu: MenuCode | undefined): void {
  screenMenu = menu
}

/**
 * 403을 받으면 부른다(api/client.ts의 setForbiddenHandler, main.tsx). path는 그때의 화면 경로.
 * 저절로 한 요청이면 적어 둔 화면을 지운다(Layout이 지금대로 안내 화면을 보임).
 * 사람이 한 요청이면 그 화면을 적어 두고 메뉴를 다시 묻는다. 지금 화면의 메뉴가 없어졌을 때만 새 메뉴로 바꾼다.
 * 메뉴가 그대로면 바꾸지 않는다: 그 화면의 단추나 쓰던 칸이 사라지지 않고 문구만 보인다(설계 5.2절 “그 밖의 403”).
 * 조회의 403은 states.tsx의 Forbidden도 메뉴를 다시 묻는다(그때는 메뉴를 늘 바꾼다. 지금까지와 같음).
 */
export function noteForbidden(auto: boolean, path: string): void {
  if (auto) {
    setLostPath(null)
    return
  }
  setLostPath(path)
  const menu = screenMenu
  if (menu === undefined) return
  forbiddenCheck = fetchMe({ auto: true }).then(
    (me) => {
      if (!canRead(me, menu)) queryClient.setQueryData(ME_KEY, me)
    },
    () => {}, // 메뉴를 다시 묻지 못하면 지금 화면 그대로(문구만)
  )
}

/**
 * CSV 받기가 403을 받은 뒤(설계 5.2절 “CSV 받기 공통”, Q-252). noteForbidden이 메뉴를 다시 묻는 것을 기다려 두 403을 가른다.
 * 그 메뉴의 조회가 없어졌으면 false(Layout이 “이 메뉴를 볼 권한이 없어졌습니다”를 보임, Q-220).
 * 남아 있거나 메뉴를 다시 받지 못했으면 지금 메뉴에서 그 메뉴의 DOWNLOAD 하나만 지우고 true.
 * 다른 메뉴·기능은 그대로 두어 쓰던 칸과 단추가 사라지지 않고, 다른 화면에 다녀와도 받기 단추는 숨어 있다.
 */
export async function dropDownload(menu: MenuCode): Promise<boolean> {
  await forbiddenCheck
  const known = knownMe()
  if (!known || !canRead(known, menu)) return false
  queryClient.setQueryData<Me>(ME_KEY, {
    ...known,
    menus: known.menus.map((item) =>
      item.code === menu ? { ...item, actions: item.actions.filter((action) => action !== 'DOWNLOAD') } : item,
    ),
  })
  return true
}

/** 다른 화면으로 옮기면 지운다(Layout). */
export function forgetLostMenu(): void {
  setLostPath(null)
}

/** 사람이 한 요청이 403을 받은 화면의 경로. 없으면 null */
export function useLostMenuPath(): string | null {
  return useSyncExternalStore(
    (listener) => {
      lostListeners.add(listener)
      return () => lostListeners.delete(listener)
    },
    () => lostPath,
  )
}

/** 로그인 화면으로 보내고, 앞사람의 값이 남지 않게 모두 지운다. */
export async function leaveSession(goToLogin: () => void | Promise<void>) {
  forgetLeaveGuard() // 로그인이 끝났으므로 나갈지 묻지 않는다.
  forgetLostMenu()
  clearCsrfToken()
  await goToLogin()
  forgetAll()
}

/** 로그인·가입 화면. 이미 이 화면에 있으면 문구 없는 401로 다시 옮기지 않는다(앞에서 붙인 문구를 지우지 않게). */
const GUEST_PATHS = new Set(['/login', '/signup'])
let leaving = false

/**
 * 401을 받으면 로그인 화면으로 보낸다(설계 5.2절 오류 표). 붙일 글은 noticeFor401이 고른다(Q-190·Q-191).
 * 여러 요청이 함께 401이면 처음 것만 옮긴다(뒤의 것이 앞의 글을 지우지 않게).
 * goToLogin은 받은 글(없으면 undefined)을 로그인 화면에 넘긴다.
 */
export async function leaveAfter401(
  saves: boolean,
  currentPath: string,
  goToLogin: (notice: string | undefined) => void | Promise<void>,
): Promise<void> {
  if (leaving) return
  const notice = noticeFor401(saves)
  markSignedOut()
  if (notice === undefined && GUEST_PATHS.has(currentPath)) return
  leaving = true
  try {
    await leaveSession(() => goToLogin(notice))
  } finally {
    leaving = false
  }
}

/**
 * 스스로 로그아웃. 보내기 전에 이 창의 로그인 표시를 지워, 그 사이와 그 뒤에 온 401(전처리 결과 관리 화면에서 다시 불린 조회 등)에
 * “다시 로그인해 주세요”가 붙지 않게 한다(Q-191, 사용자 입장 QA P-8). 로그아웃이 401 밖의 이유로 실패하면 로그인은 그대로라 되돌린다.
 */
export async function logoutHere(): Promise<void> {
  markSignedOut()
  try {
    await logout()
  } catch (error) {
    // 이미 끝난 로그인이면 바로 로그인 화면으로 간다.
    if (error instanceof ApiError && error.status === 401) return
    markSignedIn()
    throw error
  }
}

export function useLogout() {
  const navigate = useNavigate()
  const mutation = useMutation({
    mutationFn: logoutHere,
    onSuccess: () => leaveSession(() => navigate('/login', { replace: true })),
  })
  async function run() {
    // 올리던 파일이 있으면 먼저 묻고 버린다. 로그인이 끝난 뒤에는 버리라고 보낼 수 없다.
    if (await askBeforeLeave()) mutation.mutate()
  }
  return {
    run: () => void run(),
    busy: mutation.isPending,
    error: mutation.error ? toApiError(mutation.error) : null,
  }
}
