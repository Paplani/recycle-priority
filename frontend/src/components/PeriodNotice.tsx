// “그 기간의 결과가 없어 가장 최근 기간을 보여 줍니다.” 알림 (설계 5.2절, 2026-12-09 Q-205).
// 주소로 연 때의 것이라 사람이 새로 조회하면 지운다(재E3-6).
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { MESSAGES } from '../api/messages.ts'
import { arrivedByFallback, nextFallback } from '../lib/periodGate.ts'

interface PeriodFallbackValue {
  shown: boolean
  /** 사람이 새로 조회했을 때 알림을 지운다(재E3-6). 같은 기간이어도 지운다. */
  dismiss: () => void
}

const PeriodFallbackContext = createContext<PeriodFallbackValue>({ shown: false, dismiss: () => {} })

/**
 * 지금 기간이 반영되지 않은 기간 대신 옮겨 온 가장 새 기간인지. 다른 기간을 고르거나 사람이 새로 조회하면(dismiss) false가 된다.
 * 지운 뒤에는 같은 주소(옮겨 올 때 붙인 표시가 남은 주소)에서 다시 보이지 않는다.
 */
export function usePeriodFallback(period: string): PeriodFallbackValue {
  const location = useLocation()
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const arrived = arrivedByFallback(location.state) && location.key !== dismissedKey
  const [remembered, setRemembered] = useState<string | null>(null)
  const next = nextFallback(arrived, remembered, period)
  if (next !== remembered) setRemembered(next)
  const dismiss = useCallback(() => {
    setRemembered(null)
    setDismissedKey(location.key)
  }, [location.key])
  return { shown: next !== null, dismiss }
}

/** 화면이 “조회”할 때 부른다. PeriodFallbackProvider 밖이면 아무 일도 하지 않는다. */
export function useDismissPeriodFallback(): () => void {
  return useContext(PeriodFallbackContext).dismiss
}

/** 아래 화면의 제목 줄 밑(Page)에 알림을 보이게 한다. */
export function PeriodFallbackProvider({ period, children }: { period: string; children: ReactNode }) {
  const value = usePeriodFallback(period)
  return <PeriodFallbackContext.Provider value={value}>{children}</PeriodFallbackContext.Provider>
}

/** Page가 제목 줄 밑에 둔다. PeriodFallbackProvider 밖(관리자 화면 등)에서는 아무것도 보이지 않는다. */
export function PeriodFallbackNotice() {
  if (!useContext(PeriodFallbackContext).shown) return null
  return (
    <p className="notice" role="status">
      {MESSAGES.PERIOD_FALLBACK}
    </p>
  )
}
