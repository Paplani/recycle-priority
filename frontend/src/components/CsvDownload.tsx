import { useEffect, useRef, useState } from 'react'
import type { Download } from '../api/client.ts'
import { toApiError, type ApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import type { MenuCode } from '../api/types.ts'
import { dropDownload, useCan } from '../auth/session.ts'
import { csvNotes, isResultChanged, receiveCsv } from '../lib/csvDownload.ts'
import { saveBlob } from '../lib/saveBlob.ts'
import { LeaveDialog } from './LeaveDialog.tsx'
import { TraceId } from './states.tsx'

interface CsvDownloadOptions {
  menu: MenuCode
  /** 지금 걸린 조건(쪽은 빼고). 바뀌면 문구를 지운다. 쪽만 옮기면 그대로 둔다. */
  conditionKey: string
  /** 보이는 목록의 전체 건수. 목록이 없으면 undefined */
  total: number | undefined
  /** 보이는 목록을 받은 시각 */
  listAt: number
  /** 지금 조건으로 받는다. 보내는 때의 값을 쓴다. */
  send: () => Promise<Download>
  /** 받을 수 없는 까닭이 따로 있음(목록: 기간 목록을 받지 못해 가장 최근 기간을 모름, Q-292). 문구는 없다. */
  blocked?: boolean
  /** 받기 전에 물을 글(지난 기간, Q-250). 없으면 묻지 않는다. */
  question?: string | null
  /** 409 RESULT_CHANGED 뒤 목록을 다시 불러온다. */
  reload?: () => Promise<unknown>
}

/**
 * “CSV 받기”의 상태(설계 5.2절 “CSV 받기 공통”, FR-33). 화면이 들고 있어, 409 뒤 쪽이 바뀌어 표를 새로 그려도 문구가 남는다.
 * 받는 동안 두 번 보내지 않는다. 저절로 다시 보내지 않는다.
 */
export function useCsvDownload(options: CsvDownloadOptions) {
  const { menu, conditionKey, total, listAt, send, blocked = false, question = null, reload } = options
  const allowed = useCan(menu)('DOWNLOAD')
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  // 서버가 0줄이라고 한 시각. 그 뒤에 목록을 다시 받으면 목록의 건수를 따른다.
  const [emptyAt, setEmptyAt] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)

  // 조건이 바뀌면 앞 조건의 문구·확인창을 거둔다.
  const [key, setKey] = useState(conditionKey)
  if (key !== conditionKey) {
    setKey(conditionKey)
    setError(null)
    setEmptyAt(null)
    setAsking(false)
  }
  const keyNow = useRef(conditionKey)
  useEffect(() => {
    keyNow.current = conditionKey
  }, [conditionKey])

  const empty = total === 0 || (emptyAt !== null && listAt <= emptyAt)

  async function receive() {
    if (running.current) return
    running.current = true
    const sentKey = conditionKey
    setBusy(true)
    setError(null)
    try {
      const answer = await receiveCsv(send())
      if (answer.kind === 'file') saveBlob(answer.blob, answer.name)
      else if (keyNow.current === sentKey) setEmptyAt(Date.now())
    } catch (cause) {
      const failure = toApiError(cause)
      // 403은 다시 받은 메뉴로 가른다. 조회까지 없어졌으면 Layout이 화면을 바꾼다(Q-220).
      const stays = failure.status !== 403 || (await dropDownload(menu))
      // 그사이 조건을 바꿨으면 앞 조건의 문구는 보이지 않고, 새 조건의 목록은 이미 새로 불렀다.
      if (!stays || keyNow.current !== sentKey) return
      setError(failure)
      if (isResultChanged(failure)) await reload?.()
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return {
    allowed,
    disabled: busy || blocked || empty,
    busy,
    notes: csvNotes({ allowed, empty, error }),
    question,
    asking,
    /** 단추. 지난 기간이면 먼저 묻는다. */
    press: () => {
      setError(null)
      if (question !== null) setAsking(true)
      else void receive()
    },
    cancel: () => setAsking(false),
    confirm: () => {
      setAsking(false)
      void receive()
    },
    /** “다시 시도”. 확인창을 다시 띄우지 않고 같은 조건으로 받는다(Q-290). */
    retry: () => void receive(),
  }
}

/** “CSV 받기” 단추, 그 옆 문구, 지난 기간 확인창. 결과 줄을 보일 때만 그린다(부르는 화면이 정함). */
export function CsvDownload({ csv }: { csv: ReturnType<typeof useCsvDownload> }) {
  const { allowed, notes } = csv
  if (!allowed && notes.error === null) return null
  return (
    <div className="csv-download">
      {allowed && (
        <button type="button" className="btn btn-small" onClick={csv.press} disabled={csv.disabled}>
          CSV 받기
        </button>
      )}
      {(notes.error || notes.noRows) && (
        <div className="csv-notes">
          {notes.error && (
            <div className="csv-error" role="alert">
              <span>{notes.error.message}</span>
              {notes.canRetry && (
                <button type="button" className="btn btn-small" onClick={csv.retry} disabled={csv.disabled}>
                  다시 시도
                </button>
              )}
              <TraceId error={notes.error} />
            </div>
          )}
          {notes.noRows && (
            <p className="csv-empty" role="status">
              {MESSAGES.CSV_NO_ROWS}
            </p>
          )}
        </div>
      )}
      <LeaveDialog
        open={csv.asking}
        title={csv.question ?? ''}
        text=""
        stayText="취소"
        leaveText="받기"
        onStay={csv.cancel}
        onLeave={csv.confirm}
      />
    </div>
  )
}
