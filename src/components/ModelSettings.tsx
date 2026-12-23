// ⑩ 3D 모형 '모형 설정' 판 (2026-12-22 화면 정리, 사용자 결정: 가끔 쓰는 설정은 옆에서 열리는 판에).
// 렌더링 모델: 내 대지 · 항목 켜고 끄기 · 부분별 면 품질 · 렌더 재질 · 어림 치수 / 콘타 모형: 재료 판 · 도로 · 어림 치수.
// 늘 보는 범위·디테일 단계·면 품질, 축척·두께·크기는 작업대 왼쪽 칸에 남아 있음.

import { ROAD_MODE_LABEL, ROAD_MODE_NOTE } from '../export/contourJob'
import type { ModelDims } from '../export/modelDims'
import { LEVELS, MODEL_ITEMS } from '../export/modelItems'
import { QUALITIES, QUALITY_PARTS, qualityLabel, qualityNote, qualityOf, withPart } from '../export/modelQuality'
import { MATERIAL_STYLES } from '../export/renderMaterials'
import { changedContour, changedDimLabels, changedRender } from '../model/modelSettingsDiff'
import type { ContourSettings, RenderModelSettings } from '../model/types'
import ModelDimsPanel from './ModelDimsPanel'
import NumField from './NumField'
import { SideGroup } from './StepPage'

const fmt = (n: number) => n.toLocaleString('ko-KR')

function DimsGroup({ dims, onDims, disabled, contour }: { dims: Partial<ModelDims> | undefined; onDims: (d: Partial<ModelDims>) => void; disabled: boolean; contour?: boolean }) {
  return (
    <SideGroup id="model:dims" title="어림 치수" changed={changedDimLabels(dims, contour ? 'river' : undefined)} note={contour ? '하천·다리 묶음만 들어감' : '자료에 없는 층고·도로 폭 등'}>
      {() => <ModelDimsPanel value={dims} onChange={onDims} disabled={disabled} />}
    </SideGroup>
  )
}

interface RenderProps {
  rs: RenderModelSettings
  onChange: (next: RenderModelSettings) => void
  /** 만든 모형의 항목마다 개수 (만들기 전이면 null) */
  counts: Record<string, number> | null
  hasKey: boolean
  /** 모형 반경 (m) */
  half: number
  /** 수치지도·실측이 있어 땅을 잘게 나눌 수 있음 */
  fine: boolean
  /** 내려받는 중 */
  disabled: boolean
  /** 무늬 이미지 ZIP — 지금 받을 수 없으면 null */
  onTextures: (() => void) | null
  dims: Partial<ModelDims> | undefined
  onDims: (d: Partial<ModelDims>) => void
}

