// ⑧ 종합 다이어그램 › 분석에서 가져오기 (2판 12-C, 2026-12-12)
// 사용자 결정: 오른쪽 칸 맨 위 · 갈래별 체크 목록 · 체크하면 지도에 옅게 미리 보이고 [넣기]하면 먹색 기호가 근거와 함께 들어감.
// 지형 갈래는 이 칸을 처음 열 때 지형을 불러와 계산한다 (계산은 일꾼에서).

import { useEffect, useMemo, useState } from 'react'
import type { DiagramData } from '../diagrams/data'
import { CAND_GROUPS, candidateForScale, insertedKeys, synthCandidates, type CandGroupOut, type SynthCandidate } from '../diagrams/synthCandidates'
import { symGlyph, SYMS } from '../diagrams/synthSymbols'
import { fineHalfFor } from '../lib/terrainFine'
import { fineTerrainAsync } from '../lib/terrainFineAsync'
import { analyzeTerrain, type TerrainAnalysis } from '../lib/terrainSite'
import type { SynthItem, SynthSym } from '../model/types'

export function SymIcon({ sym }: { sym: SynthSym }) {
  return <svg className="synth-sym-icon" viewBox="0 0 26 18" width="26" height="18" aria-hidden="true" dangerouslySetInnerHTML={{ __html: symGlyph(sym, 'currentColor') }} />
}

interface Props {
  data: DiagramData
  /** 종합 도판 반경(m) */
  R: number
  /** 이 스케일의 후보만 (2026-12-13: 큰 = 흐름·바람·해·역…, 작은 = 입구·소음·옹벽·비탈…) */
  scale: 'wide' | 'site'
  items: SynthItem[]
  panelLabel: (id: string) => string
  /** 체크한 후보를 지도에 미리 보임 (id는 'cand:열쇠') */
  onPreview: (items: SynthItem[]) => void
  onInsert: (items: Omit<SynthItem, 'id'>[]) => void
}

type TerrainState = { s: 'idle' | 'loading' | 'fail' } | { s: 'done'; t: TerrainAnalysis }

