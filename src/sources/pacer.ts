// 요청 간격 고르기 (2026-12-23): 여러 갈래에서 동시에 물어도 한 줄로 세워 간격을 두고 보낸다.
// 서버가 '너무 빠름'이라고 하면 hold()로 모두 함께 쉰다 — 거절은 답이 빨리 와서, 쉬지 않으면 남은 요청이 줄줄이 막힌다.

export interface Pacer {
  /** 내 차례까지 기다림 */
  turn(): Promise<void>
  /** 지금부터 ms 동안 아무도 보내지 않음 */
  hold(ms: number): void
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function createPacer(gapMs: number): Pacer {
  // performance.now(): 컴퓨터 시계를 뒤로 맞춰도 되감기지 않음
  let nextAt = 0
  let heldUntil = 0
  return {
    async turn() {
      for (;;) {
        const now = performance.now()
        const at = Math.max(now, nextAt, heldUntil)
        nextAt = at + gapMs
        if (at > now) await sleep(at - now)
        // 기다리는 사이 쉬라는 말이 있었으면 줄을 다시 섬
        if (performance.now() >= heldUntil) return
      }
    },
    hold(ms) {
      heldUntil = Math.max(heldUntil, performance.now() + ms)
    },
  }
}
