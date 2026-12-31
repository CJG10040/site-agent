// 도판 색: 색 조합 하나로 (2026-12-31 사용자 요청 — 테마색+포인트색 · 단색 · 여러 색 · 단계색 고르기를 하나로 합침).
// 조합 = 한 색/여러 색 + 주색 + 포인트색 + 바탕 (diagrams/colorMix.ts). 견본을 누르면 바로 쓰고, 거기서 색만 바꿔 이어서 다듬는다.
// 보드 전체에 한 조합을 쓰고, 고친 색은 전체(settings.colors) 또는 도판 하나(settings.panelStyles[id])에 저장한다.

import { ArrowLeftRight, Copy, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { combosFor, dropRamp, isOldChoice, keepRamp, mixOf, mixPalette, mixToTheme, presetOf, sameMix, suggestPoints, TONES, type Mix } from '../diagrams/colorMix'
import { EDIT_FIELDS, EDIT_LISTS, paletteCodes, paletteFor, type Palette } from '../diagrams/palette'
import { ORDERED_PANELS } from '../diagrams/panels'
import { panelLabel } from '../diagrams/render'
import { deNormal } from '../diagrams/themePalette'
import type { DiagramSettings, PaletteEdit, PanelStyle } from '../model/types'
import { PaletteMap } from './PaletteMap'

interface Props {
  settings: DiagramSettings
  setSettings: (patch: Partial<DiagramSettings>) => void
}

function isEmptyEdit(e: PaletteEdit | undefined): boolean {
  if (!e) return true
  return !Object.entries(e).some(([, v]) => (Array.isArray(v) ? v.some(Boolean) : !!v))
}

/** 색 칸 하나: 바꾸는 동안은 화면에만, 손을 떼고 잠시 뒤 저장 (도판을 너무 자주 다시 그리지 않게) */
function ColorInput({ value, edited, label, onCommit, onReset }: { value: string; edited: boolean; label: string; onCommit: (v: string) => void; onReset: () => void }) {
  const [draft, setDraft] = useState(value)
  const timer = useRef<number | null>(null)
  // 저장할 때는 늘 마지막 화면의 값 위에 — 기다리는 동안 다른 칸이 바뀌었어도 되돌리지 않게
  const commit = useRef(onCommit)
  commit.current = onCommit
  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => {
    cancel()
    setDraft(value)
  }, [value])
  useEffect(() => cancel, [])
  const change = (v: string) => {
    setDraft(v)
    cancel()
    timer.current = window.setTimeout(() => commit.current(v), 450)
  }
  return (
    <span className={`color-input${edited ? ' edited' : ''}`}>
      <input type="color" value={draft} aria-label={label} title={`${label} ${draft}`} onChange={(e) => change(e.target.value)} />
      {edited && (
        <button type="button" className="link-btn" aria-label={`${label} 조합 색으로`} title="조합 색으로" onClick={() => {
          cancel()
          onReset()
        }}>
          <RotateCcw aria-hidden="true" />
        </button>
      )}
    </span>
  )
}

/** 조합의 이름: 견본에 있으면 그 이름, 예전 묶음이면 묶음 이름, 직접 만든 것은 색 코드 */
function nameOf(pal: Palette, s: Pick<PanelStyle, 'palette' | 'theme'>): string {
  const m = mixOf(s, pal)
  const hit = !isOldChoice(s) && combosFor(m.one).find((c) => sameMix(c.mix, m))
  return hit ? hit.name : s.theme ? `${m.color} + ${m.point}` : pal.label
}

