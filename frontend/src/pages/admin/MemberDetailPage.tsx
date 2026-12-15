import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { isLoginRequired, toApiError, type ApiError } from '../../api/errors.ts'
import { fetchMember, updateMember, type MemberDetail, type MemberEditForm, type MemberLogList } from '../../api/members.ts'
import { MESSAGES } from '../../api/messages.ts'
import { useCan, useMe } from '../../auth/session.ts'
import { BackToList } from '../../components/BackToList.tsx'
import { DataTable } from '../../components/DataTable.tsx'
import { Field, SaveError } from '../../components/form.tsx'
import { Page } from '../../components/Page.tsx'
import { Pager } from '../../components/Pager.tsx'
import { QueryView } from '../../components/states.tsx'
import { JOIN_ROUTE_NAMES, ROLE_NAMES, STATUS_NAMES } from '../../lib/labels.ts'
import {
  editLanded,
  goesBackToList,
  listToReturn,
  memberLogActionText,
  memberLogActorText,
  memberLogFieldsText,
  memberLogPage,
  memberButtons,
  memberLogPagePath,
  MEMBERS_PATH,
  notFoundNotice,
  type MemberFromList,
  type MembersNotice,
} from '../../lib/members.ts'
import { queryClient } from '../../lib/queryClient.ts'
import { useSubmit } from '../../lib/useSubmit.ts'
import { DeleteMember, IssuePassword, RoleChange, StatusChange } from './members/MemberActions.tsx'
import { memberLogsOptions, MEMBERS_KEY, memberOptions } from './members/queries.ts'

const EDIT_FIELDS = ['display_name', 'email', 'phone']

/** 회원 상세 (설계 5.3절): 고치기·켜고 끄기·새 비밀번호·삭제(한 번 더 확인)·역할 바꾸기, 아래에 작업 기록(Q-161) */
export function MemberDetailPage() {
  const { id = '' } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const query = useQuery(memberOptions(id))
  const [notice, setNotice] = useState<string | undefined>(
    () => (location.state as Partial<MembersNotice> | null)?.notice,
  )

  /** 바꾼 뒤 지금 값을 다시 불러온다. 목록도 다시 부르게 한다. */
  async function afterSave(message: string) {
    setNotice(message)
    await queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
  }

  /** 지운 회원이라 404를 받으면 목록을 다시 불러온다(요구사항 6절, Q-107). true면 다룬 것이다.
   * 주소로 연 상세를 처음 불러올 때의 404도 같다(오류점검 R-4). 알림은 서버 문구 그대로(2026-12-09 Q-205 R-30). */
  function onFail(error: ApiError): boolean {
    if (!goesBackToList(error)) return false
    void queryClient.invalidateQueries({ queryKey: MEMBERS_KEY })
    const state: MembersNotice = { notice: notFoundNotice(error) }
    void navigate(listToReturn(location.state), { state, replace: true })
    return true
  }

  /** 지금 저장된 값을 다시 불러온다. 못 불러오면 undefined */
  async function reload() {
    const result = await query.refetch()
    return result.isSuccess ? result.data : undefined
  }

  const actions = { afterSave, onFail, startAction: () => setNotice(undefined) }

  return (
    <Page title="회원 상세">
      <div className="page-tools">
        <BackToList to={MEMBERS_PATH} />
      </div>
      <QueryView query={query} listPath={MEMBERS_PATH} onNotFound={onFail}>
        {(member) => (
          <>
            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}
            <MemberCard member={member} {...actions} reload={reload} />
            <MemberLogs member={member} />
          </>
        )}
      </QueryView>
    </Page>
  )
}

export interface ActionProps {
  member: MemberDetail
  /** 저장하고 지금 값을 다시 불러온다. */
  afterSave: (message: string) => Promise<void>
  /** 404면 목록으로 가고 true */
  onFail: (error: ApiError) => boolean
  /** 단추를 누르면 앞의 알림을 지운다. */
  startAction: () => void
  /** 저장됐는지 모를 때 지금 상태를 다시 불러온다. */
  reload: () => Promise<MemberDetail | undefined>
}

function MemberCard(props: ActionProps) {
  const { member } = props
  const can = useCan('MEMBERS')
  const isSuper = useMe().data?.user.role === 'SUPER'
  const [editing, setEditing] = useState(false)
  const show = memberButtons(member, can, isSuper)

  return (
    <>
      <div className="card narrow">
        <dl className="facts facts-detail">
          <dt>아이디</dt>
          <dd>{member.login_id}</dd>
          {!editing && <EditableFacts member={member} />}
          <dt>역할</dt>
          <dd>{ROLE_NAMES[member.role] ?? member.role}</dd>
          <dt>계정 상태</dt>
          <dd>{STATUS_NAMES[member.status] ?? member.status}</dd>
          <dt>가입일</dt>
          <dd>{member.created_at}</dd>
          <dt>등록 경로</dt>
          <dd>{JOIN_ROUTE_NAMES[member.join_route] ?? member.join_route}</dd>
        </dl>
        {/* 최고관리자 회원은 바꿀 단추가 없다. 까닭을 한 줄로(2026-12-10 Q-221) */}
        {member.role === 'SUPER' && <p className="caption">{MESSAGES.SUPER_BY_COMMAND}</p>}
        {show.edit && editing && (
          <EditForm {...props} onDone={() => setEditing(false)} />
        )}
        {show.edit && !editing && (
          <div className="buttons">
            <button
              type="button"
              className="btn"
              onClick={() => {
                props.startAction()
                setEditing(true)
              }}
            >
              정보 고치기
            </button>
          </div>
        )}
      </div>
      {show.edit && <IssuePassword {...props} />}
      {show.status && <StatusChange {...props} />}
      {show.role && <RoleChange {...props} />}
      {show.status && <DeleteMember {...props} />}
    </>
  )
}

