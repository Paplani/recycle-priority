import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router'

// 주소(location.key)마다 보던 높이. 이 창 안에서만 쓴다.
const heights = new Map<string, number>()

function currentKey(): string | undefined {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null && 'key' in state ? String(state.key) : undefined
}

/**
 * 상세에 다녀와도 보던 높이로 돌아온다(설계 5.2절).
 * ScrollRestoration은 화면을 그린 바로 뒤에 되돌린다. 값을 아직 받지 못해 화면이 짧으면 끝까지 못 가므로,
 * 값을 그린 뒤(ready) 한 번 더 되돌린다. 되돌리기 전에는 높이를 적지 않는다(짧은 화면의 높이로 덮지 않게).
 */
export function useKeepScroll(ready: boolean): void {
  const { key } = useLocation()
  const type = useNavigationType()
  const restored = useRef<string | null>(null)

  useLayoutEffect(() => {
    if (!ready || restored.current === key) return
    restored.current = key
    const saved = heights.get(key)
    if (type === 'POP' && saved !== undefined && Math.abs(window.scrollY - saved) > 1) window.scrollTo(0, saved)
  }, [ready, key, type])

  useEffect(() => {
    function save() {
      // 다른 주소로 넘어간 뒤에 온 스크롤은 이 주소의 것이 아니다.
      if (restored.current === key && currentKey() === key) heights.set(key, window.scrollY)
    }
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [key])
}
