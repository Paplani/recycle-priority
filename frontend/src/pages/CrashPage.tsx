import { PlainFrame } from '../components/Brand.tsx'
import { LoadError } from '../components/states.tsx'

/** 화면 코드가 잘못되어 그리지 못할 때. 안의 오류 내용은 보이지 않는다. */
export function CrashPage() {
  return (
    <PlainFrame>
      <LoadError error={null} onRetry={() => window.location.reload()} />
    </PlainFrame>
  )
}
