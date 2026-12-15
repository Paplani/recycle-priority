// 1024px 창에서 목록 표가 옆으로 움직이지 않는다(요구사항 NFR-12, Q-175, 설계 5.3절 목록).
// tools/measure-fit-tables.mjs가 실제 표 조각(BinTable·대기 목록 칸, 내 점검 요청 표, 조치 요청 관리 목록 표)을 11/28 CSV의 가장 긴 이름으로
// 새 화면 틀(위쪽 띠, 가로 메뉴 줄, 가운데 본문, 조건 줄 아래 목록 표) 안에 그리고 헤드리스 Chrome으로 표 틀의 scrollWidth와 clientWidth를 견준다.
// 2026-12-08 새 디자인 2로 없어진 규칙(1024~1059px 칸 여백 4px, 조건 칸 옆 목록 표)을 기대하던 시험 대신 이 뜻을 직접 잰다.
// Chrome이 없으면 건너뛴다(CHROME 환경 변수로 경로를 줄 수 있다). 서버는 부르지 않는다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

test('NFR-12: 1024px·1280px 창에서 목록 표(대기 목록 칸 있음·없음)와 요청 표 두 개의 scrollWidth가 clientWidth를 넘지 않는다', { skip: existsSync(chrome) ? false : 'Chrome 없음', timeout: 180_000 }, () => {
  const run = spawnSync(process.execPath, [join(root, 'tools/measure-fit-tables.mjs'), '1024', '1280'], { cwd: root, encoding: 'utf8', timeout: 150_000 })
  const output = `${run.stdout}\n${run.stderr}`
  // 창 너비마다 표 네 개의 줄: “다 보임 | 이름 | scrollWidth Npx / clientWidth Mpx | …”
  const rows = [...output.matchAll(/^ {2}(다 보임|옆으로 움직임) \| ([^|]+) \| scrollWidth (\d+)px \/ clientWidth (\d+)px/gm)].map((match) => ({
    state: match[1],
    name: match[2]!.trim(),
    scroll: Number(match[3]),
    client: Number(match[4]),
  }))
  assert.equal(rows.length, 8, output)
  for (const name of ['목록(대기 목록 칸 없음)', '목록(대기 목록 칸 있음)', '내 점검 요청', '조치 요청 관리 목록']) {
    assert.equal(rows.filter((row) => row.name === name).length, 2, `${name}\n${output}`)
  }
  for (const row of rows) assert.ok(row.scroll <= row.client, `${row.name}: ${row.scroll} > ${row.client}\n${output}`)
  // 페이지가 넓어지지도 않는다(도구가 끝 코드 1로 알림)
  assert.ok(!output.includes('페이지가 넓어짐'), output)
  assert.equal(run.status, 0, output)
})
