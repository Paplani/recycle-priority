import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { isLoginRequired, toApiError, type ApiError } from '../../api/errors.ts'
import { MESSAGES } from '../../api/messages.ts'
import type { ListAnswer } from '../../api/inspections.ts'
import { deleteQueueItem, downloadQueue, editQueueItem, finishQueueItem, type QueueItem } from '../../api/queue.ts'
import { useCan, useMenuName } from '../../auth/session.ts'
import { recount } from '../../auth/todoCount.ts'
import { CsvDownload, useCsvDownload } from '../../components/CsvDownload.tsx'
import { DataTable } from '../../components/DataTable.tsx'
import { Field, SaveError } from '../../components/form.tsx'
import { LeaveDialog } from '../../components/LeaveDialog.tsx'
import { Page } from '../../components/Page.tsx'
import { Pager } from '../../components/Pager.tsx'
import { NoRows, QueryView } from '../../components/states.tsx'
import { binPath } from '../../lib/dashboard.ts'
import { fixedPage, pageBeyond, useFixedAddress } from '../../lib/paging.ts'
import {
  assigneeCount,
  canChange,
  checkMessage,
  draftOf,
  dueDateText,
  EDIT_DUE_LABEL,
  editDueHint,
  editBody,
  findQueueItem,
  OVERDUE_TEXT,
  QUEUE_STATUS_OPTIONS,
  queueCurrentText,
  queueExportQuery,
  queuePath,
  queueStatusText,
  readQueueFilter,
  reloadsQueue,
  sentLanded,
  todayKst,
  withDueDateAgain,
  type QueueDraft,
  type QueueFilter,
  type SentJob,
} from '../../lib/queue.ts'
import { queryClient } from '../../lib/queryClient.ts'
import { shownData } from '../../lib/refresh.ts'
import { useDraft } from '../../lib/useDraft.ts'
import { useKeepScroll } from '../../lib/useKeepScroll.ts'
import { useKeptOnBadFilter } from '../bins/queries.ts'
import { QUEUE_KEY, queueListOptions } from '../queue/queries.ts'

const FILTER_FIELDS = ['status']
const EDIT_FIELDS = ['assignee', 'due_date']

/**
 * 수거 작업 대기 목록 (설계 5.3절, FR-27): 상태로 거르기, 고치기, 완료, 지우기, “예정일 지남” 표시.
 * 담기는 목록의 “수거 권장”에서 한다. 대기일 때만 고치고 완료하고 지운다. 완료는 되돌릴 수 없다(Q-103).
 */
