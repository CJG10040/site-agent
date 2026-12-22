// 환경 계산이 지금 건물로 한 것이 아니면 안내 + 다시 계산 단추 (2026-12-19 사용자 결정 — 자동으로 다시 하지 않음).
// ⑥ 도판·⑨ 리포트·⑩ 3D 모형 위에. 설계안이 없어도(주변 변경만) 뜨고, 비교 도판에 쓰는 다른 안까지 한꺼번에 다시 계산한다.
// 계산 중 다른 단계로 가도 이어지도록 진행 상태는 화면 밖(이 파일)에 둔다.

import { useSyncExternalStore } from 'react'
import { applyEnv } from '../model/applyEnv'
import { envNeeds, storeDesignEnv, type EnvNeed } from '../model/designs'
import type { Project } from '../model/types'

interface RunState {
  busy: string | null
  error: string | null
}

let state: RunState = { busy: null, error: null }
const subs = new Set<() => void>()
const setState = (s: RunState) => {
  state = s
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

async function runAll(project: Project, needs: EnvNeed[], update: (fn: (draft: Project) => void) => void): Promise<void> {
  if (state.busy) return
  setState({ busy: '계산 준비', error: null })
  try {
    const { computeEnv } = await import('../sources/env')
    for (const [i, n] of needs.entries()) {
      const head = `${n.name} (${i + 1}/${needs.length})`
      setState({ busy: head, error: null })
      const p = { ...project, scenario: n.id }
      const r = await computeEnv(p, null, (t) => setState({ busy: `${head} · ${t}`, error: null }), { design: !!n.id })
      // 현황은 환경 사실 카드도 함께 (④ 수집 때와 같음), 설계안은 그 안의 자리에
      if (n.id) update((d) => storeDesignEnv(d, r, n.id!))
      else update((d) => applyEnv(d, r, null))
    }
    setState({ busy: null, error: null })
  } catch (e) {
    setState({ busy: null, error: e instanceof Error ? e.message : String(e) })
  }
}

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
}

export default function EnvStaleNotice({ project, update }: Props) {
  const run = useSyncExternalStore(subscribe, () => state)
  const needs = envNeeds(project)
  if (!needs.length && !run.busy && !run.error) return null
  const stale = needs.filter((n) => n.state === 'stale')
  const missing = needs.filter((n) => n.state === 'missing')
  // .notice는 세로로 쌓는 틀이라 글은 한 덩어리(span)로
  return (
    <p className={`notice small env-stale${run.error ? ' error' : ''}`} role="status">
      {run.busy ? (
        <span>환경 계산 중 · {run.busy} (하나에 몇 초~1분, 다른 단계로 가도 이어서 함)</span>
      ) : (
        <>
          {needs.length > 0 && <span className="env-stale-head">환경 도판(일조·하늘·가시권·바람·열쾌적)을 보려면 먼저 아래 단추로 계산하세요</span>}
          <span>
            {run.error && <>환경 계산을 하지 못했습니다: {run.error}. </>}
            {stale.length > 0 && (
              <>
                환경 계산(일조·하늘·가시권·바람·열쾌적)이 더하거나 뺀 건물{project.survey ? '·잰 높이' : ''}보다 옛것입니다 — <strong>{stale.map((n) => n.name).join(' · ')}</strong>의 환경 도판
                {stale.some((n) => !n.id) ? '·환경 사실 카드' : ''}는 아직 예전 값입니다.{' '}
              </>
            )}
            {missing.length > 0 && (
              <>
                <strong>{missing.map((n) => n.name).join(' · ')}</strong>은 아직 환경 계산을 하지 않아 그 안의 환경 도판이 비어 보입니다.
              </>
            )}
          </span>
          {needs.length > 0 && (
            <button type="button" className="btn primary" onClick={() => void runAll(project, needs, update)}>
              {stale.length ? '다시 계산' : '계산하기'} ({needs.map((n) => n.name).join(' · ')})
            </button>
          )}
        </>
      )}
    </p>
  )
}
