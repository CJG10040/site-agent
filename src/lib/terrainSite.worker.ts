// 대지 기준 지형 분석(평활·경사·대지 안 높낮이)을 화면이 멈추지 않게 따로 돈다 (2026-12-12 화면 멈춤 줄이기).
// 계산은 terrainAnalyze.ts analyzeFrom 그대로. 받은 격자는 화면에 이미 있으니 돌려보내지 않음(화면이 다시 붙임).

import { analyzeJob, type AnalyzeJob, type SentAnalysis } from './terrainAnalyze'

export type AnalyzeReply = { ok: true; t: SentAnalysis | null } | { ok: false; message: string }

self.onmessage = (ev: MessageEvent<AnalyzeJob>) => {
  const post = (m: AnalyzeReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
  try {
    const { t, transfer } = analyzeJob(ev.data)
    post({ ok: true, t }, transfer)
  } catch (e) {
    post({ ok: false, message: e instanceof Error ? e.message : String(e) })
  }
}
