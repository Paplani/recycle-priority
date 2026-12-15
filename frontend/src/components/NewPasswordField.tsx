import { useState } from 'react'
import { passwordLengthMessage } from '../lib/password.ts'
import { Field } from './form.tsx'

interface NewPasswordFieldProps {
  label: string
  name: string
  value: string
  error: unknown
  onChange: (value: string) => void
  /** 입력 오류로 비운 뒤라면 true. 칸이 비어 있는 동안만 “비밀번호를 다시 입력해 주세요”(Q-204) */
  cleared?: boolean
}

/** 새로 정하는 비밀번호. 칸을 떠날 때 길이를 바로 알린다. 저장할 때는 서버가 다른 칸과 함께 다시 본다. */
export function NewPasswordField({ label, name, value, error, onChange, cleared = false }: NewPasswordFieldProps) {
  const [left, setLeft] = useState(false)
  return (
    <Field
      label={label}
      name={name}
      error={error}
      hint="12~128자"
      localError={left ? passwordLengthMessage(value) : undefined}
      again={cleared && value === ''}
    >
      {(props) => (
        <input
          {...props}
          type="password"
          autoComplete="new-password"
          value={value}
          onBlur={() => setLeft(true)}
          onChange={(event) => {
            setLeft(false)
            onChange(event.target.value)
          }}
        />
      )}
    </Field>
  )
}
