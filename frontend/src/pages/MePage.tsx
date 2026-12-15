import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { isLoginRequired, toApiError } from '../api/errors.ts'
import { MESSAGES } from '../api/messages.ts'
import { fetchProfile, saveProfile, type ProfileForm } from '../api/profile.ts'
import type { Profile } from '../api/types.ts'
import { setMyName } from '../auth/session.ts'
import { Field, SaveError } from '../components/form.tsx'
import { Page } from '../components/Page.tsx'
import { QueryView } from '../components/states.tsx'
import { JOIN_ROUTE_NAMES, ROLE_NAMES, STATUS_NAMES } from '../lib/labels.ts'
import { editLanded } from '../lib/members.ts'
import { queryClient } from '../lib/queryClient.ts'
import { useSubmit } from '../lib/useSubmit.ts'

const PROFILE_KEY = ['profile']
const FIELDS = ['display_name', 'email', 'phone']

export function MePage() {
  const query = useQuery({ queryKey: PROFILE_KEY, queryFn: ({ signal }) => fetchProfile(signal) })
  const [editing, setEditing] = useState(false)
  // 고치기를 마친 뒤의 알림: 저장하면 “저장했습니다”, “지금 상태 확인”으로 들어간 것을 알면 “저장됐습니다”(Q-203)
  const [notice, setNotice] = useState<string>()

  function onSaved(profile: Profile, message: string) {
    queryClient.setQueryData(PROFILE_KEY, profile)
    setMyName(profile.display_name)
    setEditing(false)
    setNotice(message)
  }

  function startEditing() {
    setNotice(undefined)
    setEditing(true)
  }

  return (
    <Page title="내 정보">
      <QueryView query={query}>
        {(profile) => (
          <div className="card narrow">
            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}
            <dl className="facts">
              <dt>아이디</dt>
              <dd>{profile.login_id}</dd>
              {!editing && <EditableFacts profile={profile} />}
              <dt>역할</dt>
              <dd>{ROLE_NAMES[profile.role]}</dd>
              <dt>계정 상태</dt>
              <dd>{STATUS_NAMES[profile.status]}</dd>
              <dt>가입일</dt>
              <dd>{profile.created_at}</dd>
              <dt>등록 경로</dt>
              <dd>{JOIN_ROUTE_NAMES[profile.join_route]}</dd>
            </dl>
            {editing ? (
              <EditForm profile={profile} onSaved={onSaved} onCancel={() => setEditing(false)} />
            ) : (
              <div className="buttons">
                <button type="button" className="btn" onClick={startEditing}>
                  고치기
                </button>
                <Link to="/me/password">비밀번호 변경</Link>
              </div>
            )}
          </div>
        )}
      </QueryView>
    </Page>
  )
}

function EditableFacts({ profile }: { profile: Profile }) {
  return (
    <>
      <dt>표시 이름</dt>
      <dd>{profile.display_name}</dd>
      <dt>이메일</dt>
      <dd>{profile.email ?? '없음'}</dd>
      <dt>휴대전화</dt>
      <dd>{profile.phone ?? '없음'}</dd>
    </>
  )
}

interface EditFormProps {
  profile: Profile
  onSaved: (profile: Profile, message: string) => void
  onCancel: () => void
}

/**
 * 표시 이름·이메일·휴대전화 고치기. 실패하면 쓴 글을 그대로 둔다.
 * 답을 못 받으면(RESULT_UNKNOWN) “지금 상태 확인”을 누른다(2026-12-09 Q-203, 재점검 E1-2. 대기 목록 고치기와 같은 방식):
 * 지금 값을 불러와 보낸 값이 들어갔으면 고치기를 닫고 “저장됐습니다”, 아니면 저장 경고를 지우고 쓴 글을 둔 채
 * “저장되지 않았습니다. 다시 저장해 주세요”. 불러오지 못하면 저장 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”.
 * 지금 값은 화면의 조회를 다시 부르지 않고 따로 묻는다(실패해도 새로고침 실패 알림이 겹치지 않게, 경고는 하나만).
 */
function EditForm({ profile, onSaved, onCancel }: EditFormProps) {
  const [form, setForm] = useState<ProfileForm>({
    display_name: profile.display_name,
    email: profile.email ?? '',
    phone: profile.phone ?? '',
  })
  const change = (part: Partial<ProfileForm>) => setForm((old) => ({ ...old, ...part }))
  // 마지막으로 보낸 값. “지금 상태 확인”이 이것과 견준다.
  const sent = useRef<ProfileForm>(undefined)
  const checking = useRef(false)
  const [notSaved, setNotSaved] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const submit = useSubmit(async () => {
    setNotSaved(false)
    setCheckFailed(false)
    sent.current = form
    onSaved(await saveProfile(form), '저장했습니다')
  })

  async function check() {
    const asked = sent.current
    if (!asked || checking.current) return
    checking.current = true
    setCheckFailed(false)
    try {
      const now = await fetchProfile()
      if (editLanded(asked, now)) {
        onSaved(now, MESSAGES.CHECK_SAVED)
        return
      }
      queryClient.setQueryData(PROFILE_KEY, now)
      setMyName(now.display_name)
      sent.current = undefined
      submit.reset()
      setNotSaved(true)
    } catch (cause) {
      if (isLoginRequired(toApiError(cause))) return // 로그인 화면으로 가는 중
      setCheckFailed(true)
    } finally {
      checking.current = false
    }
  }

  return (
    <form onSubmit={submit.onSubmit} noValidate>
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
      <Field
        label="휴대전화 (선택)"
        name="phone"
        error={submit.error}
        hint="숫자 10~11자리. 띄어 쓰거나 -를 넣어도 됩니다. 비우면 지워집니다"
      >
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
      <SaveError
        error={submit.error}
        fields={FIELDS}
        onRetry={submit.run}
        onReload={() => void check()}
        reloadFailed={checkFailed}
      />
      {notSaved && (
        <p className="notice notice-warn" role="alert">
          {MESSAGES.CHECK_NOT_SAVED}
        </p>
      )}
      <div className="buttons">
        <button className="btn" disabled={submit.busy}>
          저장
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={submit.busy}>
          취소
        </button>
      </div>
    </form>
  )
}
