import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { loginLockedMessage } from '../api/messages.ts'
import { startSession } from '../auth/session.ts'
import { PlainFrame } from '../components/Brand.tsx'
import { Field, SaveError } from '../components/form.tsx'
import { clearsPassword } from '../lib/password.ts'
import { useSubmit } from '../lib/useSubmit.ts'

/** 로그인 화면으로 보낼 때 함께 주는 글 */
export interface LoginState {
  notice?: string
  /** 잘된 일을 알리는 글이면 true */
  good?: boolean
  /** 아이디 칸에 미리 채울 값(가입한 아이디, Q-199) */
  loginId?: string
}

const FIELDS = ['login_id', 'password']

export function LoginPage() {
  const state = useLocation().state as LoginState | null
  const navigate = useNavigate()
  const [loginId, setLoginId] = useState(state?.loginId ?? '')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  // 로그인 잠김(429 LOGIN_LOCKED): 받은 때부터 retry_after_seconds로 센 풀리는 시각과 지금 시각(2026-12-10 Q-217)
  const [lockedUntil, setLockedUntil] = useState<number | undefined>(undefined)
  const [now, setNow] = useState(0)
  const submit = useSubmit(
    async () => {
      setTried(true)
      setLockedUntil(undefined)
      await startSession(loginId, password)
      await navigate('/', { replace: true })
    },
    (error) => {
      if (clearsPassword.login(error)) setPassword('')
      if (error.code === 'LOGIN_LOCKED' && typeof error.retryAfterSeconds === 'number') {
        const at = Date.now()
        setNow(at)
        setLockedUntil(at + error.retryAfterSeconds * 1000)
      }
    },
  )
  // 남은 시간은 1초마다 줄고 0이 되면 멈춘다
  useEffect(() => {
    if (lockedUntil === undefined) return
    const timer = setInterval(() => {
      const at = Date.now()
      setNow(at)
      if (at >= lockedUntil) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [lockedUntil])
  const lockLeft = lockedUntil === undefined ? undefined : Math.max(0, Math.round((lockedUntil - now) / 1000))

  return (
    <PlainFrame>
      <h1>로그인</h1>
      {state?.notice && !tried && (
        <p className={state.good ? 'notice' : 'notice notice-warn'} role={state.good ? 'status' : 'alert'}>
          {state.notice}
        </p>
      )}
      <form onSubmit={submit.onSubmit} noValidate>
        <Field label="아이디" name="login_id" error={submit.error}>
          {(props) => (
            <input
              {...props}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={loginId}
              onChange={(event) => setLoginId(event.target.value)}
            />
          )}
        </Field>
        <Field label="비밀번호" name="password" error={submit.error}>
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
        </Field>
        {lockLeft === undefined ? (
          <SaveError error={submit.error} fields={FIELDS} onRetry={submit.run} />
        ) : lockLeft > 0 ? (
          // 서버 문구와 같은 분·초 모양으로 다시 씀(Q-217). 머무름, 비밀번호 칸은 비우지 않음(Q-123)
          <div className="notice notice-warn" role="alert">
            <span>{loginLockedMessage(lockLeft)}</span>
          </div>
        ) : (
          // 0이 되면 잠김 문구 대신 “이제 다시 로그인할 수 있습니다”(Q-217). 경고가 아니므로 보통 알림으로
          <p className="notice" role="status">
            {loginLockedMessage(0)}
          </p>
        )}
        <button className="btn" disabled={submit.busy}>
          로그인
        </button>
      </form>
      <Link to="/signup">회원가입</Link>
    </PlainFrame>
  )
}
