// 회원 상세의 단추들 (설계 5.3절). 권한이 없거나 위임 범위 밖이면 서버가 403을 주고 문구만 보인다(요구사항 6절).
import { useState } from 'react'
import { changeRole, deleteMember, issuePassword, setMemberActive, type IssuePasswordForm } from '../../../api/members.ts'
import type { Role } from '../../../api/types.ts'
import { Field, SaveError } from '../../../components/form.tsx'
import { LeaveDialog } from '../../../components/LeaveDialog.tsx'
import { NewPasswordField } from '../../../components/NewPasswordField.tsx'
import { ROLE_NAMES, STATUS_NAMES } from '../../../lib/labels.ts'
import { activeButtonText, CHANGEABLE_ROLES, offConfirmText, roleConfirmTitle } from '../../../lib/members.ts'
import { clearedByInputError, clearsPassword } from '../../../lib/password.ts'
import { useSubmit } from '../../../lib/useSubmit.ts'
import type { ActionProps } from '../MemberDetailPage.tsx'

const EMPTY_PASSWORD: IssuePasswordForm = { new_password: '', new_password_confirm: '' }

/**
 * 새 비밀번호 (FR-28). 서버가 답한 실패면 두 칸을 비우고, 답을 못 받았으면 남긴다.
 * 입력 오류(400·409)로 비웠으면 비운 칸 아래에 “비밀번호를 다시 입력해 주세요”(2026-12-09 Q-204, 요구사항 6절).
 * 500 등으로 비울 때는 보이지 않는다.
 */
export function IssuePassword({ member, afterSave, onFail, startAction }: ActionProps) {
  const [form, setForm] = useState(EMPTY_PASSWORD)
  const change = (part: Partial<IssuePasswordForm>) => setForm((old) => ({ ...old, ...part }))
  const submit = useSubmit(
    async () => {
      startAction()
      await issuePassword(member.id, form)
      setForm(EMPTY_PASSWORD)
      await afterSave('새 비밀번호를 정했습니다. 이 회원의 로그인은 모두 끝났습니다')
    },
    (error) => {
      if (onFail(error)) return
      if (clearsPassword.issue(error)) setForm(EMPTY_PASSWORD)
    },
  )
  const cleared = clearedByInputError(submit.error, clearsPassword.issue)
  return (
    <section className="card narrow" aria-labelledby="issue-password">
      <h2 id="issue-password">새 비밀번호</h2>
      <form onSubmit={submit.onSubmit} noValidate>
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
        <SaveError error={submit.error} fields={Object.keys(EMPTY_PASSWORD)} onRetry={submit.run} />
        <button className="btn" disabled={submit.busy}>
          새 비밀번호 정하기
        </button>
      </form>
    </section>
  )
}

/** 계정 켜고 끄기. 끌 때만 한 번 더 묻는다(Q-194). “취소”면 아무것도 보내지 않는다. */
export function StatusChange({ member, afterSave, onFail, startAction, reload }: ActionProps) {
  const active = member.status === 'ACTIVE'
  const [asking, setAsking] = useState(false)
  const off = offConfirmText(member.display_name, member.login_id)
  const submit = useSubmit(
    async () => {
      startAction()
      await setMemberActive(member.id, !active)
      await afterSave(active ? '계정을 껐습니다' : '계정을 켰습니다')
    },
    (error) => void onFail(error),
  )
  return (
    <section className="card narrow" aria-labelledby="member-status">
      <h2 id="member-status">계정 상태</h2>
      <p>지금: {STATUS_NAMES[member.status] ?? member.status}</p>
      <SaveError error={submit.error} onRetry={submit.run} onReload={() => void reload()} />
      <button type="button" className="btn" onClick={active ? () => setAsking(true) : submit.run} disabled={submit.busy}>
        {activeButtonText(member.status)}
      </button>
      <LeaveDialog
        open={asking && active}
        title={off.title}
        text={off.text}
        stayText="취소"
        leaveText="끄기"
        onStay={() => setAsking(false)}
        onLeave={() => {
          setAsking(false)
          submit.run()
        }}
      />
    </section>
  )
}

/**
 * 역할 바꾸기. 최고관리자만, 아래 세 역할 사이에서만(설계 3.2절). 바뀌면 서버가 그 회원의 위임을 모두 끈다.
 * 보내기 전에 한 번 더 묻는다(Q-194). “취소”(Esc도)면 아무것도 보내지 않고 새 역할 칸을 지금 역할로 되돌린다(2026-12-09 Q-210).
 */
export function RoleChange({ member, afterSave, onFail, startAction, reload }: ActionProps) {
  const original: Role | '' = CHANGEABLE_ROLES.includes(member.role) ? member.role : ''
  const [role, setRole] = useState<Role | ''>(original)
  const [asking, setAsking] = useState(false)
  const submit = useSubmit(
    async () => {
      if (role === '') return
      startAction()
      await changeRole(member.id, role)
      await afterSave('역할을 바꿨습니다')
    },
    (error) => void onFail(error),
  )
  return (
    <section className="card narrow" aria-labelledby="member-role">
      <h2 id="member-role">역할 바꾸기</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (role !== '' && role !== member.role && !submit.busy) setAsking(true)
        }}
        noValidate
      >
        <Field label="새 역할" name="role" error={submit.error}>
          {(props) => (
            <select {...props} value={role} onChange={(event) => setRole(event.target.value as Role | '')}>
              {role === '' && <option value="">고르세요</option>}
              {CHANGEABLE_ROLES.map((item) => (
                <option key={item} value={item}>
                  {ROLE_NAMES[item]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <SaveError error={submit.error} fields={['role']} onRetry={submit.run} onReload={() => void reload()} />
        <button className="btn" disabled={submit.busy || role === '' || role === member.role}>
          역할 바꾸기
        </button>
      </form>
      <LeaveDialog
        open={asking && role !== ''}
        title={role === '' ? '' : roleConfirmTitle(member.display_name, member.login_id, ROLE_NAMES[role])}
        text=""
        stayText="취소"
        leaveText="바꾸기"
        onStay={() => {
          setAsking(false)
          setRole(original)
        }}
        onLeave={() => {
          setAsking(false)
          submit.run()
        }}
      />
    </section>
  )
}

/** 회원 삭제. 되돌릴 수 없어 한 번 더 묻는다(설계 5.3절, FR-29). */
export function DeleteMember({ member, afterSave, onFail, startAction, reload }: ActionProps) {
  const [asking, setAsking] = useState(false)
  const submit = useSubmit(
    async () => {
      startAction()
      await deleteMember(member.id)
      await afterSave('삭제했습니다')
    },
    (error) => void onFail(error),
  )
  return (
    <section className="card narrow" aria-labelledby="member-delete">
      <h2 id="member-delete">회원 삭제</h2>
      <SaveError error={submit.error} onRetry={submit.run} onReload={() => void reload()} />
      <button type="button" className="btn btn-warn" onClick={() => setAsking(true)} disabled={submit.busy}>
        삭제
      </button>
      <LeaveDialog
        open={asking}
        title="회원을 삭제할까요?"
        text="되돌릴 수 없습니다. 이름은 “삭제한 회원”으로 바뀌고 이메일과 휴대전화는 지워집니다. 아이디는 다시 쓸 수 없습니다."
        stayText="취소"
        leaveText="삭제"
        onStay={() => setAsking(false)}
        onLeave={() => {
          setAsking(false)
          submit.run()
        }}
      />
    </section>
  )
}