export default function SynthCandidatesPanel({ data, R, scale, items, panelLabel, onPreview, onInsert }: Props) {
  const [open, setOpen] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [terrain, setTerrain] = useState<TerrainState>({ s: 'idle' })

  // 지형: 처음 열 때 한 번 (같은 자료면 다시 계산하지 않음)
  useEffect(() => {
    setTerrain({ s: 'idle' })
  }, [data])
  useEffect(() => {
    if (!open || terrain.s !== 'idle') return
    let alive = true
    setTerrain({ s: 'loading' })
    void (async () => {
      try {
        const t = await analyzeTerrain(data.center, data.boundary, data.R, await fineTerrainAsync(data.ngii, data.center, fineHalfFor(data.R)))
        if (alive) setTerrain(t ? { s: 'done', t } : { s: 'fail' })
      } catch {
        if (alive) setTerrain({ s: 'fail' })
      }
    })()
    return () => {
      alive = false
    }
  }, [open, terrain.s, data])

  const groups = useMemo(
    () => synthCandidates(data, { R, scale, terrain: terrain.s === 'done' ? terrain.t : null, terrainLoading: terrain.s === 'loading' || terrain.s === 'idle' }),
    [data, R, scale, terrain],
  )
  // 다른 스케일로 나눈 후보도 지금 탭에 넣을 수 있게 (2026-12-13 사용자 요청: 앱이 나눈 것은 기본 추천일 뿐) — 틀 밖 대상은 가장자리에 방향·거리
  const other = scale === 'site' ? 'wide' : 'site'
  const moreGroups = useMemo(
    () => synthCandidates(data, { R, scale: other, edgeFar: true, terrain: terrain.s === 'done' ? terrain.t : null, terrainLoading: terrain.s === 'loading' || terrain.s === 'idle' }),
    [data, R, other, terrain],
  )
  const recommended = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const more = useMemo(() => moreGroups.flatMap((g) => g.items), [moreGroups])
  const all = useMemo(() => [...recommended, ...more], [recommended, more])
  // 넣음 표시는 이 스케일에 넣은 것만 (같은 후보를 두 스케일에 하나씩 넣을 수 있음)
  const inserted = insertedKeys(items, scale)
  const picked = all.filter((c) => checked.has(c.key) && !inserted.has(c.key))

  // 미리 보기
  useEffect(() => {
    onPreview(open ? picked.map((c) => ({ ...candidateForScale(c, scale), id: `cand:${c.key}` })) : [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, checked, all, items])
  useEffect(() => () => onPreview([]), []) // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: string) =>
    setChecked((s) => {
      const n = new Set(s)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })

  const insert = () => {
    onInsert(picked.map((c) => candidateForScale(c, scale)))
    setChecked(new Set())
  }

  const row = (c: SynthCandidate) => {
    const done = inserted.has(c.key)
    const sym = c.item.sym ?? 'dot'
    return (
      <li key={c.key} className={done ? 'done' : ''}>
        <label className="synth-cand-row">
          <input type="checkbox" checked={done || checked.has(c.key)} disabled={done} onChange={() => toggle(c.key)} />
          <span className="synth-item-icon" title={SYMS[sym].label}>
            <SymIcon sym={sym} />
          </span>
          <span className="synth-cand-title">
            {c.title}
            {done && <span className="muted small"> · 넣음</span>}
          </span>
        </label>
        <p className="synth-cand-why">
          {(c.item.evidence?.panels ?? []).map(panelLabel).join(', ')}
          {c.item.basis ? ` — ${c.item.basis}` : ''}
        </p>
      </li>
    )
  }

  const groupList = (gs: CandGroupOut[], withMissing: boolean) =>
    CAND_GROUPS.map((g) => {
      const out = gs.find((x) => x.group === g)!
      if (!out.items.length && (!withMissing || !out.missing.length)) return null
      return (
        <div key={g} className="synth-cand-group">
          <h4>{g}</h4>
          {out.items.length > 0 && <ul className="synth-cand-list">{out.items.map(row)}</ul>}
          {withMissing &&
            out.missing.map((m) => (
              <p key={m} className="muted small synth-cand-missing">
                {m}
              </p>
            ))}
        </div>
      )
    })

  return (
    <details className="block synth-cands" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <span className="synth-cands-head">분석에서 가져오기 ({scale === 'site' ? '대지 주변' : '큰 흐름'})</span>
        <span className="muted small">
          {' '}
          추천 {recommended.length}
          {inserted.size ? ` · 넣음 ${all.filter((c) => inserted.has(c.key)).length}` : ''}
        </span>
      </summary>
      <p className="muted small">앱이 도판과 모은 자료에서 뽑은 대지의 조건입니다. 설계를 움직일 것만 체크하세요 — 지도에 옅게 미리 보이고, 넣으면 먹색 기호가 근거(도판·수치)와 함께 들어갑니다.</p>
      {groupList(groups, true)}
      {more.length > 0 && (
        <details className="synth-cand-more">
          <summary>
            다른 스케일 후보 더 보기 ({more.length}) <span className="muted small">— {scale === 'site' ? '큰 흐름' : '대지 주변'}으로 추천된 것도 이 탭에 넣을 수 있음</span>
          </summary>
          <p className="muted small">이 도판 반경({R.toLocaleString('ko-KR')}m)에 맞춰 다시 그립니다. 틀 밖에 있는 역·정류장·고층 등은 틀 가장자리의 그 방향에 놓고 글에 '→ 방향 거리'를 붙입니다.</p>
          {groupList(moreGroups, false)}
        </details>
      )}
      <div className="row synth-cand-actions">
        <button type="button" className="btn small primary" disabled={!picked.length} onClick={insert}>
          {picked.length ? `${picked.length}개 넣기` : '넣을 것을 체크하세요'}
        </button>
        {picked.length > 0 && (
          <button type="button" className="link-btn small" onClick={() => setChecked(new Set())}>
            모두 풀기
          </button>
        )}
      </div>
    </details>
  )
}
