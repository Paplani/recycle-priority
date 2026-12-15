import { useEffect, useRef, useState } from 'react'
import { toApiError, type ApiError } from '../../../api/errors.ts'
import { MESSAGES } from '../../../api/messages.ts'
import {
  applyBundle,
  cancelBundle,
  createBundle,
  discardBundle,
  fetchBundle,
  uploadFile,
  type Bundle,
  type Period,
  type ResultKind,
} from '../../../api/results.ts'
import { queryClient } from '../../../lib/queryClient.ts'
import {
  applyFailure,
  assertReadable,
  bundleGone,
  closedMessage,
  droppedFileId,
  EMPTY_SLOT,
  goesOnAfter,
  goneMessage,
  mustChooseAgain,
  rejected,
  rememberCodes,
  shownBundle,
  slotReady,
  uploadCheckText,
  uploadDropped,
  uploadLanded,
  type Rejection,
  type Slot,
} from '../../../lib/results.ts'

export const RESULTS_KEY = ['results']

type Work = 'upload' | 'apply' | 'cancel' | 'check'

interface Notice {
  text: string
  good: boolean
  /** “올라갔습니다”인데 새 파일이 오류여서 앞의 통과 파일도 버렸으면 그 종류. 아래에 버렸다는 글을 경고색으로(2026-12-10 Q-228) */
  dropped?: ResultKind | null
}

/** 다음 파일을 골라 올릴 수 있게 칸을 비운다. */
function emptied(slots: Slot[]): Slot[] {
  return slots.map((slot) => ({ ...EMPTY_SLOT, inputKey: slot.inputKey + 1 }))
}

/**
 * 올리는 묶음 하나. 탭을 옮겨도 남도록 화면(ResultsPage)이 들고 있는다.
 * 화면을 열 때 새 묶음을 만들어 앞에 남은 것을 버리고, 화면을 떠날 때 지금 것을 버린다(설계 3.3절).
 */
