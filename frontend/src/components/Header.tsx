import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { Me, Menu, MenuCode } from '../api/types.ts'
import { useLogout } from '../auth/session.ts'
import { countAll, useTodoCount } from '../auth/todoCount.ts'
import { ROLE_NAMES } from '../lib/labels.ts'
import { countKindOf, menuLabel, type CountKind } from '../lib/todoCount.ts'
import { Brand } from './Brand.tsx'
import { SaveError } from './form.tsx'
import { Icon } from './Icon.tsx'

interface HeaderProps {
  me: Me
  area: 'USER' | 'ADMIN'
  currentMenu?: MenuCode
  /** 860px 이하에서 ☰ 단추로 펼친 메뉴인지 */
  menuOpen: boolean
  onMenuToggle: () => void
  /** 펼친 메뉴를 접는다(Esc, 메뉴 목록 밖 누름, 메뉴 고르기. Q-198) */
  onMenuClose: () => void
}

/** 메뉴 줄이 옆으로 밀리면 현재 메뉴가 보이게 민다. 현재 메뉴가 이미 보이면 건드리지 않는다. */
function showCurrent(nav: HTMLElement) {
  const link = nav.querySelector<HTMLElement>('[aria-current="page"]')
  if (!link || nav.scrollWidth <= nav.clientWidth) return
  const box = nav.getBoundingClientRect()
  const item = link.getBoundingClientRect()
  if (item.left < box.left || item.right > box.right) nav.scrollLeft += item.left - box.left - 12
}

/** 메뉴 줄에 놓인 메뉴 전체의 폭. 옆으로 밀어도 같다. */
function menusWidth(nav: HTMLElement): number {
  const first = nav.firstElementChild?.getBoundingClientRect()
  const last = nav.lastElementChild?.getBoundingClientRect()
  return first && last ? last.right - first.left : 0
}

/**
 * 할 일 수를 붙인 메뉴 글자(설계 5.2절 “관리자 메뉴의 할 일 수”). 메뉴 글자와 한 글자로 두어 같은 색·굵기다.
 * 글자가 바뀌면 그리기 전에 onText로 알린다.
 */
function CountedName({ name, kind, onText }: { name: string; kind: CountKind; onText: () => void }) {
  const text = menuLabel(name, kind, useTodoCount(kind))
  useLayoutEffect(onText, [text, onText])
  return <>{text}</>
}

/** 메뉴 줄의 글자. 조치 요청 관리·대기 목록이면 관리자가 바꾼 이름 뒤에 할 일 수를 붙인다. */
function MenuName({ menu, onText }: { menu: Menu; onText: () => void }) {
  const kind = menu.area === 'ADMIN' ? countKindOf(menu.code) : undefined
  return kind ? <CountedName name={menu.name} kind={kind} onText={onText} /> : <>{menu.name}</>
}

/**
 * 관리자 화면에서 주소의 경로가 바뀔 때마다 할 일 수를 센다(사용자 화면에서 처음 들어올 때 포함, Q-254).
 * `?` 뒤만 바뀌는 조건 바꾸기는 세지 않는다. 메뉴를 다시 받아도 경로가 그대로면 다시 세지 않는다.
 * 사용자 화면과 관리자 화면을 오가면 Header를 새로 그리므로(Layout의 key) 들어올 때마다 센다.
 */
function useCountOnPath(me: Me, area: 'USER' | 'ADMIN') {
  const { pathname } = useLocation()
  const counted = useRef<string | null>(null)
  useEffect(() => {
    if (area !== 'ADMIN' || counted.current === pathname) return
    counted.current = pathname
    countAll(me)
  }, [area, pathname, me])
}

/** 860px 이하(설계 5.2절의 두 줄 띠). styles.css의 같은 너비와 맞춘다. */
const NARROW = '(max-width: 860px)'

/**
 * 화면 위에 붙어 가리는 높이를 `--bar-h`로 둔다. styles.css가 이 값으로 `scroll-padding-top`을 잡아
 * Tab으로 간 곳과 결과로 굴린 곳이 띠 뒤에 가려지지 않는다(Q-197).
 * 860px 초과는 띠 전체(위쪽 띠 + 가로 메뉴 줄), 860px 이하는 위에 붙는 첫 줄이다.
 * 굴린 채 펼친 메뉴는 첫 줄 아래에 붙어 뜨므로(position: fixed) 메뉴의 아래 끝까지 잰다. 맨 위에서 펼친 메뉴는
 * 띠 두 줄 아래 본문 흐름에 있어 함께 굴러가므로 세지 않는다(디자인점검 D-15).
 * 첫 줄의 높이는 `--bar-main-h`로 두어, 굴린 채 펼친 메뉴가 그 바로 아래에 뜨게 한다.
 */
