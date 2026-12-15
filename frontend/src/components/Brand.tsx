export const SERVICE_NAME = '재활용 수거 우선순위'

/**
 * 로고 “차오른 수거함”(시안 가, 기획/로고시안/로고시안.html의 symbol A를 그대로 옮김).
 * 수거함 몸통에 초록으로 찬 높이, 주황 점선은 경보 기준이다.
 * 꾸밈이라 화면 읽기 프로그램에는 숨기고 옆의 서비스 이름만 읽힌다(설계_요약 “로고 바꾸기”).
 */
function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" width={28} height={28} aria-hidden="true" focusable="false">
      <rect x="6" y="3" width="20" height="4" rx="2" fill="#262626" />
      <path
        d="M8 9h16l-1.6 18.4a2 2 0 0 1-2 1.6h-8.8a2 2 0 0 1-2-1.6z"
        fill="none"
        stroke="#262626"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M9.4 16h13.2l-1 11.2a1 1 0 0 1-1 .8h-9.2a1 1 0 0 1-1-.8z" fill="#14532d" />
      <path d="M8.6 13.4h14.8" stroke="#b45309" strokeWidth="1.8" strokeDasharray="2.4 1.6" />
    </svg>
  )
}

export function Brand() {
  return (
    <span className="brand">
      <BrandMark />
      <strong>{SERVICE_NAME}</strong>
    </span>
  )
}

/** 메뉴가 없는 화면의 틀 (로그인, 가입, 권한 없음, 없는 주소) */
export function PlainFrame({ children }: { children: React.ReactNode }) {
  return (
    <main className="plain">
      <div className="plain-card">
        <Brand />
        {children}
      </div>
    </main>
  )
}
