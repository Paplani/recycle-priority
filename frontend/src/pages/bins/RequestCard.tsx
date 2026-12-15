import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { fetchBin, type BinDetail } from '../../api/bins.ts'
import { fetchPeriods } from '../../api/dashboard.ts'
import { ApiError, isLoginRequired, toApiError } from '../../api/errors.ts'
import { createInspection } from '../../api/inspections.ts'
import { MESSAGES } from '../../api/messages.ts'
import { useCan, useMe } from '../../auth/session.ts'
import { Field, SaveError } from '../../components/form.tsx'
import { TraceId } from '../../components/states.tsx'
import { myRequestFacts } from '../../lib/bins.ts'
import { binPath } from '../../lib/dashboard.ts'
import {
  currentStatusText,
  draftFromState,
  isNewerResult,
  REQUESTS_PATH,
  requestFormState,
  requestLanded,
  showsRequestCard,
  type RequestDraftState,
} from '../../lib/inspections.ts'
import { useEditedFields } from '../../lib/useEditedFields.ts'
import { useSubmit } from '../../lib/useSubmit.ts'
import { INSPECTIONS_KEY } from '../inspections/queries.ts'
import { ReasonHint } from '../../components/ReasonHint.tsx'

/**
 * 수거함 상세의 점검 요청 (설계 5.3절, FR-13). 사용자만 보이고, 가장 최근 기간에서만 요청한다(Q-41·95).
 * 자기 요청의 처리 상태·결과와 요청 사유·처리 이유를 센서 상태와 따로 보인다. 끝난 요청도 보인다(Q-154).
 * 점검 요청 메뉴를 쓸 수 없으면 칸을 통째로 숨긴다(Q-179). 그때 서버는 `my_request`를 null로 준다.
 */
