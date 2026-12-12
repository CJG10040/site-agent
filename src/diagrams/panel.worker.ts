// ⑥ 도판 그리기를 화면이 멈추지 않게 따로 돈다 (2026-12-12 화면 멈춤 줄이기 — 반경 1.5km에서 도판 한 장에 2.7초 굳기도 했음).
// '도판 생성' 한 번 동안 열어 두고 도판을 차례로 그림 (panelJob.ts가 하나씩 보냄). 계산은 renderPanel 그대로.

import { runPanelJob, type PanelJob, type PanelReply } from './panelWork'

// 한 번에 하나씩 (칸 그림 모으기가 겹치지 않게)
let chain: Promise<void> = Promise.resolve()

self.onmessage = (ev: MessageEvent<PanelJob>) => {
  const post = (m: PanelReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
  chain = chain.then(async () => {
    try {
      const { reply, transfer } = await runPanelJob(ev.data)
      post(reply, transfer)
    } catch (e) {
      post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  })
}
