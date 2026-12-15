// 화면 틀 측정용 화면(tools/measure-shell.mjs가 vite로 묶어 헤드리스 Chrome의 iframe 여러 개에서 연다).
// 실제 Layout(위쪽 띠·왼쪽 메뉴·챗봇)과 몇몇 조각을 그리고, 화면 QA 1차(스타일·배치) 고친 곳의 크기·색을 잰다.
// 주소의 #장면 이름으로 무엇을 그릴지 고른다. 서버는 부르지 않는다(로그인 정보는 미리 넣고, 그 밖의 조회는 실패해도 됨).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Me, MenuCode } from '../src/api/types.ts'
import { Layout } from '../src/auth/Layout.tsx'
import { PlainFrame } from '../src/components/Brand.tsx'
import { RawPage } from '../src/pages/admin/RawPage.tsx'
import { Kpis } from '../src/pages/dashboard/Kpis.tsx'
import { queryClient } from '../src/lib/queryClient.ts'

const scene = location.hash.slice(1)

const MENUS: [MenuCode, string, string | null, 'USER' | 'ADMIN', boolean][] = [
  ['DASHBOARD', '대시보드·기간 비교', '/dashboard', 'USER', true],
  ['BINS', '목록·상세', '/bins', 'USER', true],
  ['INSPECTIONS', '내 점검 요청', '/requests', 'USER', true],
  ['CHATBOT', '챗봇', null, 'USER', false],
  ['MEMBERS', '회원 관리', '/admin/members', 'ADMIN', true],
  ['PERMISSIONS', '권한·메뉴 관리', '/admin/permissions', 'ADMIN', true],
  ['RESULTS', '전처리 결과 관리', '/admin/results', 'ADMIN', true],
  ['RAW', '별도 데이터 관리', '/admin/raw', 'ADMIN', true],
  ['ACTIONS', '조치 요청 관리', '/admin/inspections', 'ADMIN', true],
  ['QUEUE', '수거 작업 대기 목록', '/admin/queue', 'ADMIN', true],
]

function me(role: Me['user']['role'], name: string): Me {
  return {
    user: { id: 1, login_id: 'measure', display_name: name, role },
    menus: MENUS.filter(([, , , area]) => role !== 'USER' || area === 'USER').map(([code, menuName, path, area, inNav]) => ({
      code,
      name: menuName,
      path,
      area,
      in_nav: inNav,
      actions: ['ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS'],
    })),
    first_path: '/dashboard',
  }
}

const LONG50 = '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바'
const who: Record<string, Me> = {
  admin: me('SUPER', '시험 최고관리자'),
  'admin-long': me('SUPER', LONG50),
  user: me('USER', '홍길동'),
}

queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } })
queryClient.setQueryData(['chatbot', 'questions'], [{ id: 'N1', text: '초과 비율은?', kind: 'NUMBER' }])

// 짧은 본문(M-06), 조건 칸 + 결과(M-09, M-25), 라디오(M-01), 권한 표 머리(M-26), 단추(M-30), 정보 목록 아래 단추(M-31), KPI 범례(M-03)
function Parts() {
  return (
    <div>
      <div className="card" id="short">짧은 본문</div>
      <div className="split" id="split">
        <div className="split-side">
          <form className="side-form">
            <div className="list-fields">
              <div className="field">
                <label htmlFor="a">고른 기간</label>
                <select id="a">
                  <option>2026-11-30 00:00 ~ 2026-12-01 00:00</option>
                </select>
              </div>
            </div>
            <div className="buttons">
              <button className="btn">조회</button>
            </div>
          </form>
        </div>
        <div className="split-main">
          <div className="table-wrap">결과</div>
        </div>
      </div>
      <div className="split split-list" id="split-list">
        <div className="split-side">
          <form className="side-form">
            <div className="list-fields">
              <div className="field">
                <label htmlFor="b">검색</label>
                <input id="b" />
              </div>
            </div>
            <div className="buttons">
              <button className="btn">조회</button>
            </div>
          </form>
        </div>
        <div className="split-main">결과</div>
      </div>
      <fieldset className="field" id="radios">
        <legend>처리 상태</legend>
        <div className="buttons">
          <label>
            <input type="radio" name="status" defaultChecked /> 완료
          </label>
          <label>
            <input type="radio" name="status" /> 보류
          </label>
        </div>
      </fieldset>
      <input type="checkbox" id="check" defaultChecked />
      <table className="grid" id="grid">
        <thead>
          <tr>
            <th scope="col">메뉴</th>
            <th scope="col">조회</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">대시보드</th>
            <td>
              <input type="checkbox" defaultChecked />
            </td>
          </tr>
        </tbody>
      </table>
      <div className="buttons" id="btns">
        <button type="button" className="btn btn-main">
          반영
        </button>
        <button type="button" className="btn btn-main" disabled>
          반영
        </button>
        <button className="btn" disabled>
          조회
        </button>
        <button type="button" className="btn" disabled>
          정보 고치기
        </button>
        <button type="button" className="btn btn-warn">
          삭제
        </button>
      </div>
      <section className="card" id="facts">
        <dl className="facts">
          <dt>아이디</dt>
          <dd>measure</dd>
        </dl>
        <div className="buttons">
          <button type="button" className="btn">
            정보 고치기
          </button>
        </div>
      </section>
      <Kpis
        data={
          {
            states: { total: 14, over: 10, normal: 3, unknown: 1 },
            kpi: { over_bins: 10, over_count: 21 },
            zones: [{ zone_id: 'PZ001', zone_name: '가', over_count: 21 }],
            period: { start: '2026-11-30 00:00:00', end: '2026-12-01 00:00:00' },
          } as never
        }
        period="2026-11-30 00:00:00"
        zone=""
        canOpen
      />
    </div>
  )
}

function shell(user: Me, path: string, menu: MenuCode | undefined, area: 'ADMIN' | undefined, child: React.ReactNode) {
  queryClient.setQueryData(['me'], user)
  const router = createMemoryRouter(
    [{ element: <Layout />, children: [{ path, handle: { menu, area }, element: child }] }],
    { initialEntries: [path] },
  )
  return <RouterProvider router={router} />
}

const scenes: Record<string, () => React.ReactNode> = {
  // 관리자 화면, 현재 메뉴가 뒤쪽(별도 데이터 관리). 본문은 짧다.
  'admin-raw': () => shell(who.admin, '/admin/raw', 'RAW', 'ADMIN', <RawPage />),
  'admin-long': () => shell(who['admin-long'], '/admin/queue', 'QUEUE', 'ADMIN', <div className="card">짧은 본문</div>),
  // 관리자가 사용자 화면에(전환 칸 + 챗봇 단추)
  'admin-user': () => shell(who.admin, '/requests', 'INSPECTIONS', undefined, <Parts />),
  // 사용자(전환 칸 없음, 챗봇 단추만)
  user: () => shell(who.user, '/requests', 'INSPECTIONS', undefined, <div className="card">짧은 본문</div>),
  plain: () => (
    <PlainFrame>
      <p id="under">아래 글</p>
    </PlainFrame>
  ),
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>{(scenes[scene] ?? scenes.plain)()}</QueryClientProvider>,
)
