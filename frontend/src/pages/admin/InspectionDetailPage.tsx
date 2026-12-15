import { useQuery } from '@tanstack/react-query'
import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { ApiError, fieldMessage, isLoginRequired, toApiError } from '../../api/errors.ts'
import { MESSAGES } from '../../api/messages.ts'
import { fetchAction, handleAction, type AdminInspectionDetail, type BinSnapshot, type HandleBody } from '../../api/inspections.ts'
import { useCan, useMe } from '../../auth/session.ts'
import { recount } from '../../auth/todoCount.ts'
import { BackToList } from '../../components/BackToList.tsx'
import { MARK_OF_STATE } from '../../components/BinTable.tsx'
import { DataTable } from '../../components/DataTable.tsx'
import { Field, SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { QueryView } from '../../components/states.tsx'
import { StatusMark } from '../../components/StatusMark.tsx'
import {
  ACTIONS_PATH,
  chooseFinishStatus,
  currentStatusText,
  EMPTY_FINISH,
  FINISH_STATUSES,
  finishAfterSave,
  finishBody,
  handleLanded,
  handleStep,
  isConflict,
  keptReasonPlace,
  keptReasonTitle,
  listToReturn,
  logChangeText,
  personText,
  resultChoices,
  resultText,
  START_REASON_NOTE,
  startBody,
  startReasonAfterSave,
  statusText,
  stepOfBody,
  valueRows,
  type ActionsNotice,
  type FinishDraft,
} from '../../lib/inspections.ts'
import { queryClient } from '../../lib/queryClient.ts'
import { useEditedFields } from '../../lib/useEditedFields.ts'
import { useSubmit } from '../../lib/useSubmit.ts'
import { actionOptions, INSPECTIONS_KEY } from '../inspections/queries.ts'
import { ReasonHint } from '../../components/ReasonHint.tsx'

const HANDLE_FIELDS = ['status', 'result', 'reason']

/** 조치 요청 상세 (설계 5.3절, FR-14): 요청할 때 값과 지금 값을 나란히(Q-29), 상태 바꾸기, 처리 기록 */
export function InspectionDetailPage() {
  const { id = '' } = useParams()
  return (
    <Page title="조치 요청 상세">
      <div className="page-tools">
        <BackToList to={ACTIONS_PATH} />
      </div>
      <Detail key={id} id={id} />
    </Page>
  )
}

function Detail({ id }: { id: string }) {
  const query = useQuery(actionOptions(id))
  // 완료·보류에 쓰는 것. 다시 불러와도 지우지 않는다(409 뒤에도 쓴 사유를 남김, 요구사항 6절).
  const [finish, setFinish] = useState<FinishDraft>(EMPTY_FINISH)
  // 검토 시작의 이유(비워도 됨, Q-170). 실패해도 지우지 않는다.
  const [startReason, setStartReason] = useState('')
  // 처리 충돌(409)로 저장되지 않은 쓴 사유. 읽기 글로 둘 때 “(저장되지 않음)”을 붙인다(Q-225). 그 처리를 저장하면 거둔다.
  const [lost, setLost] = useState<LostReasons>(NOTHING_LOST)
  const reload = () => void query.refetch()
  const backToList = useBackToList()
  return (
    <QueryView query={query} listPath={ACTIONS_PATH} onNotFound={backToList}>
      {(detail) => (
        <>
          {/* 배치(설계 5.3절): 왼쪽 요청할 때 값과 지금 값 표, 오른쪽 상태 바꾸기·사유 칸 */}
          <div className="detail-split">
            <div className="detail-main">
              <Summary detail={detail} />
              <Values detail={detail} />
            </div>
            <div className="detail-side">
              <HandlePanel
                detail={detail}
                finish={finish}
                setFinish={setFinish}
                startReason={startReason}
                setStartReason={setStartReason}
                lost={lost}
                setLost={setLost}
                reload={reload}
              />
            </div>
          </div>
          <Logs detail={detail} />
        </>
      )}
    </QueryView>
  )
}

function Summary({ detail }: { detail: AdminInspectionDetail }) {
  return (
    <section className="card">
      <h2>
        요청 {detail.id} · {detail.bin_id} {detail.bin_name}
      </h2>
      <dl className="facts facts-detail">
        <dt>구역</dt>
        <dd>
          {detail.zone_name} {detail.zone_id}
        </dd>
        <dt>요청한 사람</dt>
        <dd>{personText(detail.requester)}</dd>
        <dt>요청 시각</dt>
        <dd>{detail.created_at}</dd>
        <dt>요청 사유</dt>
        <dd className="pre">{detail.reason}</dd>
        <dt>처리 상태</dt>
        <dd>
          <strong>{statusText(detail.status)}</strong>
        </dd>
        <dt>처리 결과</dt>
        <dd>{resultText(detail.result)}</dd>
        <dt>처리 이유</dt>
        <dd className="pre">{detail.handle_reason ?? '–'}</dd>
        <dt>처리한 사람</dt>
        <dd>{personText(detail.handler)}</dd>
        <dt>처리 시각</dt>
        <dd>{detail.handled_at ?? '–'}</dd>
      </dl>
    </section>
  )
}

/** valueRows의 둘째 줄이 수거함 상태다. */
const STATE_ROW = 1

function stateCell(snapshot: BinSnapshot | null, text: string) {
  return snapshot ? <StatusMark status={MARK_OF_STATE[snapshot.state]} /> : text
}

/** 요청할 때 값과 지금 값(가장 최근 기간)을 나란히(Q-29) */
function Values({ detail }: { detail: AdminInspectionDetail }) {
  return (
    <section className="card">
      <h2>요청할 때와 지금</h2>
      {detail.current === null && <p className="sub">가장 최근 기간에 이 수거함의 값이 없습니다</p>}
      <DataTable
        label="요청할 때 값과 지금 값"
        columns={['항목', '요청할 때', '지금 (가장 최근 기간)']}
        rows={valueRows(detail).map(([label, then, now], at) =>
          // 상태 줄은 색과 글자를 함께(원문 210행, NFR-08, 화면 QA M-03).
          at === STATE_ROW ? [label, stateCell(detail.requested, then), stateCell(detail.current, now)] : [label, then, now],
        )}
      />
    </section>
  )
}

interface LostReasons {
  START: boolean
  FINISH: boolean
}
const NOTHING_LOST: LostReasons = { START: false, FINISH: false }

interface HandleProps {
  detail: AdminInspectionDetail
  finish: FinishDraft
  setFinish: Dispatch<SetStateAction<FinishDraft>>
  startReason: string
  setStartReason: Dispatch<SetStateAction<string>>
  lost: LostReasons
  setLost: Dispatch<SetStateAction<LostReasons>>
  reload: () => void
}

/**
 * 상태 바꾸기(설계 3.5절): 접수 → 검토 시작, 검토 중 → 완료(수거 필요·현장 확인 필요)·보류(보류 중)와 사유.
 * 끝난 요청은 다시 열 수 없다(Q-27). 보내는 동안 또 누른 것은 무시한다.
 * 409면 문구와 지금 상태를 보이고 지금 값을 다시 불러온다. 쓴 사유는 남긴다.
 * 답을 받지 못하면 쓴 것을 남기고, 사람이 “지금 상태 확인”을 누른다. 저절로 다시 보내지 않는다.
 */
/**
 * 요청이 없어짐(404). 목록을 다시 불러온다(서버 문구: “대상을 찾을 수 없습니다. 목록을 다시 불러옵니다”).
 * 단추를 누른 뒤와 주소로 연 상세를 처음 불러올 때(오류점검 R-4)가 같다.
 */
function useBackToList() {
  const navigate = useNavigate()
  const location = useLocation()
  return (error: ApiError) => {
    void queryClient.invalidateQueries({ queryKey: INSPECTIONS_KEY })
    const state: ActionsNotice = { notice: error.message }
    void navigate(listToReturn(location.state), { replace: true, state })
  }
}

function HandlePanel({ detail, finish, setFinish, startReason, setStartReason, lost, setLost, reload }: HandleProps) {
  const can = useCan('ACTIONS')
  const backToList = useBackToList()
  const [notice, setNotice] = useState<string>()
  const body = useRef<HandleBody | null>(null)
  const { id = '' } = useParams()
  const myId = useMe().data?.user.id
  const checking = useRef(false)
  const [notSaved, setNotSaved] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  // “지금 상태 확인”을 눌러 보니 남이 먼저 바꿈(Q-309). 409 때와 같은 상자로 보이려고 같은 모양의 오류로 든다.
  const [changedFirst, setChangedFirst] = useState<ApiError | null>(null)
  const submit = useSubmit(
    async () => {
      const sending = body.current
      if (!sending) return
      setNotice(undefined)
      setNotSaved(false)
      setCheckFailed(false)
      setChangedFirst(null)
      await handleAction(detail.id, sending)
      clearSaved(sending)
      setNotice(sending.status === 'REVIEWING' ? '검토를 시작했습니다' : '처리했습니다')
      // 메뉴 줄의 “(새 요청 n)”을 다시 센다(설계 5.2절 할 일 수, Q-254).
      recount('received')
      await queryClient.invalidateQueries({ queryKey: INSPECTIONS_KEY })
    },
    (error: ApiError) => {
      if (isConflict(error)) {
        const sent = body.current
        if (sent) setLost((old) => ({ ...old, [stepOfBody(sent)]: true }))
        reloadAndRecount()
      }
      if (error.status === 404) backToList(error)
    },
  )

  /** 저장된 처리의 쓴 것을 비운다. */
  function clearSaved(saved: HandleBody) {
    setLost((old) => ({ ...old, [stepOfBody(saved)]: false }))
    setFinish((old) => finishAfterSave(old, saved, true))
    setStartReason((old) => startReasonAfterSave(old, saved, true))
  }

  function send(next: HandleBody | null) {
    if (!next || submit.busy) return
    body.current = next
    submit.run()
  }

  // 사유 칸을 고치면 그 칸의 앞 오류 문구를 지운다(재E4-6).
  const edited = useEditedFields(submit.error)

  /**
   * 지금 상태를 다시 불러오고 메뉴 줄의 “(새 요청 n)”도 다시 센다(설계 5.2절 할 일 수, Q-300).
   * 409 충돌 뒤 저절로 다시 불러올 때와 “지금 상태 다시 불러오기”가 쓴다.
   * 사람이 한 동작마다 한 번 센다(되풀이해 부르지 않음).
   */
  function reloadAndRecount() {
    reload()
    recount('received')
  }

  /** 충돌 뒤 “지금 상태 다시 불러오기”: 앞 충돌 문구를 지우고 지금 상태로 새로 그린다. 쓴 사유는 Q-225대로 둔다(재E4-4). */
  function reloadAfterConflict() {
    submit.reset()
    setNotice(undefined)
    reloadAndRecount()
  }

  /**
   * 답을 못 받은 뒤 “지금 상태 확인”(Q-203, 대기 목록 고치기와 같은 방식): 지금 상태로 새로 그리고, 보낸 값이 들어갔으면
   * 쓴 것을 비우고 “저장됐습니다”, 아니면 쓴 것을 둔 채 “저장되지 않았습니다. 다시 저장해 주세요”. 남이 먼저 바꿔 같은 처리를
   * 할 수 없으면 409 때와 같이 “다른 사람이 먼저 바꿨습니다”와 “지금 상태: (상태)”(Q-309). 불러오지 못하면
   * 저장 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”. 화면의 조회를 다시 부르지 않고 따로 묻는다(경고는 하나만).
   * 누를 때마다 메뉴 줄의 “(새 요청 n)”을 한 번 다시 센다(Q-300).
   */
  async function check() {
    const asked = body.current
    if (!asked || checking.current || submit.busy) return
    checking.current = true
    setCheckFailed(false)
    recount('received')
    try {
      const now = await fetchAction(id)
      if (body.current !== asked) return // 그사이 다시 보냄
      // 목록은 다음에 열 때 다시 부르게만 해 둔다.
      void queryClient.invalidateQueries({ queryKey: INSPECTIONS_KEY, refetchType: 'none' })
      queryClient.setQueryData(actionOptions(id).queryKey, now)
      const landed = handleLanded(asked, myId, now)
      submit.reset()
      if (landed === 'SAVED') {
        clearSaved(asked)
        setNotice(MESSAGES.CHECK_SAVED)
      } else {
        setLost((old) => ({ ...old, [stepOfBody(asked)]: true }))
        if (landed === 'NOT_SAVED') setNotSaved(true)
        else setChangedFirst(new ApiError(409, 'VERSION_CONFLICT', { message: MESSAGES.CHANGED_FIRST, current: now }))
      }
    } catch (cause) {
      const error = toApiError(cause)
      if (isLoginRequired(error) || body.current !== asked) return // 로그인 화면으로 가는 중이거나 다시 보냄
      if (error.status === 404) backToList(error)
      else setCheckFailed(true)
    } finally {
      checking.current = false
    }
  }

  if (!can('UPDATE')) return null
  const step = handleStep(detail.status)
  const errors = (
    <>
      <SaveError
        error={submit.error}
        fields={step === 'NONE' ? [] : step === 'START' ? ['reason'] : HANDLE_FIELDS}
        onRetry={submit.run}
        onReload={() => void check()}
        currentText={currentStatusText}
        reloadFailed={checkFailed}
      />
      {notSaved && (
        <p className="notice notice-warn" role="alert">
          {MESSAGES.CHECK_NOT_SAVED}
        </p>
      )}
      {/* 방금 받은 지금 상태로 이미 그렸으므로 “지금 상태 다시 불러오기”는 두지 않는다(Q-309). */}
      <SaveError error={changedFirst} currentText={currentStatusText} />
      {isConflict(submit.error) && (
        <div className="buttons error-action">
          <button type="button" className="btn btn-small" onClick={reloadAfterConflict}>
            지금 상태 다시 불러오기
          </button>
        </div>
      )}
    </>
  )

  // 처리 충돌 뒤 지금 상태에서 같은 처리를 할 수 없으면 쓴 사유를 읽기 글로 둔다(요구사항 6절, Q-225).
  // 검토 시작이 409로 막혀(다른 관리자가 먼저 시작함 등) 칸이 사라져도 쓴 이유를 보인다.
  const keptStart = keptReasonPlace('START', detail.status, startReason) === 'READ' && (
    <div className="notice" role="status">
      <strong>{keptReasonTitle('START', lost.START)}</strong>
      <span className="pre">{startReason}</span>
    </div>
  )
  const keptFinish = keptReasonPlace('FINISH', detail.status, finish.reason) === 'READ' && (
    <div className="notice" role="status">
      <strong>{keptReasonTitle('FINISH', lost.FINISH)}</strong>
      <span className="pre">{finish.reason}</span>
    </div>
  )

  return (
    <section className="card" aria-labelledby="handle">
      <h2 id="handle">상태 바꾸기</h2>
      {notice && !submit.error && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {step === 'START' && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            send(startBody(detail.version, startReason))
          }}
        >
          <Field
            label="검토 시작 이유 (비워도 됩니다)"
            name="reason"
            error={edited.errorFor('reason')}
            hint={<ReasonHint note={START_REASON_NOTE} reason={startReason} />}
          >
            {(props) => (
              <textarea
                {...props}
                rows={3}
                value={startReason}
                onChange={(event) => {
                  setStartReason(event.target.value)
                  edited.edit('reason')
                }}
              />
            )}
          </Field>
          {errors}
          <div className="buttons">
            <button className="btn" disabled={submit.busy}>
              {submit.busy ? '바꾸는 중' : '검토 시작'}
            </button>
          </div>
        </form>
      )}
      {step === 'FINISH' && (
        <FinishForm
          finish={finish}
          setFinish={setFinish}
          error={submit.error}
          reasonError={edited.errorFor('reason')}
          onReasonEdit={() => edited.edit('reason')}
          busy={submit.busy}
          onSend={() => send(finishBody(detail.version, finish))}
        >
          {errors}
          {keptStart}
        </FinishForm>
      )}
      {step === 'NONE' && (
        <>
          {errors}
          <p className="sub">끝난 요청은 바꿀 수 없습니다 ({statusText(detail.status)})</p>
          {keptStart}
          {keptFinish}
        </>
      )}
    </section>
  )
}

