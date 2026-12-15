import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'

/** 화면 이름이 나타나기를 기다리는 가장 긴 시간. 그 안에 안 나타나면 포커스를 옮기지 않는다. */
const WAIT_MS = 5_000
const STEP_MS = 50

/** 지금 화면의 이름(제목 h1). 본문에 있는 것을 먼저 고른다. */
function screenTitle(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main h1') ?? document.querySelector<HTMLElement>('h1')
}

/**
 * 첫 화면을 고르는 동안의 주소. 처음 연 주소가 `/`이면 그다음 주소(첫 화면으로 보낸 곳)까지 처음 연 화면으로 본다.
 * 처음 연 화면에서는 포커스를 옮기지 않는다(Q-197).
 */
const HOME = '/'

/**
 * 화면이 저절로 `?` 뒤를 채우는 이동(대시보드·목록에서 처음 기간을 고름)에 붙이는 표시.
 * 이 표시가 있는 이동은 바로 앞의 화면 옮기기를 잇는 것으로 본다(Q-197).
 */
export interface TitleFollowState {
  titleFollows?: true
}

function follows(state: unknown): boolean {
  return (state as TitleFollowState | null)?.titleFollows === true
}

/**
 * 주소의 경로(pathname)가 바뀌어 화면을 옮기면 그 화면 이름(h1, tabIndex=-1)으로 포커스를 옮긴다(Q-197).
 * - 처음 연 화면, `?` 뒤만 바뀌는 조건 바꾸기(목록·대시보드 조회 등)에서는 옮기지 않는다.
 * - 화면 이름이 데이터를 받은 뒤에 그려지면 나타날 때까지 기다린다(5초까지).
 * - 기다리는 동안 사람이 다른 곳으로 포커스를 옮겼거나, 포커스가 챗봇 창 안에 있으면 옮기지 않는다
 *   (챗봇은 열면 창 제목, 닫으면 둥근 단추로 포커스를 옮기는 제 규칙이 있다).
 * - 굴린 자리는 그대로 둔다(뒤로 가기에서 되돌린 자리를 지키려고 preventScroll).
 * - 화면을 옮긴 뒤 그 화면이 저절로 처음 기간을 골라 `?` 뒤를 채우면(TitleFollowState) 화면 이름이 새로 그려진다.
 *   그때는 옮긴 화면의 이름을 아직 기다리는 중이었거나, 포커스를 준 이름이 그 이동으로 사라졌을 때만 새 이름으로 다시 옮긴다.
 *   그사이 사람이 다른 곳으로 포커스를 옮겼으면 옮기지 않는다.
 */
export function TitleFocus() {
  const location = useLocation()
  const { pathname } = location
  const previous = useRef<string | null>(null)
  // 처음 연 주소가 `/`인지(처음 그릴 때 한 번 정한다)
  const initialHome = useRef<boolean | null>(null)
  if (initialHome.current === null) initialHome.current = pathname === HOME
  // 화면을 옮겨 포커스를 준 화면 이름. 사람이 다른 곳으로 포커스를 옮기면 비운다.
  const held = useRef<HTMLElement | null>(null)
  // 화면을 옮겨 화면 이름을 기다리는 중이면 그 시작 때의 포커스(기다림이 끝나면 비운다)
  const waiting = useRef<{ start: Element | null } | null>(null)

  // 기다리는 타이머. `?` 뒤만 바뀐 이동(조건 바꾸기)이 기다림을 끊지 않게 효과의 뒷정리 대신 여기 둔다.
  const timer = useRef(0)

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (event.target !== held.current) held.current = null
    }
    document.addEventListener('focusin', onFocusIn)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      window.clearTimeout(timer.current)
    }
  }, [])

  useEffect(() => {
    const before = previous.current
    previous.current = pathname
    if (before === null) return
    let start: Element | null
    if (before === pathname) {
      // `?` 뒤만 바뀜: 화면을 옮긴 뒤 저절로 처음 기간을 고른 것만 잇는다.
      if (!follows(location.state)) return
      if (waiting.current) start = waiting.current.start
      else if (held.current && !held.current.isConnected) start = document.activeElement
      else return
    } else {
      // 처음 연 `/`가 첫 화면으로 보낸 것은 처음 연 화면이다.
      if (before === HOME && initialHome.current) {
        initialHome.current = false
        return
      }
      initialHome.current = false
      start = document.activeElement
    }
    window.clearTimeout(timer.current)
    held.current = null
    const wait = { start }
    waiting.current = wait

    let spent = 0
    const tryFocus = () => {
      if (waiting.current !== wait) return // 다음 화면 옮기기가 이어받음
      const active = document.activeElement
      if (
        (active !== start && active !== document.body && active !== null) || // 사람이 다른 곳으로 옮김
        active?.closest('.chatbot-window')
      ) {
        waiting.current = null
        return
      }
      const title = screenTitle()
      if (title) {
        waiting.current = null
        if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex', '-1')
        title.focus({ preventScroll: true })
        held.current = title
        return
      }
      spent += STEP_MS
      if (spent <= WAIT_MS) timer.current = window.setTimeout(tryFocus, STEP_MS)
      else waiting.current = null
    }
    tryFocus()
    // 주소가 바뀔 때마다(같은 경로에서 `?` 뒤만 바뀌어도) 본다.
  }, [location, pathname])

  return null
}