function setCover(header: HTMLElement, main: HTMLElement, menu: HTMLElement | null) {
  let height = header.getBoundingClientRect().height
  if (getComputedStyle(header).display === 'contents') {
    const box = main.getBoundingClientRect()
    document.documentElement.style.setProperty('--bar-main-h', `${Math.round(box.height)}px`)
    const floating = menu && menu.getClientRects().length > 0 && getComputedStyle(menu).position === 'fixed'
    const shown = floating ? menu.getBoundingClientRect().bottom : box.bottom
    height = Math.max(box.bottom, shown) - box.top
  }
  document.documentElement.style.setProperty('--bar-h', `${Math.round(height)}px`)
}

/**
 * 위쪽 띠와 그 아래 가로 메뉴 줄 (설계 5.2절 화면 틀, 2026-12-08 새 디자인 2).
 * 위쪽 띠: 로고와 서비스 이름 | 전환 칸(관리자만), “교육용 가상 데이터”, 이름과 역할(내 정보), 로그아웃.
 * 메뉴 줄: 쓸 수 있는 메뉴만 차례대로 알약 모양. 860px 이하에서는 ☰ 단추를 누르면 전환 칸과 메뉴가 세로로 펼쳐진다.
 * 전환 칸은 관리자에게만 보이고, 쓸 수 있는 관리자 메뉴가 없으면 “관리자 화면”을, 쓸 수 있는 사용자 메뉴가 없으면
 * “사용자 화면”을 숨긴다(Q-94, Q-117, Q-120).
 * 860px 이하에서 굴리면 첫 줄(로고·로그아웃·☰)과 펼친 메뉴는 위에 붙어 남고, 둘째 줄(표시·계정)은 함께 올라간다(Q-198).
 * 그래서 표시·계정은 넓은 화면용(첫 줄 안)과 좁은 화면용(둘째 줄) 두 벌을 그리고 CSS로 하나만 보인다.
 */
