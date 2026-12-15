import { Link, useSearchParams } from 'react-router'
import { Page } from '../../components/Page.tsx'
import { RAW_TABS, rawTab, rawTabPath } from '../../lib/raw.ts'
import { RawTab } from './raw/RawTab.tsx'
import { useMenuName } from '../../auth/session.ts'

/** 별도 데이터 관리: 원본 CSV 3개를 파일별로 조회한다(설계 5.1절, 요구사항 FR-20). */
export function RawPage() {
  // 화면 이름은 메뉴의 지금 이름(Q-199). 못 찾으면 정한 이름
  const title = useMenuName('RAW', '별도 데이터 관리')
  const [params] = useSearchParams()
  const tab = rawTab(params)
  return (
    <Page title={title}>
      <nav className="tabs tabs-wrap" aria-label="원본 파일">
        {RAW_TABS.map((item) => (
          <Link
            key={item.kind}
            to={rawTabPath(tab, params, item)}
            aria-current={item.kind === tab.kind ? 'page' : undefined}
          >
            {item.name} <span className="tab-file">{item.file}</span>
          </Link>
        ))}
      </nav>
      <RawTab key={tab.kind} tab={tab} />
    </Page>
  )
}