interface FinishProps {
  finish: FinishDraft
  setFinish: Dispatch<SetStateAction<FinishDraft>>
  error: ApiError | null
  /** 처리 사유 칸에 넘길 오류. 고친 뒤면 null(재E4-6) */
  reasonError: ApiError | null
  onReasonEdit: () => void
  busy: boolean
  onSend: () => void
  children: React.ReactNode
}

/** 완료·보류. 처리 상태에 맞는 결과만 고를 수 있다(Q-26). 사유는 1~500자(Q-23). */
function FinishForm({ finish, setFinish, error, reasonError, onReasonEdit, busy, onSend, children }: FinishProps) {
  const choices = resultChoices(finish.status)
  const statusError = error ? fieldMessage(error, 'status') : undefined
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <fieldset className="field" aria-invalid={statusError !== undefined}>
        <legend>처리 상태</legend>
        <div className="buttons">
          {FINISH_STATUSES.map((status) => (
            <label key={status}>
              <input
                type="radio"
                name="status"
                value={status}
                checked={finish.status === status}
                onChange={() => setFinish((old) => chooseFinishStatus(old, status))}
              />{' '}
              {statusText(status)}
            </label>
          ))}
        </div>
        {statusError && (
          <p className="field-error" role="alert">
            {statusError}
          </p>
        )}
      </fieldset>
      <Field
        label="처리 결과"
        name="result"
        error={error}
        hint={finish.status === '' ? '처리 상태를 먼저 고르세요' : undefined}
      >
        {(props) => (
          <select
            {...props}
            value={finish.result}
            disabled={finish.status === ''}
            onChange={(event) => setFinish((old) => ({ ...old, result: event.target.value }))}
          >
            <option value="">고르세요</option>
            {choices.map((result) => (
              <option key={result} value={result}>
                {resultText(result)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="처리 사유" name="reason" error={reasonError} hint={<ReasonHint note="1~500자" reason={finish.reason} />}>
        {(props) => (
          <textarea
            {...props}
            rows={4}
            value={finish.reason}
            onChange={(event) => {
              setFinish((old) => ({ ...old, reason: event.target.value }))
              onReasonEdit()
            }}
          />
        )}
      </Field>
      {children}
      <div className="buttons">
        <button className="btn" disabled={busy || finish.status === ''}>
          {busy ? '저장하는 중' : '처리 저장'}
        </button>
      </div>
    </form>
  )
}

/** 처리 기록: 상태가 바뀔 때마다 한 줄(설계 3.5절 `inspection_logs`) */
function Logs({ detail }: { detail: AdminInspectionDetail }) {
  return (
    <section className="card">
      <h2>처리 기록</h2>
      {detail.logs.length === 0 ? (
        <p className="sub">없음</p>
      ) : (
        <DataTable
          label="처리 기록"
          columns={['때', '바뀐 상태', '처리 결과', '사유', '처리한 사람']}
          rows={detail.logs.map((log) => [
            log.created_at,
            logChangeText(log),
            resultText(log.result),
            <span className="pre">{log.reason ?? '–'}</span>,
            personText(log.actor),
          ])}
        />
      )}
    </section>
  )
}
