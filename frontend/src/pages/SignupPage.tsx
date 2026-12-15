import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { signup, type SignupForm } from '../api/auth.ts'
import { withAfterUnknownMessage, withUnknownResultMessage } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { PlainFrame } from '../components/Brand.tsx'
import { Field, SaveError } from '../components/form.tsx'
import { NewPasswordField } from '../components/NewPasswordField.tsx'
import { clearedByInputError, clearsPassword } from '../lib/password.ts'
import { useSubmit } from '../lib/useSubmit.ts'
import { signedUpState } from '../auth/loginNotice.ts'
import type { LoginState } from './LoginPage.tsx'

const EMPTY: SignupForm = {
  login_id: '',
  display_name: '',
  email: '',
  phone: '',
  password: '',
  password_confirm: '',
}

export function SignupPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const change = (part: Partial<SignupForm>) => setForm((old) => ({ ...old, ...part }))
  // 이 화면에서 답을 못 받은 일이 있었는지(Q-216). 가입이 되면 화면을 떠나므로 되돌리지 않는다.
  const unknownBefore = useRef(false)
  const submit = useSubmit(
    async () => {
      // 로그인 화면의 아이디 칸에 가입한 아이디를 채운다(Q-199)
      // 답을 못 받으면 “가입됐는지 알 수 없습니다. 로그인해 보세요.”(Q-203). 쓴 글은 비밀번호까지 남는다.
      // 그 뒤 다시 보내 아이디 중복(409)이면 “이미 쓰는 아이디입니다. 방금 가입이 됐을 수 있으니 로그인해 보세요.”(Q-216)
      const done = await withAfterUnknownMessage(
        withUnknownResultMessage(signup(form), MESSAGES.SIGNUP_UNKNOWN),
        unknownBefore,
        'DUPLICATE_LOGIN_ID',
        MESSAGES.SIGNUP_DUPLICATE_AFTER_UNKNOWN,
      )
      const state: LoginState = signedUpState(done, form.login_id)
      await navigate('/login', { state })
    },
    (error) => {
      if (clearsPassword.signup(error)) change({ password: '', password_confirm: '' })
    },
  )
  // 입력 오류로 비운 비밀번호 칸 아래 안내(Q-204). 칸을 다시 채우면 사라진다.
  const cleared = clearedByInputError(submit.error, clearsPassword.signup)

  return (
    <PlainFrame>
      <h1>회원가입</h1>
      <form onSubmit={submit.onSubmit} noValidate>
        <Field label="아이디" name="login_id" error={submit.error} hint="4~20자. 영문, 숫자, _">
          {(props) => (
            <input
              {...props}
              autoComplete="username"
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
              autoComplete="name"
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
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={form.email}
              onChange={(event) => change({ email: event.target.value })}
            />
          )}
        </Field>
        <Field label="휴대전화 (선택)" name="phone" error={submit.error} hint="숫자 10~11자리. 띄어 쓰거나 -를 넣어도 됩니다">
          {(props) => (
            <input
              {...props}
              inputMode="tel"
              autoComplete="tel"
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
        <button className="btn" disabled={submit.busy}>
          가입
        </button>
      </form>
      <Link to="/login">로그인</Link>
    </PlainFrame>
  )
}
