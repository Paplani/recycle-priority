// 수거함 유형 그림. 직접 그린 SVG이고, 옆에 늘 유형 이름을 함께 쓴다.
const PATHS: Record<string, string[] | undefined> = {
  종이팩: ['M5 8l3-5h8l3 5v13H5z', 'M5 8h14'],
  투명페트병: ['M10 2h4v4l3 4v11H7V10l3-4z', 'M7 14h10'],
}

export function BinType({ type }: { type: string }) {
  const paths = PATHS[type]
  return (
    <span className="bin-type">
      {paths && (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {paths.map((path) => (
            <path key={path} d={path} />
          ))}
        </svg>
      )}
      {type}
    </span>
  )
}
