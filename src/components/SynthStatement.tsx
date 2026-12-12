// ⑧ 종합 다이어그램 › 주장 한 문장 + 핵심 발견 (2판 12-D, 2026-12-12)
// 사용자 결정: 주장 한 문장 + 핵심 발견 3~5개(근거 → 결과 → 대응) · 챗봇이 초안, 학생이 고침 · 발견마다 관련 기호를 이으면 지도에 번호.
// 도판 56에는 정보 열(범례 위)에, 패널 모드에는 지도 위 번호만.

import { useState } from 'react'
import { itemName, type SynthCard } from '../diagrams/synth'
import { buildSynthPrompt, findingsFromAnswer, parseSynthAnswer, symNo } from '../diagrams/synthPrompt'
import type { Project, SynthFinding, SynthItem, SynthState } from '../model/types'

interface Props {
  project: Project
  state: SynthState
  items: SynthItem[]
  cards: Record<string, SynthCard>
  save: (patch: Partial<SynthState>) => void
  panelLabel: (id: string) => string
  /** 기호 목록에서 그 기호를 고름 */
  onPickItem: (id: string) => void
}

const MAX_FINDINGS = 5
const newId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
/** 근거 칸에 카드 번호(F-03 등)나 도판 번호가 있는지 */
const hasEvidenceNo = (s: string) => /[A-Z]{1,2}-\d+|도판\s*\d+/.test(s)

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export default function SynthStatement({ project, state, items, cards, save, panelLabel, onPickItem }: Props) {
  const findings = state.findings ?? []
  const [prompt, setPrompt] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const [answer, setAnswer] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; lines: string[] } | null>(null)

  const setFinding = (i: number, patch: Partial<SynthFinding>) => save({ findings: findings.map((f, k) => (k === i ? { ...f, ...patch, draft: false } : f)) })
  const removeFinding = (i: number) => save({ findings: findings.filter((_, k) => k !== i) })
  const addFinding = () => save({ findings: [...findings, { id: newId(), evidence: '', result: '', response: '' }] })
  const moveFinding = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= findings.length) return
    const next = [...findings]
    ;[next[i], next[j]] = [next[j], next[i]]
    save({ findings: next })
  }

  const makePrompt = async () => {
    const p = buildSynthPrompt(project, panelLabel)
    setPrompt(p)
    setCopied(await copyText(p))
  }

  const read = () => {
    const a = parseSynthAnswer(answer, items.length)
    if (!a.claim && !a.findings.length) {
      setMsg({ ok: false, lines: a.problems })
      return
    }
    const has = (state.claim ?? '').trim() || findings.some((f) => f.result.trim() || f.response.trim())
    if (has && !window.confirm('지금 쓴 주장·발견을 챗봇 초안으로 바꿀까요? (조사 버전을 저장해 두면 되돌려 볼 수 있습니다)')) return
    save({
      ...(a.claim ? { claim: a.claim, claimDraft: true } : {}),
      ...(a.findings.length ? { findings: findingsFromAnswer(a, items, newId) } : {}),
    })
    setAnswer('')
    setMsg({ ok: true, lines: [`주장 ${a.claim ? '1' : '0'} · 발견 ${a.findings.length}개를 채웠습니다 — 초안 표시가 붙은 칸은 고치면 표시가 사라집니다.`, ...a.problems] })
  }

  const n = findings.length
  return (
    <section className="block synth-statement">
      <h3>주장 한 문장 · 핵심 발견</h3>
      <p className="muted small">종합 다이어그램이 무엇을 말하는지 한 문장으로 쓰고, 그 주장을 받치는 발견 3~5개를 근거 → 결과 → 대응으로 적습니다. 도판 56의 범례 위와 ⑨ 리포트·보드에 들어가고, 이은 기호에는 지도에 발견 번호가 붙습니다.</p>

      <label className="field">
        <span className="label">
          주장 한 문장{state.claimDraft && <span className="synth-draft">챗봇 초안</span>}
        </span>
        <textarea
          rows={2}
          value={state.claim ?? ''}
          onChange={(e) => save({ claim: e.target.value, claimDraft: false })}
          placeholder="예: 넓은 길의 소음과 겨울 북서풍은 등지고, 남쪽 골목의 저녁 활기를 대지 안으로 끌어들인다"
        />
      </label>

      {n > 0 && (
        <div className="synth-findings-wrap">
          <table className="synth-findings">
            <thead>
              <tr>
                <th>번호</th>
                <th>근거</th>
                <th>결과 (대지에 일어나는 것)</th>
                <th>대응 (설계가 할 수 있는 것)</th>
                <th>지도 기호</th>
                <th aria-label="고치기" />
              </tr>
            </thead>
            <tbody>
              {findings.map((f, i) => {
                const linked = (f.items ?? []).map((id) => ({ id, k: items.findIndex((it) => it.id === id) })).filter((x) => x.k >= 0)
                return (
                  <tr key={f.id} className={f.draft ? 'draft' : ''}>
                    <td className="synth-fd-no">
                      <span className="synth-fd-badge">{i + 1}</span>
                      {f.draft && <span className="synth-draft">초안</span>}
                    </td>
                    <td>
                      <input value={f.evidence} onChange={(e) => setFinding(i, { evidence: e.target.value })} placeholder="F-03, O-02, 도판 35" aria-label={`발견 ${i + 1} 근거`} />
                      {(f.result.trim() || f.response.trim()) && !hasEvidenceNo(f.evidence) && <span className="synth-noev small">근거 번호 없음</span>}
                    </td>
                    <td>
                      <textarea rows={2} value={f.result} onChange={(e) => setFinding(i, { result: e.target.value })} aria-label={`발견 ${i + 1} 결과`} />
                    </td>
                    <td>
                      <textarea rows={2} value={f.response} onChange={(e) => setFinding(i, { response: e.target.value })} aria-label={`발견 ${i + 1} 대응`} />
                    </td>
                    <td>
                      <div className="synth-fd-items">
                        {linked.map(({ id, k }) => (
                          <span key={id} className="chip small">
                            <button type="button" className="link-btn small" title="이 기호 고르기" onClick={() => onPickItem(id)}>
                              {symNo(k)} {itemName(items[k], cards)}
                            </button>
                            <button type="button" className="link-btn small" aria-label={`${symNo(k)} 빼기`} onClick={() => setFinding(i, { items: (f.items ?? []).filter((x) => x !== id) })}>
                              ×
                            </button>
                          </span>
                        ))}
                        {items.length > 0 && (
                          <select
                            value=""
                            aria-label={`발견 ${i + 1}에 기호 잇기`}
                            onChange={(e) => e.target.value && setFinding(i, { items: [...new Set([...(f.items ?? []), e.target.value])] })}
                          >
                            <option value="">+ 기호 잇기</option>
                            {items.map((it, k) =>
                              f.items?.includes(it.id) ? null : (
                                <option key={it.id} value={it.id}>
                                  {symNo(k)} {itemName(it, cards)}
                                  {it.scale === 'site' ? ' (대지 주변)' : ''}
                                </option>
                              ),
                            )}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="synth-fd-tools">
                      <button type="button" className="link-btn small" disabled={i === 0} onClick={() => moveFinding(i, -1)} aria-label="위로">
                        ↑
                      </button>
                      <button type="button" className="link-btn small" disabled={i === n - 1} onClick={() => moveFinding(i, 1)} aria-label="아래로">
                        ↓
                      </button>
                      <button type="button" className="link-btn small" onClick={() => removeFinding(i)}>
                        지우기
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn small" disabled={n >= MAX_FINDINGS} onClick={addFinding}>
          + 발견 더하기
        </button>
        <span className={`small ${n && n < 3 ? 'synth-noev' : 'muted'}`}>
          발견 {n}개{n < 3 ? ' — 3~5개를 권함' : ''}
        </span>
      </div>

      <details className="synth-chat">
        <summary>챗봇 초안 받기</summary>
        <ol className="synth-chat-steps">
          <li>
            <button type="button" className="btn small primary" onClick={() => void makePrompt()}>
              {prompt ? '명령어 다시 복사' : '초안 명령어 복사'}
            </button>
            {copied === true && <span className="muted small"> 복사했습니다 — 챗봇에 붙여 넣으세요.</span>}
            {copied === false && <span className="synth-noev small"> 복사하지 못했습니다 — 아래 글을 직접 골라 복사하세요.</span>}
            <p className="muted small">과제·첫 질문·사실·관찰·카드·도판 결론·지도의 기호와 근거(S1, S2 …)·피드백이 들어갑니다.</p>
            {prompt && copied === false && <textarea className="synth-prompt" readOnly rows={6} value={prompt} />}
          </li>
          <li>
            <label className="field">
              <span className="label">챗봇의 답 붙여 넣기</span>
              <textarea rows={5} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={'### [주장]\n주장: …\n\n### [발견] 1\n근거: …\n결과: …\n대응: …\n기호: S1'} />
            </label>
            <button type="button" className="btn small" disabled={!answer.trim()} onClick={read}>
              읽어서 채우기
            </button>
          </li>
        </ol>
        {msg && (
          <div className={`notice${msg.ok ? '' : ' error'}`}>
            {msg.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        )}
      </details>
    </section>
  )
}
