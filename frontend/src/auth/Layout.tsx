import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Outlet, useLocation, useMatches } from 'react-router'
import { isLoginRequired, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import type { Me, MenuCode } from '../api/types.ts'
import { PlainFrame } from '../components/Brand.tsx'
import { ChatbotOpener, ChatbotPanel, useChatbot } from '../components/Chatbot.tsx'
import { Header } from '../components/Header.tsx'
import { NoPermission } from '../components/NoPermission.tsx'
import { LoadError, Loading } from '../components/states.tsx'
import { forgetLostMenu, setScreenMenu, useLostMenuPath, useMe } from './session.ts'

/** 주소마다 붙이는 값. menu가 없으면 로그인만 하면 열린다. */
export interface RouteHandle {
  menu?: MenuCode
  area?: 'ADMIN'
  /** 위쪽을 그리지 않는다. */
  bare?: boolean
}

/** 로그인과 메뉴를 확인하고 화면 틀을 그린다. */
export function Layout() {
  const me = useMe()
  const handle = useMatches().at(-1)?.handle as RouteHandle | undefined
  const { pathname } = useLocation()
  const lostPath = useLostMenuPath()
  // 403을 받았을 때 지금 화면의 메뉴를 견주도록 알려 둔다(Q-220).
  useEffect(() => setScreenMenu(handle?.menu), [handle?.menu])
  // 다른 화면으로 옮기면 “권한이 없어졌습니다”를 거둔다.
  useEffect(() => {
    if (lostPath !== null && lostPath !== pathname) forgetLostMenu()
  }, [lostPath, pathname])

  if (!me.data) {
    if (me.error && isLoginRequired(toApiError(me.error))) return null // 로그인 화면으로 가는 중
    return (
      <PlainFrame>
        {me.error && !me.isFetching ? (
          <LoadError error={me.error} onRetry={() => void me.refetch()} alwaysRetry />
        ) : (
          <Loading />
        )}
      </PlainFrame>
    )
  }
  const area = handle?.area ?? 'USER'
  // 메뉴가 없거나 조회가 꺼져 있으면 권한 없음 화면이다(Q-93, Q-115).
  const menu = me.data.menus.find((item) => item.code === handle?.menu)
  if (handle?.menu && !menu?.actions.includes('READ')) {
    // 이 화면에서 사람이 누른 단추가 403을 받아 메뉴를 다시 불러왔더니 없어졌다: 다시 불러온 메뉴 줄과 함께 문구만, 로그인 유지(Q-220)
    if (lostPath === pathname) {
      return (
        <Shell key={area} me={me.data} area={area}>
          <MenuLost />
        </Shell>
      )
    }
    return <NoPermission />
  }
  if (handle?.bare) return <Outlet />

  // 사용자 화면과 관리자 화면을 오가면 틀을 새로 그린다(열어 둔 챗봇 창은 닫힌다).
  return <Shell key={area} me={me.data} area={area} currentMenu={handle?.menu} />
}

/** 쓰던 메뉴의 권한이 사라짐(2026-12-10 Q-220). 위쪽 메뉴 줄은 다시 불러온 메뉴다. */
function MenuLost() {
  return (
    <div className="state" role="alert">
      <p>{MESSAGES.MENU_LOST}</p>
    </div>
  )
}

/** “본문 바로가기”: 본문으로 포커스를 옮기고 본문 맨 위를 띠 아래로 보인다. */
function skipToMain(event: MouseEvent<HTMLAnchorElement>) {
  const main = document.getElementById('main')
  if (!main) return
  event.preventDefault()
  main.focus({ preventScroll: true })
  main.scrollIntoView({ block: 'start' })
}

interface ShellProps {
  me: Me
  area: 'USER' | 'ADMIN'
  currentMenu?: MenuCode
  /** 본문. 없으면 주소의 화면(Outlet). 로그인한 사람의 없는 화면 주소가 쓴다(Q-204). */
  children?: ReactNode
}

/**
 * 화면 틀(설계 5.2절, 2026-12-08 새 디자인 2): 위쪽 띠, 그 아래 가로 메뉴 줄, 가운데 본문.
 * 사용자 화면에서 CHATBOT 권한이 있으면 오른쪽 아래 둥근 챗봇 단추. 누르면 본문 위에 뜨는 대화창(본문을 밀지 않음).
 */
export function Shell({ me, area, currentMenu, children }: ShellProps) {
  const chat = useChatbot()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  // 860px 이하에서 ☰로 펼친 메뉴는 다른 화면으로 가면 접는다.
  useEffect(() => setMenuOpen(false), [location.pathname])
  // 챗봇은 사용자 화면 안의 것이다(기획서 160줄).
  const withChat = area === 'USER'
  // 떠 있는 챗봇 단추가 있으면 본문 오른쪽에 단추 자리를 비운다(디자인점검 D-1, styles.css .shell-chat).
  const shellClass = ['shell', area === 'ADMIN' && 'shell-admin', withChat && chat.can && 'shell-chat'].filter(Boolean).join(' ')
  return (
    <div className={shellClass}>
      {/* 맨 처음 Tab에 보이는 “본문 바로가기”(Q-197). 주소에 #main을 남기지 않고 본문으로 포커스를 옮긴다. */}
      <a className="skip-link" href="#main" onClick={skipToMain}>
        본문 바로가기
      </a>
      <Header
        me={me}
        area={area}
        currentMenu={currentMenu}
        menuOpen={menuOpen}
        onMenuToggle={() => setMenuOpen((open) => !open)}
        onMenuClose={closeMenu}
      />
      <main id="main" tabIndex={-1} className="main wrap">
        {children ?? <Outlet />}
      </main>
      {withChat && <ChatbotOpener chat={chat} />}
      {withChat && <ChatbotPanel chat={chat} />}
    </div>
  )
}
