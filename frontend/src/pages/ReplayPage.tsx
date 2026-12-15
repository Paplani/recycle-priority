// 지난 자료 재생 (설계 5.3절 “지난 자료 재생 자세히”, FR-32). 서버는 열 때 한 번만 부른다.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { NavigationType, useLocation, useNavigate, useNavigationType } from 'react-router'
import { MESSAGES } from '../api/messages.ts'
import { useMenuName } from '../auth/session.ts'
import { Page } from '../components/Page.tsx'
import { LoadError, Loading } from '../components/states.tsx'
import { StatusMark } from '../components/StatusMark.tsx'
import { addressTime, minuteText, openAt, stepTime, viewAt, type Replay, type ReplayCounts } from '../lib/replay.ts'
import { Controls, usePlayer } from './replay/Player.tsx'
import { replayQueryOptions } from './replay/queries.ts'
import { ZoneGrid, type OpenBin } from './replay/ZoneGrid.tsx'

/** 이 화면이 스스로 주소의 시각을 고친 이동에 붙이는 표시 */
interface ReplayAddressState {
  replayAddress?: true
}

/**
 * 화면을 연 번호. 이 화면이 주소의 시각을 고친 것은 새로 연 것이 아니다.
 * 보던 중에 메뉴 줄의 “지난 자료 재생”을 누르거나 뒤로 가기로 다른 시각의 주소로 오면 새로 연 것으로 본다.
 */
function useOpening(): string {
  const location = useLocation()
  const own =
    useNavigationType() === NavigationType.Replace && (location.state as ReplayAddressState | null)?.replayAddress === true
  const [opening, setOpening] = useState(location.key)
  if (own || opening === location.key) return opening
  setOpening(location.key)
  return location.key
}

export function ReplayPage() {
  const opening = useOpening()
  return <Opened key={opening} opening={opening} />
}

function Opened({ opening }: { opening: string }) {
  const title = useMenuName('REPLAY', '지난 자료 재생')
  const queryClient = useQueryClient()
  const options = replayQueryOptions(opening)
  const query = useQuery(options)
  // 다시 시도·새로고침은 처음부터 다시 불러온다.
  const reload = () => void queryClient.resetQueries({ queryKey: options.queryKey })
  const replay = query.data === 'NO_RAW' ? undefined : query.data

  return (
    <Page
      title={title}
      meta={
        <>
          {replay && <p className="caption">{`${minuteText(replay.startText)} ~ ${minuteText(replay.endText)}`}</p>}
          <p className="caption">원본 측정 기준(정제 전). 대시보드의 반영 결과와 다를 수 있습니다</p>
        </>
      }
    >
      {replay ? (
        <Replaying replay={replay} />
      ) : (
        <>
          <Controls />
          {query.error ? (
            <LoadError error={query.error} onRetry={reload} />
          ) : query.data === 'NO_RAW' ? (
            <NoRaw onRefresh={reload} />
          ) : (
            <Loading />
          )}
        </>
      )}
    </Page>
  )
}

/** 원본 측정·수거가 0줄(Q-245) */
function NoRaw({ onRefresh }: { onRefresh: () => void }) {
  return (
    <div className="state">
      <p>{MESSAGES.REPLAY_NO_RAW}</p>
      <button type="button" className="btn replay-refresh" onClick={onRefresh}>
        새로고침
      </button>
    </div>
  )
}

/** 주소의 시각을 읽고 고친다. 앞에서 쓴 것과 같은 시각이면 다시 쓰지 않는다. */
function useAddressTime(): { at: string | null; write: (time: string) => void } {
  const navigate = useNavigate()
  const { search } = useLocation()
  const latest = useRef(search)
  latest.current = search
  const at = addressTime(search)
  const written = useRef(at)
  const write = useCallback(
    (time: string) => {
      if (written.current === time) return
      written.current = time
      const params = new URLSearchParams(latest.current)
      params.set('at', time)
      const state: ReplayAddressState = { replayAddress: true }
      void navigate({ search: `?${params}` }, { replace: true, preventScrollReset: true, state })
    },
    [navigate],
  )
  return { at, write }
}

const NOTICES = { OUT_OF_RANGE: MESSAGES.REPLAY_OUT_OF_RANGE, UNREADABLE: MESSAGES.REPLAY_UNREADABLE }

/** 자료를 받은 뒤의 화면 */
function Replaying({ replay }: { replay: Replay }) {
  const { at, write } = useAddressTime()
  // 주소는 열 때 한 번만 읽는다. 그 뒤로는 이 화면이 주소를 고친다.
  const [opened] = useState(() => openAt(replay, at))
  const [notice, setNotice] = useState(opened.notice)
  const writeStep = useCallback((step: number) => write(stepTime(replay, step)), [replay, write])
  // 바로잡은 시각을 주소에 쓴다. 시각이 없는 주소로 열었으면 그대로 둔다.
  const hadTime = useRef(at !== null)
  useEffect(() => {
    if (hadTime.current) writeStep(opened.step)
  }, [opened, writeStep])

  // 작은 칸을 연 수거함. 사람이 시각을 옮기면(재생·끌기) 주소 알림과 함께 닫는다.
  const [openBin, setOpenBin] = useState<OpenBin | null>(null)
  const onMove = () => {
    setNotice(null)
    setOpenBin(null)
  }
  const player = usePlayer(replay, opened.step, { onAddress: writeStep, onMove })
  const view = useMemo(() => viewAt(replay, player.step), [replay, player.step])

  // 칸을 누르면 재생을 멈추고 작은 칸을 연다. 연 칸을 다시 누르면 닫는다.
  const pause = useRef(player.pause)
  pause.current = player.pause
  const pickBin = useCallback((binId: string, button: HTMLButtonElement) => {
    pause.current()
    setOpenBin((before) => (before?.binId === binId ? null : { binId, button }))
  }, [])

  return (
    <>
      {notice && (
        <p className="notice" role="status">
          {NOTICES[notice]}
        </p>
      )}
      <Controls replay={replay} player={player} />
      <Counts counts={view.counts} />
      {/* 안내가 나타나고 사라져도 아래 칸이 밀리지 않게 자리를 늘 둔다. */}
      <div className="replay-gaps">
        {view.gaps.map((text) => (
          <p key={text} className="caption">
            {text}
          </p>
        ))}
      </div>
      <ZoneGrid zones={view.zones} openBin={openBin} onPick={pickBin} onClose={() => setOpenBin(null)} />
    </>
  )
}

function Counts({ counts }: { counts: ReplayCounts }) {
  return (
    <p className="replay-counts">
      <span>
        <StatusMark status="over" /> {counts.over}개
      </span>
      {' · '}
      <span>
        <StatusMark status="normal" /> {counts.normal}개
      </span>
      {' · '}
      <span>
        <StatusMark status="unknown" /> {counts.unknown}개
      </span>
      {' · '}
      <span>측정 전 {counts.unmeasured}개</span>
    </p>
  )
}
