import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import { setLeaveGuard } from './leaveGuard.ts'

interface LeaveCheckOptions {
  /** 떠나면 잃는 것이 있는지. 있으면 먼저 묻는다. */
  dirty: boolean
  /** 로그아웃하기 전에 정리한다. */
  discard: () => Promise<void>
  /** 로그인이 이미 끝났다. */
  forget: () => void
}

/**
 * 다른 화면으로 가기, 새로고침, 창 닫기, 로그아웃을 미리 알린다.
 * 새로고침과 창 닫기에서는 브라우저가 정한 글이 나온다.
 */
export function useLeaveCheck({ dirty, discard, forget }: LeaveCheckOptions) {
  const [answer, setAnswer] = useState<{ give: (leave: boolean) => void } | null>(null)
  const forgotten = useRef(false)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !forgotten.current && currentLocation.pathname !== nextLocation.pathname,
  )

  const ask = useEffectEvent(async () => {
    if (dirty) {
      const leave = await new Promise<boolean>((give) => setAnswer({ give }))
      setAnswer(null)
      if (!leave) return false
    }
    await discard()
    return true
  })
  const onForget = useEffectEvent(() => {
    forgotten.current = true
    forget()
  })

  useEffect(() => {
    forgotten.current = false
    return setLeaveGuard({ ask: () => ask(), forget: () => onForget() })
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return {
    asking: answer !== null || blocker.state === 'blocked',
    stay: () => {
      answer?.give(false)
      if (blocker.state === 'blocked') blocker.reset()
    },
    leave: () => {
      answer?.give(true)
      if (blocker.state === 'blocked') blocker.proceed()
    },
  }
}
