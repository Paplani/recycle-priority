import { useEffect, useRef } from 'react'

/** 화면이 열려 있는 동안 1분마다 부른다. */
export function useEveryMinute(work: () => void): void {
  const latest = useRef(work)
  useEffect(() => {
    latest.current = work
  })
  useEffect(() => {
    const timer = setInterval(() => latest.current(), 60_000)
    return () => clearInterval(timer)
  }, [])
}
