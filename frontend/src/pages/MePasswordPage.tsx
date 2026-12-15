import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { withAfterUnknownMessage, withUnknownResultMessage } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { changePassword, type PasswordForm } from '../api/profile.ts'
import { Field, SaveError } from '../components/form.tsx'
import { NewPasswordField } from '../components/NewPasswordField.tsx'
import { Page } from '../components/Page.tsx'
import { clearedByInputError, clearsPassword } from '../lib/password.ts'
import { useSubmit } from '../lib/useSubmit.ts'

const EMPTY: PasswordForm = { current_password: '', new_password: '', new_password_confirm: '' }

export function MePasswordPage() {
  const [form, setForm] = useState(EMPTY)
  const [done, setDone] = useState(false)
  const change = (part: Partial<PasswordForm>) => setForm((old) => ({ ...old, ...part }))
  // 이 화면에서 답을 못 받은 일이 있었는지(Q-216). 바꾸기가 되면 되돌린다.
  const unknownBefore = useRef(false)
  const submit = useSubmit(
    async () => {
      setDone(false)
      // 답을 못 받으면 “바뀌었는지 알 수 없습니다. 새 비밀번호로 로그인되는지 확인해 주세요.”(Q-203). 쓴 글은 남는다.
      // 그 뒤 다시 보내 현재 비밀번호가 다르면(400) “현재 비밀번호가 맞지 않습니다. 방금 바뀌었을 수 있으니 …”(Q-216).
      // 현재 비밀번호를 비워 보낸 것은 VALIDATION_ERROR “필수 항목입니다”라 바꾸지 않는다(Q-219).
      await withAfterUnknownMessage(
        withUnknownResultMessage(changePassword(form), MESSAGES.PASSWORD_UNKNOWN),
        unknownBefore,
        'CURRENT_PASSWORD_MISMATCH',
        MESSAGES.PASSWORD_MISMATCH_AFTER_UNKNOWN,
      )
      unknownBefore.current = false
      setForm(EMPTY)
      setDone(true)
    },
    (error) => {
      if (clearsPassword.change(error)) setForm(EMPTY)
    },
  )
  // 입력 오류로 비운 비밀번호 칸 아래 안내(Q-204). 칸을 다시 채우면 사라진다.
  const cleared = clearedByInputError(submit.error, clearsPassword.change)

  return (
    <Page title="비밀번호 변경">
      <div className="card narrow">
        {done && (
          <p className="notice" role="status">
            비밀번호를 바꿨습니다. 다른 기기는 로그아웃되었습니다
          </p>
        )}
        <form onSubmit={submit.onSubmit} noValidate>
          <Field
            label="현재 비밀번호"
            name="current_password"
            error={submit.error}
            again={cleared && form.current_password === ''}
          >
            {(props) => (
              <input
                {...props}
                type="password"
                autoComplete="current-password"
                value={form.current_password}
                onChange={(event) => change({ current_password: event.target.value })}
              />
            )}
          </Field>
          <NewPasswordField
            label="새 비밀번호"
            name="new_password"
            value={form.new_password}
            error={submit.error}
            onChange={(new_password) => change({ new_password })}
            cleared={cleared}
          />
          <Field
            label="새 비밀번호 확인"
            name="new_password_confirm"
            error={submit.error}
            again={cleared && form.new_password_confirm === ''}
          >
            {(props) => (
              <input
                {...props}
                type="password"
                autoComplete="new-password"
                value={form.new_password_confirm}
                onChange={(event) => change({ new_password_confirm: event.target.value })}
              />
            )}
          </Field>
          <SaveError error={submit.error} fields={Object.keys(EMPTY)} onRetry={submit.run} />
          <div className="buttons">
            <button className="btn" disabled={submit.busy}>
              바꾸기
            </button>
            <Link to="/me">내 정보로</Link>
          </div>
        </form>
      </div>
    </Page>
  )
}
