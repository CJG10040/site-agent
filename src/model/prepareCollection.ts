// 수집 뒤 자료 정리를 화면이 멈추지 않게 (2026-12-13 남은 화면 멈춤).
// 예전엔 수집이 끝나면 applyCollection 한 번에 도판 자료(건물 2만 동 고르기)·가로 위요감(길 10m마다 양옆 건물 찾기)·
// 길 그래프를 다 계산해 반경 1km에서 약 0.5초 멈췄음.
// 이제 수집 결과를 넣은 모습을 먼저 가볍게 만들어(길의 연결 카드 빼고) 그 도판 자료와 무거운 계산을
// 조각마다 쉬면서 미리 해 두고(diagrams/move가 같은 자료면 기억해 둠), 마지막 반영은 그 결과를 받아 가볍게 함.
// 카드·출처는 예전과 같음 — 미리 만든 도판 자료는 예전에 applyCollection 안에서 만들던 것과 같은 프로젝트 칸으로 만든 것.

import { diagramDataOf } from '../diagrams/dataCache'
import type { DiagramData } from '../diagrams/data'
import { blockView, encView, netView } from '../diagrams/move'
import type { Areal } from '../lib/geo'
import type { CollectOutcome, CollectProgress } from '../sources/collect'
import { applyCollection } from './applyCollection'
import { planKeep, wantEnclosure } from './keepCollected'
import type { Project } from './types'
import { applyUpdate } from './useProject'

/** 한 조각 쉬기 (그 사이 화면이 그려지고 입력을 받음) */
export const nextTask = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/**
 * 수집 결과를 넣었을 때의 도판 자료와 그 자료의 무거운 계산(가로 위요감·길 그래프·가구)을 조각조각 미리.
 * 돌려준 자료를 applyCollection(…, { moveData })에 넘기면 길의 연결·위요감 카드가 미리 한 계산을 그대로 씀.
 */
export async function prepareCollection(
  project: Project,
  outcome: CollectOutcome,
  boundary: Areal,
  log: CollectProgress[] | undefined,
  pause: () => Promise<void> = nextTask,
): Promise<DiagramData | null> {
  // 수집 결과를 넣은 모습 (길의 연결 카드 빼고 — 그 카드만 이 자료가 필요함). 이 사본은 버림
  const preview = applyUpdate(project, (d) => applyCollection(d, outcome, boundary, log, { moveData: null }))
  await pause()
  // 단계 화면들과 같이 쓰는 도판 자료 (같은 칸이면 다시 계산하지 않음)
  const data = diagramDataOf(preview)
  if (!data) return null
  if (wantEnclosure(outcome, planKeep(project, outcome).categories)) {
    await pause()
    encView(data)
  }
  if (outcome.network?.result) {
    await pause()
    netView(data)
    await pause()
    blockView(data)
  }
  return data
}
