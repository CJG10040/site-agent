// '보는 안' 고르기 (2026-11-21 묶음 C, 사용자 결정: ⑥ 도판·⑩ 3D 모형 위쪽에): 현황(빈 대지) · A안 · B안 …
// 고르면 도판·3D 모형이 그 안으로 바뀐다. 설계안이 없으면 보이지 않는다. 환경 계산 안내는 EnvStaleNotice(2026-12-19)로 옮김.

import type { Project } from '../model/types'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  /** ⑩으로 가는 안내 (⑥에서) */
  onGoModel?: () => void
  /** 제목 줄 오른쪽에 한 줄로 (2026-12-22): 설명 글은 마우스를 올리면 보임 */
  compact?: boolean
}

export default function ScenarioPicker({ project, update, onGoModel, compact }: Props) {
  const designs = project.designs ?? []
  if (!designs.length) return null
  const cur = designs.some((d) => d.id === project.scenario) ? project.scenario! : ''
  const opts: [string, string][] = [['', '현황 (빈 대지)'], ...designs.map((d) => [d.id, d.name] as [string, string])]
  const note = cur ? '이 안의 매스가 도판·3D 모형에 들어갑니다. 대지 안 기존 건물은 늘 뺍니다.' : '대지 안 기존 건물을 뺀 빈 대지입니다.'
  return (
    <div className="scenario-picker">
      <span className="label">보는 안</span>
      <div className="segmented small" role="radiogroup" aria-label="보는 안" title={compact ? note : undefined}>
        {opts.map(([id, label]) => (
          <button
            key={id || 'now'}
            type="button"
            role="radio"
            aria-checked={cur === id}
            className={cur === id ? 'on' : ''}
            onClick={() =>
              update((d) => {
                if (id) d.scenario = id
                else delete d.scenario
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      <span className="muted small">
        {!compact && note}
        {onGoModel && (
          <>
            {' '}
            <button type="button" className="link-btn small" onClick={onGoModel}>
              ⑩에서 안 올리기·관리
            </button>
          </>
        )}
      </span>
    </div>
  )
}
