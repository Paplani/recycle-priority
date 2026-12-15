import { useState } from 'react'

/**
 * 아직 조회하지 않은 고르기. 조회한 조건(주소)이 바뀌면 그것을 따른다.
 * 뒤로 가기로 돌아왔을 때 앞의 고르기가 남지 않는다.
 */
export function useDraft<T>(applied: T): [T, (next: T) => void] {
  const key = JSON.stringify(applied)
  const [edited, setEdited] = useState({ key, value: applied })
  const draft = edited.key === key ? edited.value : applied
  return [draft, (next) => setEdited({ key, value: next })]
}
