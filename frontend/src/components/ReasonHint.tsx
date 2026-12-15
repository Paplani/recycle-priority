import { reasonCount, reasonOver } from '../lib/inspections.ts'

/**
 * 사유 칸 아래 “쓰는 법 · N / 500자”. 글은 그대로이고, 500자를 넘으면 세는 글자만 경고색(디자인점검 D-14).
 * 막는 규칙(사유는 500자까지, 요구사항 6절)은 그대로 서버와 저장 전 검사가 한다.
 */
export function ReasonHint({ note, reason }: { note: string; reason: string }) {
  const over = reasonOver(reason)
  return (
    <>
      {note} · <span className={over ? 'count-over' : undefined}>{reasonCount(reason)}</span>
    </>
  )
}