export function RequestCard({ data }: { data: BinDetail }) {
  const isUser = useMe().data?.user.role === 'USER'
  const can = useCan('INSPECTIONS')
  const [notice, setNotice] = useState<string>()
  // 409 DUPLICATE_REQUEST 뒤 위쪽 내 요청만 다시 부른다(Q-207, 오류점검 R-39). 다시 부르면 처리 중인 요청이 보여
  // 칸이 “요청할 수 없음”으로 바뀌므로, 그 수거함·기간에서는 쓴 사유와 문구가 든 폼을 그대로 둔다.
  const [heldFor, setHeldFor] = useState<string>()
  if (!showsRequestCard({ isUser, canAccess: can('ACCESS'), canRead: can('READ') })) return null
  const request = data.my_request
  const state = requestFormState({
    isUser,
    canCreate: can('CREATE'),
    isLatestPeriod: data.is_latest_period,
    myStatus: request?.status ?? null,
  })
  const formKey = `${data.bin_id}|${data.period.start}`
  const held = state === 'OPEN' && heldFor === formKey

  return (
    <section className="card" aria-labelledby="my-request">
      <h2 id="my-request">내 점검 요청</h2>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {request === null ? (
        <p className="sub">없음</p>
      ) : (
        <dl className="facts">
          {myRequestFacts(request).map(([label, value]) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd className="pre">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {state === 'NOT_LATEST' && (
        <p className="sub">
          점검 요청은 가장 최근 기간에서만 할 수 있습니다.{' '}
          <Link to={`/bins/${encodeURIComponent(data.bin_id)}`}>가장 최근 기간 보기</Link>
        </p>
      )}
      {state === 'OPEN' && !held && (
        <p className="sub">
          처리 중인 요청이 있어 새로 요청할 수 없습니다.{' '}
          {can('READ') && <Link to={REQUESTS_PATH}>내 점검 요청 보기</Link>}
        </p>
      )}
      {(state === 'FORM' || held) && (
        <RequestForm
          key={formKey}
          data={data}
          onDone={(message) => setNotice(message)}
          onStart={() => setNotice(undefined)}
          onDuplicate={() => setHeldFor(formKey)}
        />
      )}
    </section>
  )
}

interface FormProps {
  data: BinDetail
  /** 요청이 들어감. 보일 문구(저장 성공은 “점검을 요청했습니다”, 지금 상태 확인으로 안 것은 “저장됐습니다”) */
  onDone: (message: string) => void
  onStart: () => void
  /** 409 DUPLICATE_REQUEST를 받음. 위쪽 내 요청을 다시 부르는 동안과 그 뒤에도 폼을 남긴다(Q-207). */
  onDuplicate: () => void
}

/** 사유 하나(1~500자, Q-23). 실패해도 쓴 사유는 남긴다. 저절로 다시 보내지 않는다. */
function RequestForm({ data, onDone, onStart, onDuplicate }: FormProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const client = useQueryClient()
  // 지난 기간에서 쓰다가 새 결과로 왔으면 쓴 사유를 이어 받는다(Q-105).
  const [reason, setReason] = useState(() => draftFromState(location.state))
  const [moveError, setMoveError] = useState<ApiError>()
  const [moving, setMoving] = useState(false)

  // 마지막으로 보낸 사유와 그때 화면에 있던 내 요청 번호. “지금 상태 확인”이 견준다(재E4-1).
  const sent = useRef<{ reason: string; before: number | null }>(undefined)
  const checking = useRef(false)
  const [notSaved, setNotSaved] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)

  // 수거함 상세의 내 요청을 다시 부른다. 주소의 ID 글자가 다를 수 있어 상세 전체를 부른다.
  const detailKey = ['bins', 'detail']
  const submit = useSubmit(
    async () => {
      onStart()
      setMoveError(undefined)
      setNotSaved(false)
      setCheckFailed(false)
      sent.current = { reason, before: data.my_request?.id ?? null }
      await createInspection(data.bin_id, data.period.start, reason)
      sent.current = undefined
      setReason('')
      onDone('점검을 요청했습니다')
      await Promise.all([
        client.invalidateQueries({ queryKey: detailKey }),
        client.invalidateQueries({ queryKey: INSPECTIONS_KEY }),
      ])
    },
    (error) => {
      // 이미 처리 중인 요청: 위쪽 정보(내 점검 요청)만 다시 부르고 쓴 사유는 둔다(요구사항 6절, Q-207).
      if (error.status === 409 && error.code === 'DUPLICATE_REQUEST') {
        onDuplicate()
        void client.invalidateQueries({ queryKey: detailKey })
      }
    },
  )

  // 사유 칸을 고치면 그 칸의 앞 오류 문구를 지운다(재E4-6).
  const edited = useEditedFields(submit.error)

  /**
   * 답을 못 받은 뒤 “지금 상태 확인”(재E4-1, Q-203, 설계 5.2절): 이 수거함의 지금 상세를 따로 불러와
   * 보낸 요청이 들어갔으면 사유 칸을 비우고 “저장됐습니다”, 아니면 저장 경고를 지우고 쓴 사유를 둔 채
   * “저장되지 않았습니다. 다시 저장해 주세요”. 불러오지 못하면 저장 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”.
   * 화면의 조회를 다시 부르지 않고 따로 묻는다(실패해도 새로고침 실패 알림이 겹치지 않게, 경고는 하나만).
   */
  async function check() {
    const asked = sent.current
    if (!asked || checking.current) return
    checking.current = true
    setCheckFailed(false)
    try {
      const now = await fetchBin(data.bin_id, data.period.start, {})
      if (now.result_state !== 'OK') {
        // 반영된 결과가 없어져 지금 요청을 볼 수 없다. 들어갔는지 모르므로 불러오지 못한 것으로 둔다.
        setCheckFailed(true)
        return
      }
      const landed = requestLanded(asked.before, asked.reason, now.my_request)
      // 화면의 상세(내 점검 요청)를 지금 값으로 바꾼다. 주소의 ID 글자가 달라도 같은 수거함·기간이면 바꾼다.
      client.setQueriesData<BinDetail>(
        {
          predicate: (query) => {
            const [area, kind] = query.queryKey
            const shown = query.state.data as BinDetail | undefined
            return area === 'bins' && kind === 'detail' && shown?.result_state === 'OK' && shown.bin_id === now.bin_id && shown.period.start === now.period.start
          },
        },
        now,
      )
      sent.current = undefined
      submit.reset()
      if (landed) {
        setReason('')
        onDone(MESSAGES.CHECK_SAVED)
        void client.invalidateQueries({ queryKey: INSPECTIONS_KEY })
      } else {
        setNotSaved(true)
      }
    } catch (cause) {
      if (isLoginRequired(toApiError(cause))) return // 로그인 화면으로 가는 중
      setCheckFailed(true)
    } finally {
      checking.current = false
    }
  }

  /** 가장 새 기간의 상세로 간다. 쓴 사유를 함께 넘긴다. */
  async function goNewest() {
    if (moving) return
    setMoving(true)
    setMoveError(undefined)
    try {
      const periods = await fetchPeriods({})
      const newest = periods[0]?.start
      if (!newest) {
        setMoveError(new ApiError(0, 'NO_RESULT', { message: MESSAGES.NO_RESULT }))
        return
      }
      const state: RequestDraftState = { requestDraft: reason }
      await navigate(binPath(newest, data.bin_id), { state })
    } catch (cause) {
      setMoveError(toApiError(cause))
    } finally {
      setMoving(false)
    }
  }

  return (
    <form onSubmit={submit.onSubmit} noValidate>
      <Field label="점검 요청 사유" name="reason" error={edited.errorFor('reason')} hint={<ReasonHint note="1~500자" reason={reason} />}>
        {(props) => (
          <textarea
            {...props}
            rows={4}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value)
              edited.edit('reason')
            }}
          />
        )}
      </Field>
      <SaveError
        error={submit.error}
        fields={['reason']}
        onRetry={submit.run}
        onReload={() => void check()}
        reloadFailed={checkFailed}
        currentText={currentStatusText}
      />
      {notSaved && (
        <p className="notice notice-warn" role="alert">
          {MESSAGES.CHECK_NOT_SAVED}
        </p>
      )}
      {isNewerResult(submit.error) && (
        <div className="buttons error-action">
          <button type="button" className="btn btn-small" onClick={() => void goNewest()} disabled={moving}>
            새 결과 보기
          </button>
        </div>
      )}
      {moveError && (
        <p className="notice notice-warn" role="alert">
          <span>{moveError.message}</span>
          <TraceId error={moveError} />
        </p>
      )}
      <div className="buttons">
        <button className="btn" disabled={submit.busy}>
          {submit.busy ? '요청하는 중' : '점검 요청'}
        </button>
      </div>
    </form>
  )
}