function EditableFacts({ member }: { member: MemberDetail }) {
  return (
    <>
      <dt>표시 이름</dt>
      <dd>{member.display_name}</dd>
      <dt>이메일</dt>
      <dd>{member.email ?? '없음'}</dd>
      <dt>휴대전화</dt>
      <dd>{member.phone ?? '없음'}</dd>
    </>
  )
}

/**
 * 고칠 수 있는 세 칸(설계 4.5절). 실패하면 쓴 글을 그대로 둔다.
 * 답을 못 받으면(RESULT_UNKNOWN) “지금 상태 확인”을 누른다(2026-12-09 Q-203, 재점검 E2-1. 대기 목록 고치기와 같은 방식):
 * 지금 값을 불러와 보낸 값이 들어갔으면 고치기를 닫고 “저장됐습니다”, 아니면 저장 경고를 지우고 쓴 글을 둔 채
 * “저장되지 않았습니다. 다시 저장해 주세요”. 불러오지 못하면 저장 경고와 단추를 두고 그 아래 “지금 상태를 불러오지 못했습니다”.
 * 그 사이 회원이 지워져 404면 다른 404처럼 목록으로 간다(Q-107). 지금 값은 화면의 조회를 다시 부르지 않고 따로 묻는다(경고는 하나만).
 */
function EditForm({ member, afterSave, onFail, onDone }: ActionProps & { onDone: () => void }) {
  const [form, setForm] = useState<MemberEditForm>({
    display_name: member.display_name,
    email: member.email ?? '',
    phone: member.phone ?? '',
  })
  const change = (part: Partial<MemberEditForm>) => setForm((old) => ({ ...old, ...part }))
  // 마지막으로 보낸 값. “지금 상태 확인”이 이것과 견준다.
  const sent = useRef<MemberEditForm>(undefined)
  const checking = useRef(false)
  const [notSaved, setNotSaved] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const submit = useSubmit(
    async () => {
      setNotSaved(false)
      setCheckFailed(false)
      sent.current = form
      await updateMember(member.id, form)
      onDone()
      await afterSave('저장했습니다')
    },
    (error) => void onFail(error),
  )

  async function check() {
    const asked = sent.current
    if (!asked || checking.current) return
    checking.current = true
    setCheckFailed(false)
    try {
      const now = await fetchMember(String(member.id))
      if (editLanded(asked, now)) {
        onDone()
        await afterSave(MESSAGES.CHECK_SAVED)
        return
      }
      sent.current = undefined
      submit.reset()
      setNotSaved(true)
      // 화면의 값도 지금 값으로(다시 부르지 않음: 실패해도 경고가 겹치지 않게)
      queryClient.setQueryData(memberOptions(String(member.id)).queryKey, now)
    } catch (cause) {
      const error = toApiError(cause)
      if (isLoginRequired(error) || onFail(error)) return // 로그인 화면이나 목록으로 가는 중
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
        hint="숫자 10~11자리. 띄어 쓰거나 -를 넣어도 됩니다. 비우면 지워집니다"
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
      <SaveError
        error={submit.error}
        fields={EDIT_FIELDS}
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
        <button type="button" className="btn" onClick={onDone} disabled={submit.busy}>
          취소
        </button>
      </div>
    </form>
  )
}

/** 그 회원의 작업 기록: 무엇을, 누가, 언제(Q-161). 최근 것부터 20줄씩. 서버 명령으로 한 일은 “서버 명령” */
function MemberLogs({ member }: { member: MemberDetail }) {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()
  const query = useQuery(memberLogsOptions(id, memberLogPage(params)))
  // 쪽을 옮겨도 돌아갈 목록은 남긴다. 위의 알림은 다시 보이지 않게 뺀다.
  const from = location.state as Partial<MemberFromList> | null
  const state = from?.fromList === true ? { fromList: true, list: from.list } : undefined
  return (
    <section className="card" aria-labelledby="member-logs">
      <h2 id="member-logs">작업 기록</h2>
      <QueryView query={query} isEmpty={(data: MemberLogList) => data.items.length === 0}>
        {(data) => (
          <>
            <DataTable
              label="작업 기록"
              columns={['때', '작업', '바꾼 칸', '작업자']}
              rows={data.items.map((log) => [
                log.created_at,
                memberLogActionText(log.action),
                memberLogFieldsText(log.changed_fields),
                memberLogActorText(log),
              ])}
            />
            <Pager
              page={data.page}
              size={data.size}
              total={data.total}
              to={(page) => memberLogPagePath(member.id, page)}
              state={state}
              replace
            />
          </>
        )}
      </QueryView>
    </section>
  )
}
