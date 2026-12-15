// 화면 시험 도우미가 함께 쓰는 기다리기.
// 여러 시험 파일이 함께 돌아 Chrome이 바쁘면 화면이 정해 둔 시간 안에 다 그려지지 않는다.
// 그래서 고정 시간만 기다리지 않고, 필요한 요소가 나타날 때까지 짧게 되풀이해 본다.

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * check가 참이 될 때까지 step ms마다 다시 본다. limit ms를 넘으면 false.
 * 처음부터 참이면 기다리지 않는다.
 */
export async function waitUntil(check: () => boolean, limit = 10_000, step = 50): Promise<boolean> {
  for (let spent = 0; ; spent += step) {
    if (check()) return true
    if (spent >= limit) return false
    await sleep(step)
  }
}

/** waitUntil과 같되, limit ms 안에 나타나지 않으면 what을 담은 오류를 낸다. */
export async function waitFor(check: () => boolean, what: string, limit = 10_000, step = 50): Promise<void> {
  if (!(await waitUntil(check, limit, step))) throw new Error(`${what}: ${limit}ms 안에 나타나지 않음`)
}
