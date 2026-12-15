import { useEffect } from 'react'
import { useLocation } from 'react-router'

/** recharts가 글자 폭을 재려고 body 끝에 붙이는 span의 id(recharts의 util/DOMUtils) */
const MEASUREMENT_SPAN_ID = 'recharts_measurement_span'

/**
 * 차트 화면을 떠난 뒤 DOM에 남는 보이지 않는 글자를 지운다(재점검 E1-14, 오류점검 R-52).
 * recharts는 축 글자의 폭을 재려고 화면 밖(top -20000px, aria-hidden)에 span을 붙이고, 마지막에 잰 글자(“0” 등)를 담은 채 남겨 둔다.
 * 그래서 대시보드에서 로그인·내 정보 화면으로 옮겨도 DOM 글자 끝에 “0”이 잡혔다. 주소의 경로가 바뀌면 이 span을 지운다.
 * 차트가 다시 글자를 잴 때는 recharts가 새로 만든다.
 */
export function ChartLeftover() {
  const { pathname } = useLocation()
  useEffect(() => {
    document.getElementById(MEASUREMENT_SPAN_ID)?.remove()
  }, [pathname])
  return null
}
