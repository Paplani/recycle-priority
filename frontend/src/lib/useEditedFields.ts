import { useState } from 'react'
import type { ApiError } from '../api/errors.ts'

/**
 * 칸을 고치면 그 칸의 앞 오류 문구를 지운다(재E4-6). 저장 오류(error)는 그대로 두고,
 * 그 오류가 난 뒤 고친 칸에만 오류를 넘기지 않는다. 새 오류가 오면 처음부터 다시 센다.
 */
export function useEditedFields(error: ApiError | null) {
  const [edited, setEdited] = useState<{ error: ApiError | null; fields: string[] }>({ error: null, fields: [] })
  const fields = edited.error === error ? edited.fields : []
  return {
    /** 그 칸(Field)에 넘길 오류. 오류 뒤 고친 칸이면 null */
    errorFor: (field: string): ApiError | null => (error && fields.includes(field) ? null : error),
    /** 칸을 고쳤다 */
    edit: (field: string) => {
      if (!error) return
      setEdited((old) => {
        const before = old.error === error ? old.fields : []
        return before.includes(field) ? old : { error, fields: [...before, field] }
      })
    },
  }
}
