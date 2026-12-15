import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useCan, useMenuName } from '../../auth/session.ts'
import { LeaveDialog } from '../../components/LeaveDialog.tsx'
import { Page } from '../../components/Page.tsx'
import { leaveDialogText } from '../../lib/results.ts'
import { useLeaveCheck } from '../../lib/useLeaveCheck.ts'
import { RowsTab } from './results/RowsTab.tsx'
import { UploadTab } from './results/UploadTab.tsx'
import { useResultBundle } from './results/useResultBundle.ts'

const TABS = [
  { key: 'upload', name: '올리기' },
  { key: 'latest', name: '최신 상태' },
  { key: 'hourly', name: '시간대' },
]

export function ResultsPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('RESULTS', '전처리 결과 관리')
  const can = useCan('RESULTS')
  const bundle = useResultBundle(can('CREATE'))
  const leave = useLeaveCheck({ dirty: bundle.dirty, discard: bundle.discardNow, forget: bundle.forget })
  const [params] = useSearchParams()
  const tab = params.get('tab') ?? 'upload'

  // 묻는 창의 글은 창을 연 때의 것으로 둔다. 그사이 반영이 끝나도 글이 바뀌지 않는다(Q-138).
  const [asked, setAsked] = useState({ asking: false, applying: false })
  if (asked.asking !== leave.asking) setAsked({ asking: leave.asking, applying: bundle.busy === 'apply' })
  const dialog = leaveDialogText(leave.asking && asked.asking ? asked.applying : bundle.busy === 'apply')

  /** 탭을 옮겨도 고른 조건은 남기고 쪽만 처음으로 돌린다. */
  function tabPath(key: string): string {
    const next = new URLSearchParams(params)
    next.delete('page')
    next.set('tab', key)
    return `?${next}`
  }

  return (
    <Page title={title}>
      <nav className="tabs" aria-label="전처리 결과 관리">
        {TABS.map(({ key, name }) => (
          <Link key={key} to={tabPath(key)} aria-current={key === tab ? 'page' : undefined}>
            {name}
          </Link>
        ))}
      </nav>
      {tab === 'latest' ? (
        <RowsTab key="latest" kind="bin_latest" />
      ) : tab === 'hourly' ? (
        <RowsTab key="hourly" kind="bin_hourly" />
      ) : (
        <UploadTab bundle={bundle} can={can} leaving={leave.asking} />
      )}
      <LeaveDialog
        open={leave.asking}
        title={dialog.title}
        text={dialog.text}
        leaveText={dialog.leaveText}
        onStay={leave.stay}
        onLeave={leave.leave}
      />
    </Page>
  )
}