export function RenderSettings({ rs, onChange, counts, hasKey, half, fine, disabled, onTextures, dims, onDims }: RenderProps) {
  const material = rs.material ?? 'tex'
  const canAerial = hasKey && material !== 'none'
  const aerialOn = !!rs.aerial && canAerial
  const ch = changedRender(rs, hasKey)
  return (
    <>
      <p className="muted small">
        내 대지·항목·품질·어림 치수는 <strong>'모형 생성'</strong>을 눌러야 모형에 들어가고, 재질은 내려받을 때 들어갑니다.
      </p>
      <SideGroup id="model:site" title="내 대지" changed={ch.site} note="자료 높이 그대로">
        {() => (
          <>
            <label className="check-row small">
              <input type="checkbox" checked={!!rs.siteFlat} disabled={disabled} onChange={(e) => onChange({ ...rs, siteFlat: e.target.checked })} />
              경계에서 가장 낮은 높이로 평평하게
            </label>
            <p className="muted small">
              주변 땅과 맞닿은 경계에서 가장 낮은 곳이 높이 0이 됩니다. 안쪽이 그보다 낮으면 메우고, 더 높은 주변 땅과는 수직 벽으로 이어집니다. 도판·분석의 땅은 바뀌지 않습니다.
            </p>
            <p className="muted small">대지 땅은 늘 주변 지형과 따로 된 덩어리로 들어갑니다 — 라이노에서 '내 대지 땅' 레이어만 골라 고치면 됩니다.</p>
          </>
        )}
      </SideGroup>
      <SideGroup id="model:items" title="항목 켜고 끄기" changed={ch.items} note={`${LEVELS.find((l) => l.id === rs.level)?.label ?? ''} 단계 그대로`}>
        {() => (
          <>
            {LEVELS.map((l) => (
              <div key={l.id} className="model-item-group">
                <span className="label small">{l.id === 'light' ? '가벼움' : `${l.label}에 더함`}</span>
                {MODEL_ITEMS.filter((it) => it.level === l.id).map((it) => {
                  // 모형을 만들기 전에는 개수를 몰라 모두 고를 수 있게
                  const n = counts ? (counts[it.id] ?? 0) : null
                  return (
                    <label key={it.id} className={`check-row small${n !== 0 ? '' : ' muted'}`}>
                      <input
                        type="checkbox"
                        checked={rs.items.includes(it.id) && n !== 0}
                        disabled={n === 0 || disabled}
                        onChange={(e) => onChange({ ...rs, items: e.target.checked ? [...rs.items, it.id] : rs.items.filter((x) => x !== it.id) })}
                      />
                      {it.label}
                      <span className="muted">{n === null ? '' : n ? (it.unit ? ` ${fmt(n)}${it.unit}` : '') : ' 자료 없음'}</span>
                    </label>
                  )
                })}
              </div>
            ))}
            <p className="muted small">가로수·정류장·차선 같은 것은 1:1,000 수치지도·정밀도로지도를 올렸을 때 들어갑니다.</p>
          </>
        )}
      </SideGroup>
      <SideGroup id="model:quality" title="부분별 면 품질" changed={ch.quality} note={`모두 ${qualityLabel(rs.quality ?? 'normal')}`}>
        {() => (
          <>
            {QUALITY_PARTS.map((p) => {
              const q = qualityOf(rs)[p.id]
              return (
                <div key={p.id} className="model-item-group">
                  <span className="label small">
                    {p.label} <span className="muted">— {qualityNote(p.id, q, half, fine)}</span>
                  </span>
                  <div className="segmented small" role="radiogroup" aria-label={`${p.label} 품질`}>
                    {QUALITIES.map((x) => (
                      <button key={x.id} type="button" role="radio" aria-checked={q === x.id} className={q === x.id ? 'on' : ''} disabled={disabled || (p.id === 'ground' && !fine)} onClick={() => onChange(withPart(rs, p.id, x.id))}>
                        {x.label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
            <p className="muted small model-item-group">왼쪽 '면 품질'을 바꾸면 세 부분이 모두 그 단계로 돌아갑니다. 파일 크기는 땅이 가장 많이 좌우하고, 나무는 블록이라 거의 늘지 않습니다.</p>
          </>
        )}
      </SideGroup>
      <SideGroup id="model:material" title="렌더 재질" changed={ch.material} note="사실적 + 무늬 (엔스케이프·D5)">
        {() => (
          <div className="model-material">
            <div className="segmented small wrap" role="radiogroup" aria-label="렌더 재질">
              {MATERIAL_STYLES.map((s) => (
                <button key={s.id} type="button" role="radio" aria-checked={material === s.id} className={material === s.id ? 'on' : ''} disabled={disabled} onClick={() => onChange({ ...rs, material: s.id })}>
                  {s.label}
                </button>
              ))}
            </div>
            <p className="muted small">{MATERIAL_STYLES.find((s) => s.id === material)?.note}</p>
            <label className={`check-row small${canAerial ? '' : ' muted'}`}>
              <input type="checkbox" checked={aerialOn} disabled={!canAerial || disabled} onChange={(e) => onChange({ ...rs, aerial: e.target.checked })} />
              지형 면에 항공사진 입히기 (브이월드 위성영상, 약 1~4MB 더함)
            </label>
            {!hasKey && <p className="muted small">브이월드 키를 설정에 넣으면 고를 수 있습니다.</p>}
            <details>
              <summary className="small">엔스케이프·D5에서 쓰는 법</summary>
              <ul className="small render-help">
                <li>
                  <strong>엔스케이프</strong>: 라이노에서 그대로 렌더. 레이어마다 <code>SA_</code>로 시작하는 재질이 붙어 있습니다. 잔디·물은 엔스케이프 재질 편집기에서 종류를 Grass·Water로 바꾸면 더 좋습니다.
                </li>
                <li>
                  <strong>D5</strong>: D5 LiveSync(또는 Sync)로 라이노에서 넘기거나 D5에서 .3dm을 바로 불러옵니다. 메시마다 실제 크기 UV를 적어 두어 무늬 크기가 맞습니다. 재질 이름(<code>SA_Asphalt</code> 등)으로 D5 재질 라이브러리와 바꿔 끼우세요.
                </li>
                <li>
                  무늬 이미지는 .3dm 안에 들어 있고 라이노가 열 때 꺼내 씁니다. 렌더러에서 무늬가 안 보이면 아래 <strong>무늬 이미지 따로 받기</strong> ZIP을 .3dm과 같은 폴더에 푸세요.
                </li>
                <li>건물 벽은 돌출 면이라 무늬 없이 색만 넣었습니다 (외벽 재질은 렌더러에서 고르는 것이 낫습니다).</li>
              </ul>
            </details>
            {(material === 'tex' || aerialOn) && (
              <div>
                <button type="button" className="btn small" disabled={!onTextures} onClick={() => onTextures?.()}>
                  무늬 이미지 따로 받기 (ZIP)
                </button>
                {!onTextures && !disabled && <p className="muted small">'모형 생성'을 누른 뒤 받을 수 있습니다.</p>}
              </div>
            )}
          </div>
        )}
      </SideGroup>
      <DimsGroup dims={dims} onDims={onDims} disabled={disabled} />
    </>
  )
}

interface ContourProps {
  s: ContourSettings
  onChange: (next: ContourSettings) => void
  dims: Partial<ModelDims> | undefined
  onDims: (d: Partial<ModelDims>) => void
}

export function ContourMoreSettings({ s, onChange, dims, onDims }: ContourProps) {
  const ch = changedContour(s)
  const set = (patch: Partial<ContourSettings>) => onChange({ ...s, ...patch })
  return (
    <>
      <p className="muted small">
        고친 것은 <strong>'판 계산'</strong>을 눌러야 판에 들어갑니다.
      </p>
      <SideGroup id="model:sheet" title="재료 판 크기" changed={ch.sheet} note={`${s.sheetW}×${s.sheetH}mm`}>
        {() => (
          <div className="num-row">
            <NumField label="가로" value={s.sheetW} min={100} max={3000} suffix="mm" onCommit={(v) => set({ sheetW: Math.round(v) })} />
            <NumField label="세로" value={s.sheetH} min={100} max={3000} suffix="mm" onCommit={(v) => set({ sheetH: Math.round(v) })} />
          </div>
        )}
      </SideGroup>
      <SideGroup id="model:contour-roads" title="도로 표현" changed={ch.roads} note={ROAD_MODE_LABEL[s.roads]}>
        {() => (
          <>
            <div className="segmented small" role="radiogroup" aria-label="도로 처리">
              {(['engrave', 'pieces', 'cutout'] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={s.roads === v} className={s.roads === v ? 'on' : ''} onClick={() => set({ roads: v })}>
                  {ROAD_MODE_LABEL[v]}
                </button>
              ))}
            </div>
            <p className="muted small">{ROAD_MODE_NOTE[s.roads]}. 건물은 자리만 새김.</p>
          </>
        )}
      </SideGroup>
      <DimsGroup dims={dims} onDims={onDims} disabled={false} contour />
    </>
  )
}
