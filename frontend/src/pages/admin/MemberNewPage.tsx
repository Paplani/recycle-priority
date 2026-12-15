import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { SignupForm } from '../../api/auth.ts'
import { createMember } from '../../api/members.ts'
import { Field, SaveError } from '../../components/form.tsx'
import { NewPasswordField } from '../../components/NewPasswordField.tsx'
import { Page } from '../../components/Page.tsx'
import { memberPath, membersPath, MEMBERS_PATH, type MembersNotice } from '../../lib/members.ts'
import { clearedByInputError, clearsPassword } from '../../lib/password.ts'
import { queryClient } from '../../lib/queryClient.ts'
import { useSubmit } from '../../lib/useSubmit.ts'
import { MEMBERS_KEY } from './members/queries.ts'

const EMPTY: SignupForm = {
  login_id: '',
  display_name: '',
  email: '',
  phone: '',
  password: '',
  password_confirm: '',
}

const SAVED = '등록했습니다'

/** 회원 등록 (설계 4.5절: 가입과 같은 칸, 사용자 역할로만 만듦) */
export function MemberNewPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const change = (part: Partial<SignupForm>) => setForm((old) => ({ ...old, ...part }))
  const submit = useSubmit(
    async () => {
      const made = await createMember(form)
      await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
      const state: MembersNotice = { notice: SAVED, good: true }
      // 만든 회원의 번호가 오면 상세로, 아니면 그 아이디로 찾은 목록으로 간다.
      if (typeof made?.id === 'number') await navigate(memberPath(made.id), { state, replace: true })
      else {
        const loginId = made?.login_id ?? form.login_id.trim().toLowerCase()
        await navigate(membersPath({ q: loginId, role: '', status: '', page: '' }), { state, replace: true })
      }
    },
    (error) => {
      if (clearsPassword.signup(error)) change({ password: '', password_confirm: '' })
    },
  )
  // 입력 오류로 비운 비밀번호 칸 아래 안내(Q-204). 칸을 다시 채우면 사라진다.
  const cleared = clearedByInputError(submit.error, clearsPassword.signup)

  return (
    <Page title="새 회원 등록">
      <div className="card narrow">
        <p className="caption">사용자 역할로 등록합니다.</p>
        <form onSubmit={submit.onSubmit} noValidate>
          <Field label="아이디" name="login_id" error={submit.error} hint="4~20자. 영문, 숫자, _">
            {(props) => (
              <input
                {...props}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={form.login_id}
                onChange={(event) => change({ login_id: event.target.value })}
              />
            )}
          </Field>
          <Field label="표시 이름" name="display_name" error={submit.error} hint="1~50자">
            {(props) => (
              <input
                {...props}
                autoComplete="off"
                value={form.display_name}
                onChange={(event) => change({ display_name: event.target.value })}
              />
            )}
          </Field>
          <Field label="이메일" name="email" error={submit.error}>
            {(props) => (
              <input
                {...props}
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={form.email}
                onChange={(event) => change({ email: event.target.value })}
              />
            )}
          </Field>
          <Field
            label="휴대전화 (선택)"
            name="phone"
            error={submit.error}
            hint="숫자 10~11자리. 띄어 쓰거나 -를 넣어도 됩니다"
          >
            {(props) => (
              <input
                {...props}
                inputMode="tel"
                autoComplete="off"
                value={form.phone}
                onChange={(event) => change({ phone: event.target.value })}
              />
            )}
          </Field>
          <NewPasswordField
            label="비밀번호"
            name="password"
            value={form.password}
            error={submit.error}
            onChange={(password) => change({ password })}
            cleared={cleared}
          />
          <Field
            label="비밀번호 확인"
            name="password_confirm"
            error={submit.error}
            again={cleared && form.password_confirm === ''}
          >
            {(props) => (
              <input
                {...props}
                type="password"
                autoComplete="new-password"
                value={form.password_confirm}
                onChange={(event) => change({ password_confirm: event.target.value })}
              />
            )}
          </Field>
          <SaveError error={submit.error} fields={Object.keys(EMPTY)} onRetry={submit.run} />
          <div className="buttons">
            <button className="btn" disabled={submit.busy}>
              등록
            </button>
            <Link to={MEMBERS_PATH}>목록으로</Link>
          </div>
        </form>
      </div>
    </Page>
  )
}