export function QueuePage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('QUEUE', '수거 작업 대기 목록')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  // 주소의 쪽 번호가 틀리면 1쪽, 마지막 쪽보다 크면 마지막 쪽으로 연다(문구 없음, 2026-12-09 Q-206. lib/paging.ts)
  const asked = readQueueFilter(params)
  const filter = { ...asked, page: fixedPage(asked.page) }
  const [draft, setDraft] = useDraft(filter)
  const list = useQuery(queueListOptions(filter))
  const { badFilter, seen } = useKeptOnBadFilter(list, filter)
  const beyond = list.data ? pageBeyond(filter.page, list.data) : null
  useFixedAddress(queuePath(asked), queuePath(beyond !== null ? { ...filter, page: String(beyond) } : filter))
  useKeepScroll(list.data !== undefined || list.error !== null)
  const work = useWork(() => void list.refetch())
  // CSV 받기(FR-33): 지금 걸린 상태 거르기 그대로(쪽은 빼고). 지난 기간 확인창과 409는 없다.
  const shown = badFilter ? undefined : shownData(list)
  const csv = useCsvDownload({
    menu: 'QUEUE',
    conditionKey: queuePath({ ...filter, page: '' }),
    total: shown?.total,
    listAt: list.dataUpdatedAt,
    send: () => downloadQueue(queueExportQuery(filter)),
  })

  function search(event: FormEvent) {
    event.preventDefault()
    const path = queuePath({ ...draft, page: '' })
    if (path === queuePath(filter)) void list.refetch()
    else void navigate(path)
  }

  return (
    <Page title={title}>
      <form className="card list-form" onSubmit={search} noValidate>
        <div className="list-fields">
          <Field label="상태" name="status" error={badFilter}>
            {(props) => (
              <select {...props} value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}>
                <option value="">전체</option>
                {draft.status !== '' && !QUEUE_STATUS_OPTIONS.some((status) => status === draft.status) && (
                  <option value={draft.status}>{draft.status}</option>
                )}
                {QUEUE_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {queueStatusText(status)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <div className="buttons csv-row">
          <button className="btn">조회</button>
          {shown && <CsvDownload csv={csv} />}
        </div>
      </form>
      <p className="sub">담기는 목록 화면의 “수거 권장”에서 합니다(가장 최근 기간). 대기 목록은 수거함의 상태와 대시보드 숫자를 바꾸지 않습니다.</p>
      <SaveError error={badFilter} fields={FILTER_FIELDS} />
      {work.notice && (
        <p className="notice" role="status">
          {work.notice}
        </p>
      )}
      {work.warn && (
        <p className="notice notice-warn" role="alert">
          {work.warn}
        </p>
      )}
      {work.failed && (
        <div>
          <p className="sub">{work.failed.label}</p>
          <SaveError
            error={work.failed.error}
            onRetry={work.retry}
            onReload={work.checkFailedJob}
            currentText={queueCurrentText}
            reloadFailed={work.failed.checkFailed}
          />
        </div>
      )}
      {work.editing && <EditForm work={work} />}
      <LeaveDialog
        open={work.asking !== undefined}
        title={work.asking?.kind === 'done' ? '완료로 바꿀까요?' : '대기 목록에서 지울까요?'}
        text={
          work.asking
            ? `${work.asking.item.bin_id} ${work.asking.item.bin_name} · 담당자 ${work.asking.item.assignee}. ` +
              (work.asking.kind === 'done' ? '완료는 되돌릴 수 없습니다.' : '지운 것은 되돌릴 수 없습니다.')
            : ''
        }
        stayText="취소"
        leaveText={work.asking?.kind === 'done' ? '완료' : '지우기'}
        onStay={work.closeAsk}
        onLeave={work.confirm}
      />
      {badFilter ? (
        seen && <Rows data={seen.data} filter={seen.filter} work={work} />
      ) : (
        <QueryView query={list}>{(data) => <Rows data={data} filter={filter} work={work} />}</QueryView>
      )}
    </Page>
  )
}

type Work = ReturnType<typeof useWork>
type Ask = { kind: 'done' | 'delete'; item: QueueItem }
type Job = { kind: 'edit'; item: QueueItem; draft: QueueDraft } | Ask

function itemLabel(item: QueueItem): string {
  return `${item.bin_id} ${item.bin_name}`
}

interface Editing {
  item: QueueItem
  draft: QueueDraft
  error: ApiError | null
  /** 마지막으로 보낸 값. 답을 받지 못했을 때 “지금 상태 확인”이 이것과 견준다(Q-203). */
  sent?: QueueDraft
  /** “지금 상태 확인” 결과 보낸 값이 들어가지 않음 */
  notSaved?: boolean
  /** “지금 상태 확인”도 실패 */
  checkFailed?: boolean
}

/**
 * 고치기·완료·지우기. 한 번에 하나만 보낸다(저장 중복 막기). 저절로 다시 보내지 않는다.
 * 완료한 대기를 바꾸려 하거나(409 STATUS_NOT_ALLOWED) 이미 지워졌으면(404) 문구를 보이고 목록을 다시 불러온다.
 * 고치기의 400은 칸에 보이고 쓴 내용을 남긴다(요구사항 6절).
 * 답을 받지 못하면(RESULT_UNKNOWN) 사람이 “지금 상태 확인”을 누른다. 경고를 지우고 “저장됐습니다” 또는
 * “저장되지 않았습니다. 다시 저장해 주세요”. 확인도 실패하면 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”(2026-12-09 Q-203).
 */
function useWork(reloadList: () => void) {
  const can = useCan('QUEUE')
  const running = useRef(false)
  const [busy, setBusy] = useState<Job>()
  const [notice, setNotice] = useState<string>()
  const [warn, setWarn] = useState<string>()
  const [failed, setFailed] = useState<{ job: Job; label: string; error: ApiError; checkFailed?: boolean }>()
  const [editing, setEditing] = useState<Editing>()
  const [asking, setAsking] = useState<Ask>()

  async function send(job: Job) {
    if (running.current) return
    running.current = true
    setBusy(job)
    setNotice(undefined)
    setWarn(undefined)
    setFailed(undefined)
    if (job.kind === 'edit') {
      setEditing((old) => old && { ...old, error: null, sent: job.draft, notSaved: false, checkFailed: false })
    }
    const label = itemLabel(job.item)
    try {
      if (job.kind === 'edit') {
        await editQueueItem(job.item.id, editBody(job.draft))
        setEditing(undefined)
        setNotice(`고쳤습니다: ${label}`)
      } else if (job.kind === 'done') {
        await finishQueueItem(job.item.id)
        setNotice(`완료로 바꿨습니다: ${label}`)
      } else {
        await deleteQueueItem(job.item.id)
        setNotice(`지웠습니다: ${label}`)
      }
      // 메뉴 줄의 “(예정일 지남 n)”을 다시 센다(설계 5.2절 할 일 수, Q-254·Q-289).
      recount('overdue')
      await queryClient.invalidateQueries({ queryKey: QUEUE_KEY })
    } catch (cause) {
      const error = toApiError(cause)
      const stays = job.kind === 'edit' && !reloadsQueue(error)
      if (stays) {
        // 칸 오류와 답을 받지 못한 것은 고치기 칸에 보인다. 쓴 것은 남는다.
        setEditing((old) => old && { ...old, error })
      } else {
        if (job.kind === 'edit') setEditing(undefined)
        const action = job.kind === 'edit' ? '고치기' : job.kind === 'done' ? '완료' : '지우기'
        setFailed({ job, label: `${label} ${action}`, error })
      }
      if (reloadsQueue(error)) {
        reloadList()
        // 이미 완료됨(409)·이미 지워짐(404) 뒤에도 수가 바뀌었을 수 있어 다시 센다(Q-300 ②).
        recount('overdue')
      }
    } finally {
      running.current = false
      setBusy(undefined)
    }
  }

  /**
   * 답을 받지 못한 일의 지금 상태를 확인한다(Q-203). 보낸 값이 들어갔는지 보고, 목록도 새로 부른다.
   * 확인이 실패하면 저장 경고와 단추를 그대로 두고 그 아래 한 줄만 더한다. 목록은 다시 부르지 않아 다른 경고가 겹치지 않는다.
   */
  async function check(where: 'edit' | 'list') {
    const job: SentJob | undefined =
      where === 'edit'
        ? editing?.sent && { kind: 'edit', item: editing.item, draft: editing.sent }
        : failed?.job
    if (!job || running.current) return
    running.current = true
    try {
      const landed = sentLanded(job, await findQueueItem(job.item.id))
      if (where === 'edit') {
        if (landed) {
          setEditing(undefined)
          setNotice(checkMessage(true))
        } else {
          // 쓴 것은 그대로 두고 다시 저장하게 한다.
          setEditing((old) => old && { ...old, error: null, sent: undefined, notSaved: true, checkFailed: false })
        }
      } else {
        setFailed(undefined)
        if (landed) setNotice(checkMessage(true))
        else setWarn(checkMessage(false))
      }
      // 고치기·완료·지우기가 들어갔으므로 “(예정일 지남 n)”을 다시 센다(Q-300 ①). 들어가지 않았거나 확인이 실패하면 세지 않는다.
      if (landed) recount('overdue')
      void queryClient.invalidateQueries({ queryKey: QUEUE_KEY })
    } catch (cause) {
      if (isLoginRequired(toApiError(cause))) return // 로그인 화면으로 가는 중
      if (where === 'edit') setEditing((old) => old && { ...old, checkFailed: true })
      else setFailed((old) => old && { ...old, checkFailed: true })
    } finally {
      running.current = false
    }
  }

  return {
    allowed: can('UPDATE'),
    busy,
    notice,
    warn,
    failed,
    editing,
    asking,
    startEdit: (item: QueueItem) => {
      setNotice(undefined)
      setWarn(undefined)
      setFailed(undefined)
      setEditing({ item, draft: draftOf(item), error: null })
    },
    checkEdit: () => void check('edit'),
    checkFailedJob: () => void check('list'),
    changeEdit: (draft: QueueDraft) => setEditing((old) => old && { ...old, draft }),
    closeEdit: () => setEditing(undefined),
    saveEdit: () => {
      if (editing) void send({ kind: 'edit', item: editing.item, draft: editing.draft })
    },
    ask: (kind: Ask['kind'], item: QueueItem) => setAsking({ kind, item }),
    closeAsk: () => setAsking(undefined),
    confirm: () => {
      const job = asking
      setAsking(undefined)
      if (job) void send(job)
    },
    retry: () => {
      if (failed) void send(failed.job)
    },
    reloadList,
  }
}

/** 고치기: 담당자와 예정일(KST). 예정일은 바꿀 때만 오늘부터, 그대로 두면 지난 날짜도 저장(Q-171) */
function EditForm({ work }: { work: Work }) {
  const editing = work.editing
  const formRef = useRef<HTMLFormElement>(null)
  // 예정일에 빈칸이 아닌 잘못된 날짜면 “날짜를 다시 골라 주세요”(2026-12-09 Q-209 R-17)
  const error = withDueDateAgain(editing?.error ?? null)
  // 입력 오류(400)면 첫 틀린 칸으로 포커스(설계 5.2절, 2026-12-09 Q-204)
  useEffect(() => {
    if (error?.status !== 400) return
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [editing?.error])
  if (!editing) return null
  const { item, draft } = editing
  const saving = work.busy?.kind === 'edit'
  const today = todayKst()
  return (
    <section className="card narrow" aria-labelledby="queue-edit">
      <h2 id="queue-edit">고치기 · {itemLabel(item)}</h2>
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          work.saveEdit()
        }}
      >
        <Field label="담당자" name="assignee" error={error} hint={`1~50자 · ${assigneeCount(draft.assignee)}`}>
          {(props) => (
            <input
              {...props}
              autoFocus
              value={draft.assignee}
              onChange={(event) => work.changeEdit({ ...draft, assignee: event.target.value })}
            />
          )}
        </Field>
        <Field label={EDIT_DUE_LABEL} name="due_date" error={error} hint={editDueHint(item, draft, today)}>
          {(props) => (
            <input
              {...props}
              type="date"
              // 새로 고를 때만 오늘부터. 지난 예정일은 칸에 그대로 보이고 바꾸지 않으면 그대로 보낸다(Q-171).
              min={today}
              value={draft.due}
              onChange={(event) => work.changeEdit({ ...draft, due: event.target.value })}
            />
          )}
        </Field>
        <SaveError
          error={error}
          fields={EDIT_FIELDS}
          onRetry={work.saveEdit}
          onReload={work.checkEdit}
          reloadFailed={editing.checkFailed}
        />
        {editing.notSaved && (
          <p className="notice notice-warn" role="alert">
            {MESSAGES.CHECK_NOT_SAVED}
          </p>
        )}
        <div className="buttons">
          <button className="btn" disabled={work.busy !== undefined}>
            {saving ? '저장하는 중' : '저장'}
          </button>
          <button type="button" className="btn" onClick={work.closeEdit}>
            그만두기
          </button>
        </div>
      </form>
    </section>
  )
}

function Rows({ data, filter, work }: { data: ListAnswer<QueueItem>; filter: QueueFilter; work: Work }) {
  const canOpenBin = useCan('BINS')('READ')
  if (data.items.length === 0) return <NoRows />
  const busyId = work.busy?.item.id
  return (
    <>
      <DataTable
        label="수거 작업 대기 목록"
        columns={['수거함', '구역', '담당자', '예정일', '상태', '담은 기간', '담은 시각', '완료 시각', '바꾸기']}
        rows={data.items.map((item) => [
          <>
            {canOpenBin ? <Link to={binPath(item.period_start, item.bin_id)}>{item.bin_id}</Link> : <strong>{item.bin_id}</strong>}
            <span className="cell-sub cell-wrap">{item.bin_name}</span>
          </>,
          <>
            <span className="cell-wrap">{item.zone_name}</span>
            <span className="cell-sub">{item.zone_id}</span>
          </>,
          <span className="pre cell-name">{item.assignee}</span>,
          <>
            {dueDateText(item.due_date)}
            {item.overdue && (
              <span className="cell-sub over-text">
                <span aria-hidden="true">▲ </span>
                {OVERDUE_TEXT}
              </span>
            )}
          </>,
          queueStatusText(item.status),
          item.period_start,
          item.created_at,
          item.done_at ?? '–',
          work.allowed && canChange(item.status) ? (
            <span className="buttons">
              <button type="button" className="btn btn-small" disabled={work.busy !== undefined} onClick={() => work.startEdit(item)}>
                고치기
              </button>
              <button type="button" className="btn btn-small" disabled={work.busy !== undefined} onClick={() => work.ask('done', item)}>
                {busyId === item.id && work.busy?.kind === 'done' ? '바꾸는 중' : '완료'}
              </button>
              <button type="button" className="btn btn-small" disabled={work.busy !== undefined} onClick={() => work.ask('delete', item)}>
                {busyId === item.id && work.busy?.kind === 'delete' ? '지우는 중' : '지우기'}
              </button>
            </span>
          ) : (
            '–'
          ),
        ])}
      />
      {data.total > 0 && (
        <Pager page={data.page} size={data.size} total={data.total} to={(page) => queuePath({ ...filter, page: String(page) })} />
      )}
    </>
  )
}
