import { isRowItem, type ApiError } from '../../../api/errors.ts'
import { downloadErrors } from '../../../api/results.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { SaveError } from '../../../components/form.tsx'
import { errorRowsShown } from '../../../lib/results.ts'
import { saveBlob } from '../../../lib/saveBlob.ts'
import { useSubmit } from '../../../lib/useSubmit.ts'

interface RowErrorsProps {
  error: ApiError | null
  /** 오류 줄 CSV를 받을 파일. 없으면 단추를 보이지 않는다. */
  fileId?: number
  fileName?: string
  /** 오류 답을 받지 못했을 때 서버에 남은 오류 수 */
  count?: number | null
  canDownload: boolean
  /** 묶음 GET이 준 그 파일 오류의 코드(Q-149). 있으면 이것으로 먼저 가린다. */
  codes?: readonly string[] | null
  /** codes가 없을 때(옛 서버) 기억한 그 파일의 검사 오류 코드. 파일 하나로 끝나는 오류면 아무것도 보이지 않는다. 모르면 보인다. */
  code?: string
}

/**
 * 오류가 난 줄과 오류 줄 CSV. 다운로드 권한이 있어야 받는다(Q-84).
 * 여러 줄이 나올 수 있는 오류일 때만 보인다. 파일 하나로 끝나는 오류는 그 문구만 보인다(Q-149).
 */
export function RowErrors({ error, fileId, fileName, count, canDownload, codes, code }: RowErrorsProps) {
  // 행이 있는 줄과, 행이 없는 FILE_CONFLICT 줄(수거함·열·두 값이 이유 글에 한 줄로 있음, 2026-12-09 Q-208)
  const rows = error?.errors?.filter(isRowItem) ?? []
  const total = error?.errorCount ?? (rows.length || count || 0)
  const download = useSubmit(async () => {
    if (fileId === undefined) return
    saveBlob(await downloadErrors(fileId), `오류줄_${(fileName ?? String(fileId)).replace(/\.xlsx$/i, '')}.csv`)
  })
  if (!errorRowsShown(codes, code)) return null
  if (total === 0 && fileId === undefined) return null
  return (
    <div className="row-errors">
      {total > 0 && (
        <p>
          오류 {total.toLocaleString('ko-KR')}건
          {rows.length > 0 && rows.length < total && ` (앞 ${rows.length}건만 보임. 모두 보려면 CSV를 받으세요)`}
        </p>
      )}
      {rows.length > 0 && (
        <DataTable
          label="오류 줄"
          columns={['행', '열', '이유']}
          rows={rows.map((item) => [item.row ?? '–', item.field ?? '', item.message])}
        />
      )}
      {fileId !== undefined && (
        <div className="buttons">
          <button
            type="button"
            className="btn btn-small"
            onClick={download.run}
            disabled={!canDownload || download.busy}
          >
            오류 줄 CSV 받기
          </button>
          {!canDownload && <span className="field-hint">다운로드 권한이 없습니다</span>}
        </div>
      )}
      <SaveError error={download.error} onRetry={download.run} />
    </div>
  )
}
