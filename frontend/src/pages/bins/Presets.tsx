import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toApiError, type ApiError } from '../../api/errors.ts'
import { createPreset, deletePreset, fetchPresets, type Preset } from '../../api/presets.ts'
import { recheckMe, useCan } from '../../auth/session.ts'
import { MESSAGES } from '../../api/messages.ts'
import { Field, SaveError } from '../../components/form.tsx'
import { useDismissPeriodFallback } from '../../components/PeriodNotice.tsx'
import { Loading, ShortLoadError } from '../../components/states.tsx'
import type { ListFilter } from '../../lib/bins.ts'
import {
  PRESET_MAX,
  presetBody,
  presetConditionText,
  presetNameCount,
  presetFull,
  presetPath,
  presetSaveError,
  showsLimitHint,
} from '../../lib/presets.ts'
import { queryClient } from '../../lib/queryClient.ts'
import { useSubmit } from '../../lib/useSubmit.ts'

export const PRESETS_KEY = ['presets']

/**
 * 조회 조건 저장과 불러오기 (설계 5.3절 목록, FR-25). 목록 화면 안의 창이다(기획서 160줄).
 * 지금 목록의 조건(주소)을 이름 붙여 저장하고, 불러오면 그 조건으로 목록 주소가 바뀐다. 고치기는 없다.
 */
export function Presets({ filter }: { filter: ListFilter }) {
  const can = useCan('PRESETS')
  if (!can('READ')) return null
  return (
    <details className="card presets">
      <summary>저장한 조회 조건</summary>
      <PresetsBody filter={filter} canSave={can('CREATE')} />
    </details>
  )
}

function PresetsBody({ filter, canSave }: { filter: ListFilter; canSave: boolean }) {
  const navigate = useNavigate()
  // 불러오기도 새로 조회한 것이라 “가장 최근 기간을 보여 줍니다” 알림을 지운다(재E3-6).
  const dismissFallback = useDismissPeriodFallback()
  const presets = useQuery({
    queryKey: PRESETS_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchPresets({ signal }),
  })
  const [notice, setNotice] = useState<string>()
  const remove = useRemove(setNotice)
  const items = presets.data ?? []

  return (
    <div className="presets-body">
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {canSave && <SaveForm filter={filter} onSaved={setNotice} count={presets.data?.length} removed={remove.removed} />}
      <h3>
        저장한 것 {presets.data ? `${items.length} / ${PRESET_MAX}개` : ''}
      </h3>
      {remove.failed && <SaveError error={remove.failed} onRetry={remove.retry} onReload={() => void presets.refetch()} />}
      {presets.error && !presets.isFetching ? (
        <ShortLoadError error={presets.error} onRetry={() => void presets.refetch()} />
      ) : presets.data === undefined ? (
        <Loading />
      ) : items.length === 0 ? (
        <p className="sub">저장한 조회 조건이 없습니다</p>
      ) : (
        <ul className="preset-list">
          {items.map((preset) => (
            <li key={preset.id}>
              <span className="preset-name">{preset.name}</span>
              <span className="cell-sub">{presetConditionText(preset)}</span>
              <span className="buttons">
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    setNotice(undefined)
                    dismissFallback()
                    void navigate(presetPath(preset, filter.period))
                  }}
                >
                  불러오기
                </button>
                {canSave && (
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={remove.busy}
                    onClick={() => remove.start(preset)}
                  >
                    {remove.busyId === preset.id ? '지우는 중' : '지우기'}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** 이름을 붙여 지금 조건을 저장한다. 보내는 동안 또 누른 것은 무시한다. */
function SaveForm({
  filter,
  onSaved,
  count,
  removed,
}: {
  filter: ListFilter
  onSaved: (text: string | undefined) => void
  count?: number
  /** 이 창에서 조건을 지운 횟수 */
  removed: number
}) {
  const [name, setName] = useState('')
  const submit = useSubmit(async () => {
    onSaved(undefined)
    const saved = await createPreset(presetBody(name, filter))
    setName('')
    onSaved(`저장했습니다: “${saved?.name ?? name}”`)
    await queryClient.invalidateQueries({ queryKey: PRESETS_KEY })
  })
  const full = presetFull(count)
  // 11개째 저장의 409(PRESET_LIMIT)를 보이는 중에 하나를 지우면 그 글을 거둔다(Q-226: 지우면 다시 저장할 수 있음).
  // 다른 창에서 저장해 이 창의 개수가 옛것이면 지운 뒤에도 개수가 같을 수 있어, 개수가 아니라 지운 횟수로 본다.
  const { error: saveError, reset: resetSave } = submit
  const seenRemoved = useRef(removed)
  useEffect(() => {
    if (seenRemoved.current === removed) return
    seenRemoved.current = removed
    if (saveError?.code === 'PRESET_LIMIT') resetSave()
  }, [removed, saveError, resetSave])
  return (
    <form className="preset-save" noValidate onSubmit={submit.onSubmit}>
      <p className="sub">저장할 조건: {presetConditionText(presetBody('', filter))} (기간과 쪽은 저장하지 않음)</p>
      <Field label="이름" name="name" error={submit.error} hint={`1~30자, 겹치지 않게 · ${presetNameCount(name)}`}>
        {(props) => <input {...props} value={name} onChange={(event) => setName(event.target.value)} />}
      </Field>
      <SaveError error={presetSaveError(submit.error)} fields={['name']} onRetry={submit.run} onReload={() => void queryClient.invalidateQueries({ queryKey: PRESETS_KEY })} />
      <div className="buttons">
        {/* 10개가 저장돼 있으면 단추를 끄고 옆에 안내(Q-226). 하나를 지우면 다시 켜진다. */}
        <button className="btn" disabled={submit.busy || full}>
          {submit.busy ? '저장하는 중' : '지금 조건 저장'}
        </button>
        {showsLimitHint(count, submit.error) && <span className="sub">{MESSAGES.PRESET_FULL}</span>}
      </div>
    </form>
  )
}

/**
 * 지우기. 한 번에 하나만 보낸다. 남의 것(403)이나 이미 지운 것(404)이면 문구를 보이고 목록을 다시 불러온다.
 * 403이면 메뉴를 다시 확인한다(권한이 사라졌으면 창을 숨김).
 */
function useRemove(setNotice: (text: string | undefined) => void) {
  const running = useRef(false)
  const [busyId, setBusyId] = useState<number>()
  const [failed, setFailed] = useState<ApiError>()
  const [last, setLast] = useState<Preset>()
  const [removed, setRemoved] = useState(0)

  async function send(preset: Preset) {
    if (running.current) return
    running.current = true
    setBusyId(preset.id)
    setFailed(undefined)
    setNotice(undefined)
    setLast(preset)
    try {
      await deletePreset(preset.id)
      setNotice(`지웠습니다: “${preset.name}”`)
      setRemoved((count) => count + 1)
      await queryClient.invalidateQueries({ queryKey: PRESETS_KEY })
    } catch (cause) {
      const error = toApiError(cause)
      setFailed(error)
      if (error.status === 403) void recheckMe().catch(() => {})
      if (error.status === 403 || error.status === 404) void queryClient.invalidateQueries({ queryKey: PRESETS_KEY })
    } finally {
      running.current = false
      setBusyId(undefined)
    }
  }

  return {
    busy: busyId !== undefined,
    busyId,
    failed,
    /** 지운 횟수 */
    removed,
    start: (preset: Preset) => void send(preset),
    retry: () => {
      if (last) void send(last)
    },
  }
}
