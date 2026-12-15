// 지난 자료 재생의 조작 줄과 끌기 막대 (설계 5.3절 “지난 자료 재생 자세히”, FR-32)
import { useCallback, useEffect, useRef, useState } from 'react'
import { FIRST_SPEED, minuteText, nextFrame, SPEEDS, startPlayback, stepLabel, type Replay, type Speed } from '../../lib/replay.ts'

interface PlayerEvents {
  /** 주소에 이 칸의 시각을 쓸 때. 멈출 때, 끌기를 놓을 때, 재생 중에는 1초에 한 번까지 */
  onAddress: (step: number) => void
  /** 사람이 시각을 옮김(재생을 누르거나 끎). 주소 알림을 지운다. */
  onMove: () => void
}

export interface PlayerState {
  step: number
  playing: boolean
  speed: Speed
  play: () => void
  /** 멈추고 지금 칸을 주소에 쓴다. 이미 멈춰 있으면 그대로다. */
  pause: () => void
  setSpeed: (speed: Speed) => void
  /** 끌기로 옮긴다. 재생 중이면 멈춘다. */
  seek: (step: number) => void
  /** 끌기를 놓음 */
  release: () => void
}

/** 지금 칸과 재생. requestAnimationFrame 한 번에 한 번만 나아가고, 칸이 바뀐 그림에서만 다시 그린다. */
export function usePlayer(replay: Replay, firstStep: number, events: PlayerEvents): PlayerState {
  const [step, setStep] = useState(firstStep)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>(FIRST_SPEED)
  // 그림마다 읽는 값. 속도를 바꿔도 재생을 새로 시작하지 않고 지금 칸에서 이어 간다.
  const now = useRef({ step: firstStep, speed, events })
  now.current.speed = speed
  now.current.events = events

  const moveTo = useCallback((next: number) => {
    if (next === now.current.step) return
    now.current.step = next
    setStep(next)
  }, [])

  useEffect(() => {
    if (!playing) return
    let playback = startPlayback(replay, now.current.step)
    let frame = window.requestAnimationFrame(function draw(at) {
      const next = nextFrame(replay, playback, at, now.current.speed)
      playback = next.playback
      moveTo(next.step)
      if (next.ended) {
        setPlaying(false)
        now.current.events.onAddress(next.step)
        return
      }
      if (next.writes) now.current.events.onAddress(next.step)
      frame = window.requestAnimationFrame(draw)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [playing, replay, moveTo])

  const pause = () => {
    if (!playing) return
    setPlaying(false)
    events.onAddress(now.current.step)
  }
  return {
    step,
    playing,
    speed,
    play: () => {
      events.onMove()
      setPlaying(true)
    },
    pause,
    setSpeed,
    seek: (next) => {
      pause()
      events.onMove()
      moveTo(next)
    },
    release: () => events.onAddress(now.current.step),
  }
}

/** 조작 줄(재생·멈춤, 속도, 지금 칸 시각)과 끌기 막대. replay·player가 없으면(불러오는 중, 원본 없음, 실패) 모두 꺼 둔다. */
export function Controls({ replay, player }: { replay?: Replay; player?: PlayerState }) {
  const off = !replay || !player
  const speed = player?.speed ?? FIRST_SPEED
  return (
    <section className="card replay-player" aria-label="재생 조작">
      <div className="replay-controls">
        <button
          type="button"
          className="btn btn-main replay-play"
          disabled={off}
          onClick={player?.playing ? player.pause : player?.play}
        >
          {player?.playing ? '멈춤' : '재생'}
        </button>
        <div className="quick replay-speeds" role="group" aria-label="속도">
          {SPEEDS.map((item) => (
            <button
              key={item.perSecond}
              type="button"
              className="btn"
              aria-pressed={item.perSecond === speed}
              disabled={off}
              onClick={() => player?.setSpeed(item.perSecond)}
            >
              {item.name}
            </button>
          ))}
        </div>
        {!off && <p className="replay-time">{stepLabel(replay, player.step)}</p>}
      </div>
      {off ? (
        <input className="replay-range" type="range" aria-label="시각" min={0} max={1} value={0} disabled readOnly />
      ) : (
        <TimeRange replay={replay} player={player} />
      )}
    </section>
  )
}

/** 끌기 막대. 한 눈금은 5분 칸 하나다. */
function TimeRange({ replay, player }: { replay: Replay; player: PlayerState }) {
  const ref = useRef<HTMLInputElement>(null)
  const release = useRef(player.release)
  release.current = player.release

  // 놓았는지는 브라우저의 change로 안다(React의 onChange는 끄는 동안에도 불린다).
  // 화살표를 누르고 있으면 change가 계속 오므로, 키를 뗄 때 한 번만 주소에 쓴다.
  useEffect(() => {
    const input = ref.current
    if (!input) return
    let keyDown = false
    let waiting = false
    const write = () => {
      waiting = false
      release.current()
    }
    const onChange = () => {
      if (keyDown) waiting = true
      else write()
    }
    const onKeyDown = () => {
      keyDown = true
    }
    const onKeyEnd = () => {
      keyDown = false
      if (waiting) write()
    }
    input.addEventListener('change', onChange)
    input.addEventListener('keydown', onKeyDown)
    input.addEventListener('keyup', onKeyEnd)
    input.addEventListener('blur', onKeyEnd)
    return () => {
      input.removeEventListener('change', onChange)
      input.removeEventListener('keydown', onKeyDown)
      input.removeEventListener('keyup', onKeyEnd)
      input.removeEventListener('blur', onKeyEnd)
    }
  }, [])

  return (
    <>
      <input
        ref={ref}
        className="replay-range"
        type="range"
        aria-label="시각"
        aria-valuetext={stepLabel(replay, player.step)}
        min={0}
        max={replay.lastStep}
        step={1}
        value={player.step}
        onPointerDown={player.pause}
        onChange={(event) => player.seek(Number(event.target.value))}
      />
      <div className="replay-ends" aria-hidden="true">
        <span>{minuteText(replay.startText)}</span>
        <span>{minuteText(replay.endText)}</span>
      </div>
    </>
  )
}