export default function StylePanel({ settings, setSettings }: Props) {
  const [target, setTarget] = useState<string>('all')
  const styles = settings.panelStyles ?? {}
  const ps: PanelStyle | undefined = target === 'all' ? undefined : styles[target]
  const ownColors = target !== 'all' && !!(ps?.palette || ps?.theme)
  const [copied, setCopied] = useState(false)
  const oldRamp = !!settings.ramp && settings.ramp !== 'auto'

  // 지금 고치는 대상이 고른 것 (도판이 따로 고르지 않았으면 보드 전체의 것)
  const board = { palette: settings.palette, theme: settings.theme, ramp: settings.ramp }
  const choice = ownColors ? { palette: ps?.palette, theme: ps?.theme, ramp: ps?.ramp ?? settings.ramp } : board
  // '고치기 전' 색: 고친 색 칸의 표시와 되돌리기에 씀
  const basePal = ownColors ? paletteFor({ ...settings, panelStyles: { [target]: { ...ps, colors: undefined } } }, target) : paletteFor(target === 'all' ? { ...settings, colors: undefined } : settings)
  const edit: PaletteEdit = (target === 'all' ? settings.colors : ps?.colors) ?? {}
  const eff = target === 'all' ? paletteFor(settings) : paletteFor(settings, target)
  const old = isOldChoice(choice)
  // '대지 강조'만 따로 고쳐 둔 것이 있으면 그것이 곧 포인트색
  const savedMix = mixOf(choice, basePal)
  const accent = edit.accent ?? (ownColors ? undefined : settings.colors?.accent)
  const saved = accent ? { ...savedMix, point: accent } : savedMix

  // 색 칸을 끄는 동안은 미리보기만, 손을 떼고 잠시 뒤 저장
  const [live, setLive] = useState<Mix | null>(null)
  const timer = useRef<number | null>(null)
  // 조합이나 고칠 곳이 바뀌면 아래 색 칸들을 새로 만들어, 끌다 만 값이 뒤늦게 저장되지 않게
  const [epoch, setEpoch] = useState(0)
  const mix = live ?? saved
  const shown = live ? mixPalette(live) : eff
  const cancelLive = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setLive(null)
    setEpoch((n) => n + 1)
  }

  // 예전 방식으로 고른 색은 이 화면을 여는 동안 기억해 두어, 다른 조합을 눌러 봐도 되돌아갈 수 있게
  const keep = useRef<Record<string, { pal: Palette; patch: Partial<DiagramSettings> | PanelStyle }>>({})
  if (old && !keep.current[target] && (target === 'all' || ownColors)) keep.current[target] = { pal: eff, patch: target === 'all' ? { ...board, colors: settings.colors } : keepRamp(ps!, settings.ramp) }
  const kept = keep.current[target]

  const savePanel = (next: PanelStyle | undefined) => {
    const all = { ...styles }
    if (!next || (!next.palette && !next.theme && isEmptyEdit(next.colors))) delete all[target]
    else all[target] = next
    setSettings({ panelStyles: Object.keys(all).length ? all : undefined })
  }
  const saveEdit = (next: PaletteEdit) => {
    const clean = isEmptyEdit(next) ? undefined : next
    if (target === 'all') setSettings({ colors: clean })
    else savePanel({ ...ps, colors: clean })
  }
  const setOne = (key: (typeof EDIT_FIELDS)[number]['key'], v: string | undefined) => saveEdit({ ...edit, [key]: v && (basePal.single || v.toLowerCase() !== basePal[key].toLowerCase()) ? v : undefined })
  const setList = (key: 'seq' | 'cat' | 'div', i: number, v: string | undefined) => {
    const list = [...(edit[key] ?? Array(basePal[key].length).fill(''))]
    // 한 색은 단계색을 고치면 나머지가 다시 만들어지므로, 원래 색과 같아도 고친 값으로 남김
    list[i] = v && (basePal.single || v.toLowerCase() !== basePal[key][i].toLowerCase()) ? v : ''
    saveEdit({ ...edit, [key]: list.some(Boolean) ? list : undefined })
  }

  /** 조합 쓰기. 포인트색만 바꾸면 하나하나 고친 색은 남기고, 그 밖에는 비움(다른 조합 위에 얹으면 어색함) */
  const apply = (m: Mix) => {
    cancelLive()
    const id = presetOf(m)
    const onlyPoint = !old && sameMix({ ...m, point: saved.point }, saved)
    const left = onlyPoint ? { ...edit, accent: undefined } : {}
    const colors = isEmptyEdit(left) ? undefined : left
    if (target === 'all') {
      const patch: Partial<DiagramSettings> = { ...(id ? { palette: id, theme: undefined } : { theme: mixToTheme(m) }), colors }
      if (oldRamp) {
        patch.ramp = 'auto'
        if (settings.panelStyles) patch.panelStyles = Object.fromEntries(Object.entries(styles).map(([k, v]) => [k, keepRamp(v, settings.ramp)]))
      }
      return setSettings(patch)
    }
    const boardMix = mixOf(board, paletteFor(board))
    const boardPoint = settings.colors?.accent ?? boardMix.point
    // 전체 색을 물려받는 도판에서 포인트색만 바꾸면 그것만 따로 (전체에서 고친 나머지 색은 계속 따라감)
    if (onlyPoint && !ownColors) return savePanel({ colors: { ...edit, accent: m.point.toLowerCase() === boardPoint.toLowerCase() ? undefined : m.point } })
    // 전체와 똑같아지는 때만 따로 정한 것을 지움
    if (!isOldChoice(board) && isEmptyEdit(settings.colors) && !colors && sameMix(m, boardMix)) return savePanel(undefined)
    // 보드 전체에 예전 단계색이 있으면 묶음 이름만으로는 그 색에 덮이므로 조합으로 남김
    savePanel(id && !oldRamp ? { palette: id, colors } : { theme: mixToTheme(m), colors })
  }
  // 끌던 색은 늘 마지막 화면의 설정 위에 저장. 판을 닫으면 기다리지 않고 바로 저장
  const applyNow = useRef(apply)
  applyNow.current = apply
  const liveNow = useRef(live)
  liveNow.current = live
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
      if (timer.current && liveNow.current) applyNow.current(liveNow.current)
      timer.current = null
    },
    [],
  )
  const goTo = (id: string) => {
    if (live) apply(live)
    else cancelLive()
    setTarget(id)
  }
  const drag = (m: Mix) => {
    if (timer.current) window.clearTimeout(timer.current)
    setLive(m)
    timer.current = window.setTimeout(() => applyNow.current(m), 450)
  }

  const overridden = Object.keys(styles).filter((id) => ORDERED_PANELS.some((p) => p.id === id))
  const editedCount = EDIT_FIELDS.filter((f) => !!edit[f.key]).length + EDIT_LISTS.reduce((n, l) => n + (edit[l.key]?.filter(Boolean).length ?? 0), 0)
  const points = suggestPoints(mix)

  return (
    <section className="block style-panel" aria-label="도판 색">
      <div className="style-head">
        <h3>도판 색</h3>
        <label className="style-target">
          <span className="label">고칠 곳</span>
          <select
            value={target}
            onChange={(e) => goTo(e.target.value)}
          >
            <option value="all">보드 전체 (모든 도판)</option>
            {ORDERED_PANELS.map((p) => (
              <option key={p.id} value={p.id}>
                {panelLabel(p.id)}
                {styles[p.id] ? ' · 고침' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      {target !== 'all' && (
        <p className="muted small mix-note">
          이 도판만 다른 색으로 만듭니다.{' '}
          {ps && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                cancelLive()
                savePanel(undefined)
              }}
            >
              전체 색으로 되돌리기
            </button>
          )}
        </p>
      )}

      <PaletteMap pal={shown} wide />

      <div className="segmented mix-mode" role="radiogroup" aria-label="색 쓰는 방식">
        {([true, false] as const).map((one) => (
          <button key={String(one)} type="button" role="radio" aria-checked={mix.one === one} className={mix.one === one ? 'on' : ''} onClick={() => mix.one !== one && apply({ ...mix, one })}>
            {one ? '한 색으로' : '여러 색'}
          </button>
        ))}
      </div>
      <p className="muted small mix-note">{mix.one ? '모든 도판을 주색의 농담과 회색으로 그리고, 대지만 포인트색입니다.' : '용도·업종은 여러 색으로 가르고, 층수·밀도 같은 단계는 주색으로 칠합니다.'}</p>

      <div className="mix-grid" role="group" aria-label="색 조합">
        {kept && (
          <button type="button" aria-pressed={old && !live} className={`mix-card${old && !live ? ' on' : ''}`} onClick={() => {
            cancelLive()
            if (target === 'all') setSettings({ theme: undefined, colors: undefined, ramp: undefined, ...(kept.patch as Partial<DiagramSettings>), ...(settings.panelStyles ? { panelStyles: Object.fromEntries(Object.entries(styles).map(([k, v]) => [k, dropRamp(v, (kept.patch as Partial<DiagramSettings>).ramp)])) } : {}) })
            else savePanel(dropRamp(kept.patch as PanelStyle, settings.ramp))
          }}>
            <PaletteMap pal={kept.pal} />
            <span>쓰던 색</span>
          </button>
        )}
        {!(old && !live) && !combosFor(mix.one).some((c) => sameMix(c.mix, mix)) && (
          <button type="button" aria-pressed className="mix-card on" onClick={() => live && apply(live)}>
            <PaletteMap pal={shown} />
            <span>내 색</span>
          </button>
        )}
        {combosFor(mix.one).map((c) => {
          const on = !(old && !live) && sameMix(c.mix, mix)
          return (
            <button key={c.name} type="button" aria-pressed={on} className={`mix-card${on ? ' on' : ''}`} onClick={() => apply(c.mix)}>
              <PaletteMap pal={mixPalette(c.mix)} />
              <span>{c.name}</span>
            </button>
          )
        })}
      </div>

      <div className="mix-make" role="group" aria-label="내 색으로 바꾸기">
        <div className="mix-row">
          <label className="mix-color">
            <input type="color" value={mix.color} onChange={(e) => drag({ ...mix, color: e.target.value })} />
            <span className="small">주색</span>
          </label>
          <button type="button" className="btn small" aria-label="주색과 포인트색 맞바꾸기" title="맞바꾸기" onClick={() => apply({ ...mix, color: mix.point, point: mix.color })}>
            <ArrowLeftRight aria-hidden="true" />
          </button>
          <label className="mix-color">
            <input type="color" value={mix.point} onChange={(e) => drag({ ...mix, point: e.target.value })} />
            <span className="small">포인트색</span>
          </label>
        </div>
        <div className="mix-row">
          <span className="small muted mix-label">어울리는 포인트색</span>
          {points.map((c) => (
            <button key={c} type="button" className="mix-dot" style={{ background: c }} aria-label={`포인트색 ${c}`} title={c} onClick={() => apply({ ...mix, point: c })} />
          ))}
        </div>
        <div className="mix-row">
          <span className="small muted mix-label">바탕</span>
          <div className="segmented small" role="radiogroup" aria-label="바탕">
            {TONES.map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={mix.tone === v} className={mix.tone === v ? 'on' : ''} onClick={() => mix.tone !== v && apply({ ...mix, tone: v })}>
                {l}
              </button>
            ))}
          </div>
        </div>
        {mix.one && [shown.seq[2], shown.seq[3]].some((c) => deNormal(shown.accent, c) < 11) && <p className="small mix-note">포인트색이 주색과 비슷해 대지가 덜 눈에 띕니다. 위의 어울리는 색을 눌러 보세요.</p>}
      </div>

      <p className="small pal-copy">
        <button
          type="button"
          className="btn small"
          onClick={() => {
            void navigator.clipboard.writeText(paletteCodes(shown)).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 2000)
            })
          }}
        >
          <Copy aria-hidden="true" /> {copied ? '복사했습니다' : '패널용 색 코드 복사'}
        </button>
      </p>

      <details className="color-edit" open={editedCount > 0 || undefined}>
        <summary className="small">
          색 하나하나 고치기{editedCount ? ` (고친 색 ${editedCount}개)` : ''} — {target === 'all' ? '보드 전체' : panelLabel(target)}
        </summary>
        <div className="color-rows" key={`${target}-${epoch}`}>
          <div className="color-row">
            {/* 대지 강조는 위의 포인트색이 맡음 */}
            {EDIT_FIELDS.filter((f) => f.key !== 'accent' || edit.accent).map((f) => (
              <label key={f.key} className="color-cell">
                <ColorInput value={eff[f.key]} edited={!!edit[f.key]} label={f.label} onCommit={(v) => setOne(f.key, v)} onReset={() => setOne(f.key, undefined)} />
                <span className="small">{f.label}</span>
              </label>
            ))}
          </div>
          {EDIT_LISTS.map((l) => (
            <div key={l.key} className="color-row">
              <span className="color-row-label small">
                <strong>{l.label}</strong> <span className="muted">{l.note}</span>
              </span>
              <span className="color-list">
                {eff[l.key].map((c, i) => (
                  <ColorInput key={i} value={c} edited={!!edit[l.key]?.[i]} label={`${l.label} ${i + 1}`} onCommit={(v) => setList(l.key, i, v)} onReset={() => setList(l.key, i, undefined)} />
                ))}
              </span>
            </div>
          ))}
          <p className="muted small">
            원칙: 도판 하나에 주제색 한 계열, 모르는 값은 '미상' 회색, 강조색은 대지 하나. 용도지역은 관례 색(주거 노랑·상업 빨강·공업 보라·녹지 초록)을 지키고, 단색일 때만 그 색의 농담으로 칠합니다.
            {eff.single && ' 단색에서는 바탕·글자·단계색·대지 강조를 고치면 나머지 색도 거기서 다시 만들어집니다.'}
            {editedCount > 0 && (
              <>
                {' '}
                <button type="button" className="link-btn" onClick={() => {
                  cancelLive()
                  saveEdit({})
                }}>
                  고친 색 모두 조합 색으로
                </button>
              </>
            )}
          </p>
        </div>
      </details>

      {overridden.length > 0 && (
        <p className="small style-overrides">
          <span className="muted">따로 색을 정한 도판:</span>{' '}
          {overridden.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <button type="button" className="link-btn" onClick={() => goTo(id)}>
                {panelLabel(id)}
                {styles[id]?.theme || styles[id]?.palette ? ` (${nameOf(paletteFor(settings, id), styles[id]!)})` : ' (색 고침)'}
              </button>
            </span>
          ))}
        </p>
      )}
    </section>
  )
}