export function useResultBundle(canCreate: boolean) {
  const [slots, setSlots] = useState<Slot[]>([EMPTY_SLOT, EMPTY_SLOT])
  const [bundle, setBundle] = useState<Bundle | null>(null)
  /** 이 묶음에 파일을 보낸 적이 있는지. 있으면 나갈 때 묻는다. */
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState<Work | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [openError, setOpenError] = useState<ApiError | null>(null)
  const [checkError, setCheckError] = useState<ApiError | null>(null)
  const [applyError, setApplyError] = useState<ApiError | null>(null)
  const [cancelError, setCancelError] = useState<ApiError | null>(null)
  /** 같은 종류를 다시 올려 오류가 나서 서버가 버린 앞 파일(Q-137). 다시 불러오지 못해도 쓸 수 있는 것처럼 보이지 않게 한다. */
  const [dropped, setDropped] = useState<number[]>([])
  /** 오류 파일마다 검사 오류의 코드(Q-149). 파일 하나로 끝나는 오류면 오류 줄 CSV 단추를 보이지 않는다. */
  const [fileCodes, setFileCodes] = useState<Record<number, string>>({})
  /**
   * 올리기·반영의 답을 못 받은 뒤 “지금 상태 확인”의 결론(2026-12-10 Q-215). 저장 경고가 있던 자리에 보인다:
   * 칸마다(올리기)와 반영·취소 줄(반영). “반영했습니다 (기간)”은 지금처럼 맨 위 알림(notice)이다.
   */
  const [slotChecks, setSlotChecks] = useState<Record<number, Notice>>({})
  const [applyCheck, setApplyCheck] = useState<Notice | null>(null)
  /** “지금 상태 확인”도 실패함. 저장 경고와 단추를 그대로 두고 그 아래 한 줄(Q-203·Q-215) */
  const [checkFailed, setCheckFailed] = useState(false)

  const bundleId = useRef<number | null>(null)
  const opening = useRef<Promise<number> | null>(null)
  const working = useRef(false)
  const closed = useRef(false)

  function patchSlot(index: number, part: Partial<Slot>) {
    setSlots((old) => old.map((slot, at) => (at === index ? { ...slot, ...part } : slot)))
  }

  /** 사람이 칸을 바꿈. 그 칸의 “지금 상태 확인” 결론은 지운다. */
  function editSlot(index: number, part: Partial<Slot>) {
    patchSlot(index, part)
    setSlotChecks((old) => {
      if (!(index in old)) return old
      const { [index]: _, ...rest } = old
      return rest
    })
  }

  function clearChecks() {
    setSlotChecks({})
    setApplyCheck(null)
    setCheckFailed(false)
  }

  function clearErrors() {
    setOpenError(null)
    setCheckError(null)
    setApplyError(null)
    setCancelError(null)
  }

  function reset() {
    bundleId.current = null
    setBundle(null)
    setSent(false)
    setDropped([])
    setFileCodes({})
    setSlots(emptied)
    clearErrors()
    clearChecks()
  }

  function startOver(text: string, good = false) {
    reset()
    setNotice({ text, good })
  }

  function reloadResults() {
    void queryClient.invalidateQueries({ queryKey: RESULTS_KEY })
  }

  function ensureBundle(): Promise<number> {
    if (bundleId.current !== null) return Promise.resolve(bundleId.current)
    opening.current ??= createBundle()
      .then(({ id }) => {
        if (closed.current) void discardBundle(id)
        else bundleId.current = id
        return id
      })
      .finally(() => {
        opening.current = null
      })
    return opening.current
  }

  async function open() {
    setOpenError(null)
    try {
      await ensureBundle()
    } catch (cause) {
      setOpenError(toApiError(cause))
    }
  }

  /** 답을 기다리지 않고 버린다. 화면은 그대로 둔다. */
  function discard(): Promise<void> {
    const id = bundleId.current
    bundleId.current = null
    return id === null ? Promise.resolve() : discardBundle(id)
  }

  useEffect(() => {
    if (!canCreate) return
    closed.current = false
    // 개발 모드는 화면을 두 번 연다. 묶음을 두 번 만들지 않게 한 박자 늦춘다.
    const timer = setTimeout(() => void open(), 0)
    function onPageHide() {
      void discard()
    }
    function onPageShow(event: PageTransitionEvent) {
      // 뒤로 가기로 옛 화면이 되살아나면 묶음은 이미 버린 것이다.
      if (!event.persisted) return
      reset()
      void open()
    }
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      closed.current = true
      void discard()
      reset()
    }
  }, [canCreate])

  async function run(work: Work, job: () => Promise<void>) {
    if (working.current) return
    working.current = true
    setBusy(work)
    setNotice(null)
    clearChecks()
    try {
      await job()
    } finally {
      working.current = false
      setBusy(null)
    }
  }

  /**
   * 서버에 있는 묶음을 다시 불러온다. 이미 끝난 묶음이면 처음으로 돌아가고 null을 준다.
   * 사람이 누른 “지금 상태 확인”(byCheck)이 실패하면 따로 알리지 않고 저장 경고 아래 한 줄로 보인다(경고는 하나만, Q-203·Q-215).
   */
  async function refresh(byCheck = false): Promise<Bundle | null> {
    const id = bundleId.current
    if (id === null) return null
    setCheckError(null)
    try {
      const next = await fetchBundle(id)
      if (bundleId.current !== id) return null // 그사이에 화면을 떠났다
      if (next.status === 'APPLIED') {
        onApplied(false, next.period)
        return null
      }
      const message = closedMessage(next)
      if (message) {
        startOver(message)
        reloadResults()
        return null
      }
      setBundle(next)
      return next
    } catch (cause) {
      const error = toApiError(cause)
      if (bundleGone(error)) startOver(goneMessage(error))
      else if (byCheck) setCheckFailed(true)
      else setCheckError(error)
      return null
    }
  }

  /** 다시 불러온 묶음에서 오류 파일의 코드를 맞춘다. 다시 불러오지 못했으면(null) 답에 파일 번호가 있는 것만 맞춘다. */
  function remember(next: Bundle | null, rejections: Rejection[]) {
    if (rejections.length > 0) setFileCodes((old) => rememberCodes(old, next, rejections))
  }

  function onApplied(already: boolean, period: Period | null) {
    const when = period ? ` (${period.start} ~ ${period.end})` : ''
    startOver((already ? MESSAGES.ALREADY_APPLIED : '반영했습니다') + when, true)
    reloadResults()
  }

  function upload() {
    return run('upload', async () => {
      clearErrors()
      let changed = false
      const rejections: Rejection[] = []
      for (const [index, slot] of slots.entries()) {
        if (!slotReady(slot)) continue
        let reached = false
        try {
          patchSlot(index, { error: null, dropped: null })
          await assertReadable(slot.file)
          const id = await ensureBundle()
          if (closed.current) return
          setSent(true)
          reached = true
          await uploadFile(id, slot.kind, slot.pin, slot.file)
          changed = true
          patchSlot(index, { file: null, inputKey: slot.inputKey + 1 })
        } catch (cause) {
          const error = toApiError(cause)
          if (bundleGone(error)) {
            startOver(error.message)
            return
          }
          // 서버까지 간 파일이 거절되면 같은 종류의 앞 파일도 버려진다(Q-137).
          const gone = reached ? droppedFileId(bundle, slot.kind, error) : null
          if (gone !== null) setDropped((old) => [...old, gone])
          // 앞의 통과 파일도 버렸으면 오류 문구 위에 그 글(Q-228)
          patchSlot(index, {
            error,
            dropped: gone !== null ? slot.kind : null,
            ...(mustChooseAgain(error) && { file: null, inputKey: slot.inputKey + 1 }),
          })
          if (rejected(error)) {
            changed = true
            rejections.push({ kind: slot.kind, error })
          }
          if (!goesOnAfter(error)) break
        }
      }
      if (changed) remember(await refresh(), rejections)
    })
  }

  function apply() {
    return run('apply', async () => {
      const id = bundleId.current
      if (id === null) return
      setApplyError(null)
      setCancelError(null)
      try {
        const result = await applyBundle(id)
        onApplied(result.already_applied, result.period)
      } catch (cause) {
        const error = toApiError(cause)
        // 묶음이 없어짐(BUNDLE_EXPIRED·다른 창에서 버린 BUNDLE_REPLACED, Q-207)과 늦게 반영한 쪽(STALE_UPLOAD)은 서버 문구로 알리고 칸을 비운다.
        if (bundleGone(error) || error.code === 'STALE_UPLOAD') {
          startOver(error.message)
          reloadResults()
          return
        }
        // 서버 오류(500)면 “지금 반영된 결과는 그대로입니다.”를 붙인다. 머물고 올린 파일은 그대로(Q-202)
        setApplyError(applyFailure(error))
        if (rejected(error)) remember(await refresh(), [{ error }])
      }
    })
  }

  function cancel() {
    return run('cancel', async () => {
      const id = bundleId.current
      setCancelError(null)
      try {
        if (id !== null) await cancelBundle(id)
        startOver('취소했습니다. 올린 파일을 버렸습니다', true)
      } catch (cause) {
        const error = toApiError(cause)
        if (bundleGone(error)) startOver(error.message)
        else setCancelError(error)
      }
    })
  }

  /**
   * 답을 받지 못한 뒤, 사람이 눌러 지금 상태를 확인한다. 저장 경고를 지우고 결론을 보인다(2026-12-10 Q-215):
   * 올리기는 “올라갔습니다” / “올라가지 않았습니다. 다시 올려 주세요”, 반영이 들어갔으면 “반영했습니다 (기간)”(refresh가 처리),
   * 아니면 “반영되지 않았습니다. 다시 반영해 주세요”. 확인도 실패하면 경고와 단추를 두고 “지금 상태를 불러오지 못했습니다”.
   */
  function check() {
    return run('check', async () => {
      const before = bundle
      const applyUnknown = applyError?.code === 'RESULT_UNKNOWN'
      const next = await refresh(true)
      if (next === null) return
      setApplyError(null)
      setCancelError(null)
      if (applyUnknown) setApplyCheck({ text: MESSAGES.CHECK_NOT_APPLIED, good: false })
      const checks: Record<number, Notice> = {}
      slots.forEach((slot, index) => {
        if (slot.error?.code === 'RESULT_UNKNOWN') {
          const landed = uploadLanded(before, next, slot.kind)
          // 이미 버린 줄 아는 파일(dropped)은 앞의 통과 파일로 보지 않는다.
          const gone = landed ? uploadDropped(shownBundle(before, dropped), next, slot.kind) : null
          checks[index] = { text: uploadCheckText(landed), good: landed, dropped: gone }
        }
      })
      setSlotChecks(checks)
      setSlots((old) =>
        old.map((slot) => {
          if (slot.error?.code !== 'RESULT_UNKNOWN') return slot
          const landed = uploadLanded(before, next, slot.kind)
          return { ...slot, error: null, ...(landed && { file: null, inputKey: slot.inputKey + 1 }) }
        }),
      )
    })
  }

  /** 로그아웃하기 전에 버린다. 로그아웃에 실패해도 화면은 빈 채로 남는다. */
  async function discardNow() {
    const done = discard()
    reset()
    await done
  }

  /** 로그인이 이미 끝나서 버리라고 보낼 수 없다. */
  function forget() {
    bundleId.current = null
    setSent(false)
  }

  return {
    slots,
    patchSlot: editSlot,
    bundle: shownBundle(bundle, dropped),
    fileCodes,
    dirty: sent,
    busy,
    notice,
    openError,
    checkError,
    applyError,
    cancelError,
    slotChecks,
    applyCheck,
    checkFailed,
    open: () => void open(),
    upload: () => void upload(),
    apply: () => void apply(),
    cancel: () => void cancel(),
    check: () => void check(),
    discardNow,
    forget,
  }
}

export type ResultBundle = ReturnType<typeof useResultBundle>
