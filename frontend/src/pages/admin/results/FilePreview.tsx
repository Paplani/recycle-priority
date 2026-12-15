import type { BundleFile } from '../../../api/results.ts'
import { DataTable } from '../../../components/DataTable.tsx'
import { RESULT_KIND_NAMES } from '../../../lib/labels.ts'
import { cellText, REPLACE_NOTICE, RESULT_COLUMNS, warningMessages } from '../../../lib/results.ts'

/**
 * 검사 요약: 검사를 통과한 파일마다 전체 줄 수와 빠진 것 알림. 올리기 탭의 왼쪽 칸에 둔다(설계 5.3절, 화면 QA M-17).
 * 통과한 파일이 없으면 그리지 않는다. 이미 반영된 기간을 바꾸는 묶음이면(replacing) 맨 위에 그 알림(Q-192).
 */
export function CheckSummary({ files, replacing = false }: { files: BundleFile[]; replacing?: boolean }) {
  const passed = files.filter((file) => file.status !== 'ERROR')
  if (passed.length === 0) return null
  return (
    <section className="card check-summary" aria-labelledby="check-summary-title">
      <h2 id="check-summary-title">검사 요약</h2>
      {/* 묶음의 기간이 이미 반영된 기간이면(Q-192). 반영을 누르면 한 번 더 묻는다. */}
      {replacing && <p className="notice notice-warn replace-notice">{REPLACE_NOTICE}</p>}
      {passed.map((file) => (
        <div key={file.file_id} className="summary-file">
          <h3>
            {RESULT_KIND_NAMES[file.kind]} · {file.original_name}
          </h3>
          <p>
            전체 {(file.row_count ?? 0).toLocaleString('ko-KR')}줄 가운데 앞 {(file.preview ?? []).length}줄
          </p>
          {warningMessages(file.warnings).map((message) => (
            <p key={message} className="notice notice-warn">
              {message}
            </p>
          ))}
        </div>
      ))}
    </section>
  )
}

/** 검사를 통과한 파일의 앞 10줄. 전체 줄 수와 빠진 것은 검사 요약(CheckSummary)에 있다. */
export function FilePreview({ file }: { file: BundleFile }) {
  if (file.status === 'ERROR') return null
  const columns = RESULT_COLUMNS[file.kind]
  const preview = file.preview ?? []
  const name = RESULT_KIND_NAMES[file.kind]
  return (
    <div className="preview">
      <h3>
        {name} · {file.original_name}
      </h3>
      <DataTable
        label={`${name} 미리보기`}
        columns={columns}
        rows={preview.map((row) => columns.map((column) => cellText(column, row[column])))}
      />
    </div>
  )
}
