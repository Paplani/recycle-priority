import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toApiError, type ApiError } from '../api/errors.ts'

/** 폼 보내기. 보내는 동안 또 누른 것은 무시한다. 저절로 다시 보내지 않는다. */
export function useSubmit(work: () => Promise<void>, onFail?: (error: ApiError) => void) {
  const running = useRef(false)
  // 마지막으로 보낸 폼. 입력 오류 뒤 첫 틀린 칸을 찾는다(“다시 시도”로 보낸 것도 같은 폼).
  const form = useRef<HTMLFormElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  // 입력 오류(400·409)면 첫 틀린 칸으로 포커스(Q-204·Q-219, 요구사항 6절 “한 번에 여러 칸이 틀림”).
  // 409는 아이디·이메일 중복처럼 칸이 있는 것. 칸 아래 문구가 그려진 뒤(aria-invalid)에 찾는다.
  // 틀린 칸이 폼에 없으면(칸이 없는 400·409) 포커스를 옮기지 않는다.
  useEffect(() => {
    if (error?.status !== 400 && error?.status !== 409) return
    form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [error])

  async function send() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (cause) {
      const failure = toApiError(cause)
      setError(failure)
      onFail?.(failure)
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const run = () => void send()
  /** 보여 주던 실패를 거둔다(“지금 상태 확인”으로 결론이 난 뒤, Q-203). */
  const reset = () => setError(null)
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    form.current = event.currentTarget
    run()
  }
  return { run, onSubmit, busy, error, reset }
}
