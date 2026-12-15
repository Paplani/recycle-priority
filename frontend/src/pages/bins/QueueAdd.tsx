import { useState } from 'react'
import { Link } from 'react-router'
import type { BinRow } from '../../api/dashboard.ts'
import { addToQueue } from '../../api/queue.ts'
import { useCan } from '../../auth/session.ts'
import { Field, SaveError } from '../../components/form.tsx'
import { queryClient } from '../../lib/queryClient.ts'
import {
  addBody,
  assigneeCount,
  EMPTY_QUEUE_DRAFT,
  isDuplicateQueue,
  isNewerResult,
  QUEUE_PATH,
  queueCurrentText,
  todayKst,
  withDueDateAgain,
  type QueueDraft,
} from '../../lib/queue.ts'
import { useSubmit } from '../../lib/useSubmit.ts'
import { QUEUE_KEY } from '../queue/queries.ts'

const FIELDS = ['assignee', 'due_date']

interface QueueAddProps {
  row: BinRow
  /** 지금 보는 목록의 기간. 보낼 때의 값을 쓴다. */
  period: string
  /** 더 새로운 결과가 있을 때(409 NEWER_RESULT) 새 결과로 간다. 쓴 것은 남는다. */
  onNewer: () => void
  onClose: () => void
}

/**
 * 대기 목록에 담기 (설계 5.3절, FR-27). 담당자(50자)·예정일(오늘부터, KST)을 쓴다.
 * 보내는 동안 또 누른 것은 무시한다. 실패하면 쓴 것을 남긴다(요구사항 6절).
 * 이미 대기 중(DUPLICATE_QUEUE)이면 머무르고, 초과가 아니면(Q-109) 저장하지 않고 문구를 보인다.
 * DUPLICATE_QUEUE 뒤에는 목록(그 줄의 “대기 중” 표시)만 다시 불러오고 쓴 글은 둔다(2026-12-09 Q-207 R-40).
 * 예정일에 빈칸이 아닌 잘못된 날짜면 그 칸 아래 “날짜를 다시 골라 주세요”(Q-209 R-17).
 */
export function QueueAdd({ row, period, onNewer, onClose }: QueueAddProps) {
  const canRead = useCan('QUEUE')('READ')
  const [draft, setDraft] = useState<QueueDraft>(EMPTY_QUEUE_DRAFT)
  const [saved, setSaved] = useState(false)
  const submit = useSubmit(
    async () => {
      setSaved(false)
      await addToQueue(addBody(row.bin_id, period, draft))
      setSaved(true)
      setDraft(EMPTY_QUEUE_DRAFT)
      await queryClient.invalidateQueries({ queryKey: QUEUE_KEY })
      // 목록을 다시 불러 담은 줄이 “대기 중”으로 보이게 한다(Q-201).
      await queryClient.invalidateQueries({ queryKey: ['bins', 'list'] })
    },
    (failure) => {
      // 이미 대기 중: 위쪽 정보(그 줄의 대기 중 표시)만 다시 부른다. 쓴 담당자·예정일은 그대로 둔다(Q-207 R-40).
      if (isDuplicateQueue(failure)) void queryClient.invalidateQueries({ queryKey: ['bins', 'list'] })
    },
  )
  const error = withDueDateAgain(submit.error)
  const today = todayKst()

  return (
    <section className="card narrow" aria-labelledby="queue-add">
      <h2 id="queue-add">
        대기 목록에 담기 · {row.bin_id} {row.bin_name}
      </h2>
      <p className="sub">
        {row.zone_name} {row.zone_id} · 기간 {period}
      </p>
      {saved && !submit.error && (
        <p className="notice" role="status">
          대기 목록에 담았습니다
          {canRead && (
            <Link className="btn btn-small" to={QUEUE_PATH}>
              대기 목록 보기
            </Link>
          )}
        </p>
      )}
      <form noValidate onSubmit={submit.onSubmit}>
        <Field label="담당자" name="assignee" error={error} hint={`1~50자 · ${assigneeCount(draft.assignee)}`}>
          {(props) => (
            <input
              {...props}
              autoFocus
              value={draft.assignee}
              onChange={(event) => setDraft({ ...draft, assignee: event.target.value })}
            />
          )}
        </Field>
        <Field label="예정일 (오늘부터, 한국시간)" name="due_date" error={error}>
          {(props) => (
            <input
              {...props}
              type="date"
              min={today}
              value={draft.due}
              onChange={(event) => setDraft({ ...draft, due: event.target.value })}
            />
          )}
        </Field>
        <SaveError error={error} fields={FIELDS} onRetry={submit.run} currentText={queueCurrentText} />
        {submit.error?.code === 'RESULT_UNKNOWN' && canRead && (
          <div className="buttons error-action">
            <Link className="btn btn-small" to={QUEUE_PATH}>
              대기 목록에서 확인
            </Link>
          </div>
        )}
        {isNewerResult(submit.error) && (
          <div className="buttons error-action">
            <button type="button" className="btn btn-small" onClick={onNewer}>
              새 결과 보기
            </button>
          </div>
        )}
        <div className="buttons">
          <button className="btn" disabled={submit.busy}>
            {submit.busy ? '담는 중' : '담기'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            닫기
          </button>
        </div>
      </form>
    </section>
  )
}
