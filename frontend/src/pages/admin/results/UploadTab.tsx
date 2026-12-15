import { useState } from 'react'
import type { Action } from '../../../api/types.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { SaveError } from '../../../components/form.tsx'
import { LeaveDialog } from '../../../components/LeaveDialog.tsx'
import { NoResult, QueryView, ShortLoadError } from '../../../components/states.tsx'
import { applyBlockReason, canUpload, checkCode, hasPassed, replaceDialogText, replacesApplied } from '../../../lib/results.ts'
import { CheckSummary, FilePreview } from './FilePreview.tsx'
import { RowErrors } from './RowErrors.tsx'
import { SlotCard } from './SlotCard.tsx'
import { useCurrentResults } from './useCurrentResults.ts'
import type { ResultBundle } from './useResultBundle.ts'

interface UploadTabProps {
  bundle: ResultBundle
  can: (action: Action) => boolean
  /** 떠나기 확인창(Q-138·Q-151)이 떠 있는지. 떠 있으면 반영 확인창(Q-192)은 닫는다. */
  leaving?: boolean
}

export function UploadTab({ bundle: work, can, leaving = false }: UploadTabProps) {
  const { slots, bundle, busy, notice } = work
  const canCreate = can('CREATE')
  // 반영됐는지 모를 때 취소하면 반영된 것을 취소한 줄 알 수 있다. 먼저 확인하게 한다.
  const unknown = work.applyError?.code === 'RESULT_UNKNOWN'
  const reason = applyBlockReason({ canApply: can('APPLY'), bundle, slots, applyError: work.applyError })
  // 이미 반영된 기간을 바꾸는 묶음이면 반영 전에 한 번 더 묻는다(Q-192). 열린 묶음에만 본다.
  const replacing = replacesApplied(bundle)
  const [asking, setAsking] = useState(false)
  // 떠나기 확인창과 겹치지 않게, 반영하는 중이거나 묻는 까닭이 사라졌으면 닫는다.
  const askOpen = asking && !leaving && busy === null && replacing && reason === null
  if (asking && !askOpen) setAsking(false)
  const askText = bundle?.period ? replaceDialogText(bundle.period) : null

  function onApply() {
    if (replacing) setAsking(true)
    else work.apply()
  }

  return (
    <>
      {notice && (
        <p className={notice.good ? 'notice' : 'notice notice-warn'} role={notice.good ? 'status' : 'alert'}>
          {notice.text}
        </p>
      )}
      {/* 배치(설계 5.3절, 화면 QA M-17, 2026-12-09 Q-211): 위에 올릴 칸·검사 요약(빠진 것 알림·전체 줄 수)·오류 줄 CSV,
          그 아래 전체 너비로 미리보기 10줄, 맨 아래를 가로지르는 반영·취소 줄(반영 오류 줄도 이 줄에) */}
      <section className="card" aria-labelledby="upload-title">
        <h2 id="upload-title">Excel 올리기</h2>
        <p className="field-hint">
          같은 기간의 bin_latest.xlsx와 bin_hourly.xlsx를 올립니다. 함께 올려도 되고 하나씩 올려도 됩니다. 기간은
          파일에서 읽습니다.
        </p>
        <p className="field-hint">
          이 화면을 떠나거나, 새로고침하거나, 창을 닫거나, 로그아웃하면 올리던 파일을 버립니다.
        </p>
        <div className="slots">
          {slots.map((_, index) => (
            <SlotCard
              key={index}
              index={index}
              slots={slots}
              bundle={bundle}
              disabled={!canCreate || busy !== null}
              canDownload={can('DOWNLOAD')}
              codes={work.fileCodes}
              onChange={(part) => work.patchSlot(index, part)}
              onCheck={work.check}
              checked={work.slotChecks[index]}
              checkFailed={work.checkFailed}
            />
          ))}
        </div>
        <SaveError error={work.openError} onRetry={work.open} />
        <div className="buttons">
          <button
            type="button"
            className="btn btn-main"
            onClick={work.upload}
            disabled={!canCreate || busy !== null || !canUpload(slots)}
          >
            올리기
          </button>
          {!canCreate ? (
            <span className="field-hint">등록 권한이 없습니다</span>
          ) : busy === 'upload' ? (
            <span role="status">올려서 검사하는 중</span>
          ) : (
            !canUpload(slots) && <span className="field-hint">종류, Pin, 파일을 모두 고르면 올릴 수 있습니다</span>
          )}
        </div>
      </section>

      {work.dirty && bundle && <CheckSummary files={bundle.files} replacing={replacing} />}
      {work.checkError && <ShortLoadError error={work.checkError} onRetry={work.check} />}

      {/* 통과한 파일이 없으면 보일 미리보기가 없으므로 패널을 숨긴다(재D1-3) */}
      {work.dirty && hasPassed(bundle) && (
        <section className="card preview-card" aria-labelledby="bundle-title">
          <h2 id="bundle-title">미리보기</h2>
          {bundle?.period && (
            <p>
              파일에서 읽은 기간: {bundle.period.start} ~ {bundle.period.end}
            </p>
          )}
          {bundle?.files.map((file) => <FilePreview key={file.file_id} file={file} />)}
        </section>
      )}

      {work.dirty && (
        <section className="card apply-bar" aria-label="반영과 취소">
          <div className="buttons">
            <button type="button" className="btn btn-main" onClick={onApply} disabled={busy !== null || reason !== null}>
              반영
            </button>
            <button
              type="button"
              className="btn"
              onClick={work.cancel}
              disabled={!canCreate || busy !== null || unknown}
            >
              취소
            </button>
            {busy === 'apply' ? (
              <span role="status">반영하는 중</span>
            ) : (
              reason ? <span className="field-hint">{reason}</span> : null
            )}
          </div>
          {/* 반영 오류 줄은 단추 아래(“아래의 오류를 먼저 해결해 주세요”가 가리키는 곳) */}
          <SaveError error={work.applyError} onReload={work.check} reloadFailed={work.checkFailed} />
          {/* 반영의 답을 못 받은 뒤 “지금 상태 확인”: 반영되지 않았으면 경고가 있던 자리에(2026-12-10 Q-215) */}
          {work.applyCheck && (
            <p className="notice notice-warn apply-checked" role="alert">
              {work.applyCheck.text}
            </p>
          )}
          <RowErrors
            error={work.applyError}
            fileId={work.applyError?.fileId}
            fileName={bundle?.files.find((file) => file.file_id === work.applyError?.fileId)?.original_name}
            canDownload={can('DOWNLOAD')}
            codes={bundle?.files.find((file) => file.file_id === work.applyError?.fileId)?.error_codes}
            code={checkCode(work.applyError)}
          />
          <SaveError error={work.cancelError} onReload={work.check} reloadFailed={work.checkFailed} />
          {askText && (
            <LeaveDialog
              open={askOpen}
              title={askText.title}
              text={askText.text}
              stayText="취소"
              leaveText="반영"
              onStay={() => setAsking(false)}
              onLeave={() => {
                setAsking(false)
                work.apply()
              }}
            />
          )}
        </section>
      )}

      {/* 지금 쓰는 파일도 흰 패널 안에(화면 QA M-23) */}
      <section className="card" aria-labelledby="current-title">
        <h2 id="current-title">지금 쓰는 파일</h2>
        <CurrentFiles />
      </section>
    </>
  )
}

function CurrentFiles() {
  const query = useCurrentResults()
  return (
    <QueryView query={query}>
      {({ items }) =>
        items.length === 0 ? (
          <NoResult />
        ) : (
          <DataTable
            label="지금 쓰는 파일"
            columns={['기간', '최신 상태 파일', '최신 상태 올린 시각', '시간대 파일', '시간대 올린 시각']}
            rows={items.map(({ period, latest, hourly }) => [
              `${period.start} ~ ${period.end}`,
              latest.original_name,
              latest.uploaded_at,
              hourly.original_name,
              hourly.uploaded_at,
            ])}
          />
        )
      }
    </QueryView>
  )
}
