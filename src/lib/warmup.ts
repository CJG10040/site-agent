// 쉬는 틈에 미리 해 두기 (2026-12-13 단계 옮길 때 버벅임 없애기).
// ⑥ 도판·⑨ 리포트·⑩ 3D·⑪ 법규에 처음 들어갈 때 도판 자료(건물·지형 고르기 등)를 만드느라 반경 1.5km에서 0.2~0.9초 멈췄음.
// 프로젝트를 열거나 자료가 바뀐 뒤 브라우저가 쉬는 틈에 같은 계산을 미리 해 둬서, 단계를 누르면 만들어 둔 것을 바로 씀.
// 계산·결과는 화면에 들어가서 하던 것과 같음(dataCache·treesOfData가 기억해 두는 것을 먼저 채울 뿐).

import { diagramDataOf } from '../diagrams/dataCache'
import { treesOf } from '../export/treesOfData'
import type { Project } from '../model/types'

let pending: Project | null = null
let scheduled = false

const idle = (cb: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 8000 }) : window.setTimeout(cb, 1500))

/** 쉬는 틈에 이 프로젝트의 도판 자료와 나무 세기를 미리 (가장 마지막에 받은 판만) */
export function warmProject(project: Project): void {
  pending = project
  if (scheduled) return
  scheduled = true
  idle(() => {
    const p = pending
    if (!p) {
      scheduled = false
      return
    }
    let data: ReturnType<typeof diagramDataOf> = null
    try {
      data = diagramDataOf(p)
    } catch {
      // 화면에 들어가면 그때 다시 해 보고 알림
    }
    // 나무 세기는 다음 쉬는 틈에 (한 번에 오래 막지 않게)
    idle(() => {
      try {
        if (data) treesOf(data)
      } catch {
        // 위와 같음
      }
      scheduled = false
      // 그새 프로젝트가 또 바뀌었으면 한 번 더
      if (pending !== p) warmProject(pending!)
    })
  })
}
