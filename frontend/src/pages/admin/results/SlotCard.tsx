import { MESSAGES } from '../../../api/messages.ts'
import { RESULT_KINDS, type Bundle, type ResultKind } from '../../../api/results.ts'
import { Field, SaveError } from '../../../components/form.tsx'
import { RESULT_KIND_NAMES } from '../../../lib/labels.ts'
import { checkCode, droppedMessage, kindTaken, type Slot } from '../../../lib/results.ts'
import { RowErrors } from './RowErrors.tsx'

interface SlotCardProps {
  index: number
  slots: Slot[]
  bundle: Bundle | null
  disabled: boolean
  canDownload: boolean
  /** 오류 파일마다 검사 오류의 코드(Q-149) */
  codes: Record<number, string>
  onChange: (part: Partial<Slot>) => void
  onCheck: () => void
  /** 올리기의 답을 못 받은 뒤 “지금 상태 확인”의 결론(2026-12-10 Q-215). 저장 경고가 있던 자리에 보인다. */
  checked?: { text: string; good: boolean; dropped?: ResultKind | null }
  /** “지금 상태 확인”도 실패함. 저장 경고와 단추를 두고 그 아래 한 줄(Q-203) */
  checkFailed?: boolean
}

const FIELDS = ['kind', 'pin', 'file']

export function SlotCard({
  index,
  slots,
  bundle,
  disabled,
  canDownload,
  codes,
  onChange,
  onCheck,
  checked,
  checkFailed = false,
}: SlotCardProps) {
  const slot = slots[index]!
  const uploaded = bundle?.files.find((file) => file.kind === slot.kind)
  const failed = uploaded?.status === 'ERROR'
  const fileId = slot.error?.fileId ?? (failed ? uploaded.file_id : undefined)
  // 묶음 GET의 error_codes를 먼저 쓴다. 없으면(옛 서버) 기억한 코드, 그다음 이 칸의 오류로 정한다(Q-149).
  const errorCodes = fileId !== undefined ? bundle?.files.find((file) => file.file_id === fileId)?.error_codes : undefined
  const code = (fileId !== undefined ? codes[fileId] : undefined) ?? checkCode(slot.error)
  return (
    <fieldset className="slot" disabled={disabled}>
      <legend>파일 {index + 1}</legend>
      {/* 같은 종류를 다시 올려 오류가 나서 앞의 통과 파일도 버렸으면, 이 칸의 오류 문구들 위에(2026-12-10 Q-228) */}
      {slot.error && slot.dropped && (
        <p className="notice notice-warn slot-dropped" role="alert">
          {droppedMessage(slot.dropped)}
        </p>
      )}
      <Field label="결과 종류" name="kind" error={slot.error}>
        {(props) => (
          <select
            {...props}
            value={slot.kind}
            // 검사를 통과한 파일의 종류는 바꿀 수 없다. 바꾸려면 취소한다.
            disabled={uploaded !== undefined && !failed}
            onChange={(event) => onChange({ kind: event.target.value as ResultKind | '', error: null })}
          >
            <option value="">고르세요</option>
            {RESULT_KINDS.map((kind) => (
              <option key={kind} value={kind} disabled={kindTaken(slots, index, kind)}>
                {RESULT_KIND_NAMES[kind]} ({kind})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="출력 Pin" name="pin" error={slot.error}>
        {(props) => (
          <select {...props} value={slot.pin} onChange={(event) => onChange({ pin: event.target.value, error: null })}>
            <option value="">고르세요</option>
            {RESULT_KINDS.map((pin) => (
              <option key={pin}>{pin}</option>
            ))}
          </select>
        )}
      </Field>
      {/* 파일 칸(2026-12-09 Q-212): 알약 단추 “파일 고르기”와 옆에 고른 파일 이름(없으면 “고른 파일 없음”).
          진짜 파일 칸은 눈에만 숨긴다. 칸 이름(“Excel 파일”)과 이어 있고 Tab으로 가며, 포커스는 단추에 보인다.
          올린 뒤에는 칸을 비운다(inputKey를 바꿈). */}
      <Field label="Excel 파일" name="file" error={slot.error}>
        {(props) => (
          <div className="file-pick">
            <input
              key={slot.inputKey}
              {...props}
              aria-describedby={[props['aria-describedby'], `${props.id}-name`].filter(Boolean).join(' ')}
              className="file-input"
              type="file"
              accept=".xlsx"
              onChange={(event) => onChange({ file: event.target.files?.[0] ?? null, error: null })}
            />
            {/* 누르면 파일 칸을 연다. 읽기 프로그램에는 파일 칸 하나만 읽히게 단추 모양은 숨긴다. */}
            <label htmlFor={props.id} className="btn btn-small file-button" aria-hidden="true">
              파일 고르기
            </label>
            <span id={`${props.id}-name`} className={slot.file ? 'file-name' : 'file-name file-none'}>
              {slot.file?.name ?? MESSAGES.NO_FILE_CHOSEN}
            </span>
          </div>
        )}
      </Field>
      {slot.file && (
        <button
          type="button"
          className="link"
          onClick={() => onChange({ file: null, error: null, inputKey: slot.inputKey + 1 })}
        >
          고른 파일 빼기
        </button>
      )}
      <SaveError error={slot.error} fields={FIELDS} onReload={onCheck} reloadFailed={checkFailed} />
      {checked && (
        <p className={checked.good ? 'notice slot-checked' : 'notice notice-warn slot-checked'} role={checked.good ? 'status' : 'alert'}>
          {checked.text}
        </p>
      )}
      {/* 올라갔지만 새 파일이 오류여서 앞의 통과 파일도 버렸으면 “올라갔습니다” 아래에 경고색으로(2026-12-10 Q-228) */}
      {checked?.dropped && (
        <p className="notice notice-warn slot-checked-dropped" role="alert">
          {droppedMessage(checked.dropped)}
        </p>
      )}
      <RowErrors
        error={slot.error}
        fileId={fileId}
        fileName={uploaded?.original_name}
        count={failed ? uploaded.error_count : null}
        canDownload={canDownload}
        codes={errorCodes}
        code={code}
      />
      {uploaded && (
        // “오류가 있는 파일:” 줄은 경고색(2026-12-09 Q-208)
        <p className={failed ? 'slot-state slot-state-error' : 'slot-state'}>
          {failed ? '오류가 있는 파일' : '검사를 통과한 파일'}: {uploaded.original_name} ({uploaded.uploaded_at})
        </p>
      )}
    </fieldset>
  )
}