export function Header({ me, area, currentMenu, menuOpen, onMenuToggle, onMenuClose }: HeaderProps) {
  const logout = useLogout()
  useCountOnPath(me, area)
  const navMenus = me.menus.filter((menu) => menu.in_nav && menu.path)
  const firstPath = (which: 'USER' | 'ADMIN') => navMenus.find((menu) => menu.area === which)?.path
  const switches =
    me.user.role === 'USER'
      ? []
      : ([
          { area: 'USER', name: '사용자 화면', path: firstPath('USER') },
          { area: 'ADMIN', name: '관리자 화면', path: firstPath('ADMIN') },
        ] as const).filter((item) => item.path)
  const navRef = useRef<HTMLElement>(null)
  const menusWidthRef = useRef(0)
  const headerRef = useRef<HTMLElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  // 굴린 채로 ☰를 열었는지. 그러면 펼친 메뉴는 본문을 밀지 않고 첫 줄 아래에 겹쳐 뜬다(styles.css의 data-menu-over).
  // 열 때 한 번 정하고 닫을 때까지 그대로 둔다(연 뒤 굴려도 메뉴가 흐름에 들어갔다 나왔다 하지 않게. 사용자 입장 QA 2차 P-2).
  const [over, setOver] = useState(false)

  // 메뉴가 한 줄에 다 들어가지 않으면 옆으로 밀어 본다. 처음 그릴 때, 메뉴를 바꿀 때, 메뉴 줄의 크기가 바뀔 때
  // 현재 메뉴가 보이게 밀어 둔다(설계 5.2절). 세로로 펼친 메뉴(860px 이하)에서는 밀 것이 없어 아무 일도 하지 않는다.
  useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    showCurrent(nav)
    menusWidthRef.current = menusWidth(nav)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => showCurrent(nav))
    observer.observe(nav)
    return () => observer.disconnect()
  }, [currentMenu])

  // 할 일 수는 메뉴를 그린 뒤에 온다. 그 글자로 메뉴의 폭이 달라지면 현재 메뉴가 밀려나므로 다시 보이게 민다
  // (앞 메뉴가 길어져도 밀려난다). 폭이 그대로면 사람이 밀어 둔 자리를 건드리지 않는다.
  const onMenuText = useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const width = menusWidth(nav)
    if (Math.abs(width - menusWidthRef.current) < 0.5) return
    menusWidthRef.current = width
    showCurrent(nav)
  }, [])

  // 가리는 높이(--bar-h)를 띠의 크기가 바뀔 때마다 다시 잰다. 띠가 없어지면 지운다.
  useLayoutEffect(() => {
    const header = headerRef.current
    const main = mainRef.current
    const menu = menuRef.current
    if (!header || !main) return
    const update = () => setCover(header, main, menu)
    update()
    const media = window.matchMedia(NARROW)
    media.addEventListener('change', update)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(main)
    observer?.observe(header)
    if (menu) observer?.observe(menu)
    return () => {
      media.removeEventListener('change', update)
      observer?.disconnect()
      document.documentElement.style.removeProperty('--bar-h')
      document.documentElement.style.removeProperty('--bar-main-h')
    }
  }, [])

  // 메뉴를 펴고 접으면 바로 다시 잰다(ResizeObserver의 알림을 기다리지 않음).
  useLayoutEffect(() => {
    if (headerRef.current && mainRef.current) setCover(headerRef.current, mainRef.current, menuRef.current)
  }, [menuOpen, over])

  // 굴린 뒤에는 위에 붙은 첫 줄 아래에 띠와 같은 선을 긋는다(860px 이하. 맨 위에서는 둘째 줄 아래에 선이 있다).
  useEffect(() => {
    const header = headerRef.current
    if (!header) return
    // className은 React가 다시 쓰므로 data 속성에 둔다.
    const update = () => header.toggleAttribute('data-scrolled', window.scrollY > 0)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])

  // ☰로 펼친 메뉴: Esc는 접고 ☰ 단추로 포커스, 메뉴 목록과 ☰ 단추 밖을 누르면 접는다(Q-198).
  // Esc는 띠 안에 포커스가 있거나 아무 곳에도 없을 때만 받는다(챗봇 창의 Esc는 챗봇 창이 받는다).
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      const target = event.target as Node | null
      if (target !== document.body && !headerRef.current?.contains(target)) return
      event.preventDefault()
      onMenuClose()
      toggleRef.current?.focus()
    }
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (menuRef.current?.contains(target) || toggleRef.current?.contains(target)) return
      onMenuClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPress)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPress)
    }
  }, [menuOpen, onMenuClose])

  const areaSwitch = (where: string) =>
    switches.length > 0 && (
      <nav className={`area-switch ${where}`} aria-label="화면 전환">
        {switches.map((item) => (
          <Link key={item.area} to={item.path ?? '/'} aria-current={item.area === area ? 'true' : undefined} onClick={onMenuClose}>
            {item.name}
          </Link>
        ))}
      </nav>
    )

  // 표시·계정. 넓은 화면은 첫 줄 오른쪽, 860px 이하는 둘째 줄(CSS가 하나만 보인다)
  const who = (where: string) => (
    <div className={`who ${where}`}>
      {/* 모든 결과 화면 위에 늘 보인다(설계 5.2절). */}
      <span className="tag">교육용 가상 데이터</span>
      <Link to="/me" title="내 정보" className="account">
        <span className="avatar" aria-hidden="true">
          <Icon name="user" />
        </span>
        {/* 좁은 창에서 이름이 길면 이름만 줄여 한 줄에 둔다(화면 QA M-14). 글은 그대로 읽힌다. */}
        <span className="account-text">
          <span className="account-name">{me.user.display_name}</span>&nbsp;님 · {ROLE_NAMES[me.user.role]}
        </span>
      </Link>
    </div>
  )

  return (
    <header ref={headerRef} className={menuOpen ? 'topbar menu-open' : 'topbar'} data-menu-over={menuOpen && over ? '' : undefined}>
      {/* 860px 이하에서 위에 붙는 부분: 첫 줄, 로그아웃 오류 */}
      <div ref={mainRef} className="topbar-main">
        <div className="topbar-row wrap">
          <Link className="brand-link" to="/">
            <Brand />
          </Link>
          <div className="top-right">
            {areaSwitch('switch-top')}
            {who('who-wide')}
            <button type="button" className="btn btn-small logout" onClick={logout.run} disabled={logout.busy}>
              로그아웃
            </button>
            <button
              ref={toggleRef}
              type="button"
              className="menu-toggle"
              aria-expanded={menuOpen}
              aria-controls="menu-row"
              aria-label={menuOpen ? '메뉴 닫기' : '메뉴 열기'}
              onClick={() => {
                // 맨 위(굴리지 않음)에서 열면 띠 두 줄 아래에 펼친다(디자인점검 D-15).
                if (!menuOpen) setOver(window.scrollY > 0)
                onMenuToggle()
              }}
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
        <div className="wrap topbar-error">
          <SaveError error={logout.error} onRetry={logout.run} />
        </div>
      </div>
      {/* 펼친 메뉴. 넓은 화면은 띠 아래 가로 메뉴 줄. 860px 이하에서 맨 위에서 열면 띠 두 줄(첫 줄과 둘째 줄) 아래에 펼치고,
          굴린 채 열면 위에 붙은 첫 줄 아래에 겹쳐 뜬다(styles.css의 order·data-menu-over, 디자인점검 D-15).
          Tab 순서는 ☰ 단추 바로 다음이 메뉴다. */}
      <div ref={menuRef} className="menu-row" id="menu-row">
        <div className="wrap">
          {areaSwitch('switch-menu')}
          <nav ref={navRef} className="menubar" aria-label="메뉴">
            {navMenus
              .filter((menu) => menu.area === area)
              .map((menu) => (
                <Link
                  key={menu.code}
                  to={menu.path ?? '/'}
                  aria-current={menu.code === currentMenu ? 'page' : undefined}
                  onClick={onMenuClose}
                >
                  <MenuName menu={menu} onText={onMenuText} />
                </Link>
              ))}
          </nav>
        </div>
      </div>
      {/* 860px 이하의 둘째 줄. 굴리면 본문과 함께 올라간다. */}
      <div className="topbar-info wrap">{who('who-narrow')}</div>
    </header>
  )
}
