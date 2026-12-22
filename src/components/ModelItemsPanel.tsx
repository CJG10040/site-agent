// ⑩ 렌더링 모델 '넣을 것' (2026-12-22 사용자 결정): 묶음 9개를 한 번에 켜고 끄고, 펼치면 낱개와 그 묶음의 어림 치수.

import { useEffect, useRef } from 'react'
import { changedDims, DIM_DEFS, DIM_GROUPS, dimsOf, type ModelDims } from '../export/modelDims'
import { dimItemGroup, groupState, ITEM_GROUPS, MODEL_ITEMS, toggleGroup, type ItemGroup } from '../export/modelItems'
import { DimTable } from './ModelDimsPanel'

interface Props {
  items: string[]
  onItems: (next: string[]) => void
  /** 항목마다 개수 (모형을 만들기 전에는 null — 모두 고를 수 있음) */
  counts: Record<string, number> | null
  dims?: Partial<ModelDims>
  onDims?: (next: Partial<ModelDims>) => void
  disabled?: boolean
}

const fmt = (n: number) => n.toLocaleString('ko-KR')

/** 묶음마다 치수 설명 (modelDims의 갈래 설명을 그대로) */
const NOTE: Partial<Record<ItemGroup, string>> = {
  bldg: DIM_GROUPS.find((g) => g.id === 'bld')?.note,
  rail: DIM_GROUPS.find((g) => g.id === 'rail')?.note,
  green: '하천 깊이 강조: 0% 자료 그대로 · 100% 처음 값 · 150% 더 깊게. 하천 치수는 콘타 모형의 땅 모양에도 들어감. 나무 높이는 그루마다 ±12% 다르게',
}

/** 일부만 켠 묶음은 '-' 모양 */
function GroupCheck({ state, label, onToggle, disabled }: { state: 'on' | 'some' | 'off' | 'none'; label: string; onToggle: (on: boolean) => void; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some'
  }, [state])
  return <input ref={ref} type="checkbox" aria-label={`${label} 묶음 켜기`} checked={state === 'on'} disabled={disabled || state === 'none'} onChange={() => onToggle(state !== 'on')} />
}

export default function ModelItemsPanel({ items, onItems, counts, dims, onDims, disabled }: Props) {
  const changed = changedDims(dimsOf(dims))
  return (
    <div className="model-groups">
      {ITEM_GROUPS.map((g) => {
        const st = groupState(g.id, items, counts)
        const defs = onDims ? DIM_DEFS.filter((d) => dimItemGroup(d) === g.id) : []
        const nDim = defs.filter((d) => d.key in changed).length
        return (
          <div key={g.id} className={`model-group ${st.state}`}>
            <GroupCheck state={st.state} label={g.label} disabled={disabled} onToggle={(on) => onItems(toggleGroup(g.id, items, on))} />
            <details>
              <summary>
                <span className="model-group-name">{g.label}</span>
                <span className="muted small">
                  {st.state === 'none' ? '자료 없음' : st.state === 'on' ? '모두 켬' : st.state === 'off' ? '끔' : `${st.on}/${st.ids.length} 켬`}
                </span>
                {nDim > 0 && <span className="model-dims-badge small">치수 {nDim}개 고침</span>}
              </summary>
              <div className="model-group-body">
                {MODEL_ITEMS.filter((it) => it.group === g.id).map((it) => {
                  const n = counts ? (counts[it.id] ?? 0) : null
                  return (
                    <label key={it.id} className={`check-row small${n !== 0 ? '' : ' muted'}`}>
                      <input
                        type="checkbox"
                        checked={items.includes(it.id) && n !== 0}
                        disabled={n === 0 || disabled}
                        onChange={(e) => onItems(e.target.checked ? [...items, it.id] : items.filter((x) => x !== it.id))}
                      />
                      {it.label}
                      <span className="muted">{n === null ? '' : n ? (it.unit ? ` ${fmt(n)}${it.unit}` : '') : ' 자료 없음'}</span>
                    </label>
                  )
                })}
                {onDims && defs.length > 0 && (
                  <div className="model-group-dims">
                    <span className="label small">어림 치수</span>
                    {NOTE[g.id] && <p className="muted small">{NOTE[g.id]}</p>}
                    <DimTable defs={defs} value={dims} onChange={onDims} disabled={disabled} />
                  </div>
                )}
              </div>
            </details>
          </div>
        )
      })}
    </div>
  )
}
