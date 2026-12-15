// 선 아이콘(직접 그린 SVG, 설계 5.2절 새 디자인 2). 글자를 대신하지 않으므로 화면을 읽는 프로그램에는 숨긴다.
const PATHS = {
  user: ['M12 4.7a3.8 3.8 0 1 0 0 7.6a3.8 3.8 0 1 0 0-7.6z', 'M4.8 20a7.2 7.2 0 0 1 14.4 0'],
  menu: ['M4 7h16M4 12h16M4 17h16'],
  chat: ['M5 5.5h14a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2h-7l-4.5 3.5V17H5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2z', 'M8 11.3h.01M12 11.3h.01M16 11.3h.01'],
  bot: ['M9 8h6a4.5 4.5 0 0 1 4.5 4.5v2.5a4.5 4.5 0 0 1-4.5 4.5H9a4.5 4.5 0 0 1-4.5-4.5v-2.5A4.5 4.5 0 0 1 9 8z', 'M12 8V4.5M12 4.5h.01M2.5 13v2.5M21.5 13v2.5', 'M9.3 13.2h.01M14.7 13.2h.01', 'M10 16.4h4'],
  x: ['M6 6l12 12M18 6L6 18'],
  send: ['M12 19V5M5.5 11.5L12 5l6.5 6.5'],
  list: ['M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01'],
  chev: ['M6 15l6-6 6 6'],
  bin: ['M4 7h16M9.5 7V4.5h5V7M6 7l1.2 12.4a1.8 1.8 0 0 0 1.8 1.6h6a1.8 1.8 0 0 0 1.8-1.6L18 7M10 11v6M14 11v6'],
  count: ['M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z', 'M8 15.5V12M12 15.5V8.5M16 15.5v-5'],
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, className = 'ico' }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
