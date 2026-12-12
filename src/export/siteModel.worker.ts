// ⑩ 대지 모형 계산과 3D 미리보기 장면 자료 만들기를 화면이 멈추지 않게 따로 돈다 (2026-12-12 화면 멈춤 줄이기 —
// 반경 1.5km에서 모형 계산 약 2.4초·미리보기 만들기 약 2.3초 동안 화면이 굳었음). 계산은 buildSiteModel·previewSpec 그대로.
// 일이 하나 끝나면 화면 쪽(modelJob.ts)이 일꾼째 닫는다 — 큰 배열이 일꾼에 쌓이지 않게.

import { runModelJob, type ModelJob, type ModelReply } from './modelWork'

self.onmessage = async (ev: MessageEvent<ModelJob>) => {
  const post = (m: ModelReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
  try {
    const { reply, transfer } = await runModelJob(ev.data)
    post(reply, transfer)
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
