// 종합 다이어그램 주장·핵심 발견 챗봇 왕복 (2판 12-D, 2026-12-12).
// 사용자 결정(2026-11-11): 구성 = 주장 한 문장 + 핵심 발견 3~5개(근거 → 결과 → 대응) · 글은 챗봇이 초안, 학생이 고침.
// 앱 안에 AI 없음 — 명령어를 만들어 복사하고, 학생이 받은 답을 붙여 넣으면 칸을 채운다.

import { contextBlock, describeAiCard, isAiCard, materialsBlock } from '../model/prompts'
import type { Project, SynthFinding, SynthItem } from '../model/types'
import { evidenceOf, evidenceText, hasEvidence, needsEvidence, summaryLine, synthCtxOf } from './synth'

/** 기호 번호 (S1, S2 …) = 그림의 기호 차례 */
export const symNo = (i: number) => `S${i + 1}`

export function buildSynthPrompt(project: Project, panelLabel: (id: string) => string = (id) => `도판 ${id}`): string {
  const ctx = synthCtxOf(project)
  const items = ctx.state.items
  const L: string[] = []
  L.push(
    '당신은 건축학과 학생의 대지 해석을 돕는 조력자입니다. 학생은 대지분석을 한 장으로 모은 **종합 다이어그램**을 그렸고, 그 위에 **주장 한 문장**과 **핵심 발견 3~5개**를 붙이려 합니다.',
    '종합 다이어그램은 조사한 것을 모두 늘어놓는 그림이 아니라 "이 대지에 대해 아는 것을 모두 놓고 볼 때 설계는 무엇을 해야 하는가"에 답하는 한 장입니다. 묘사가 아니라 주장이 되게 도와주세요.',
  )
  L.push('', contextBlock(project), '', materialsBlock(project))
  const ai = project.cards.filter((c) => isAiCard(c) && c.status !== 'rejected' && ['TENSION', 'OPPORTUNITY', 'HYPOTHESIS', 'INTERPRETATION', 'QUESTION'].includes(c.type))
  if (ai.length) L.push('', '## 해석·긴장·기회·질문·가설 카드 (학생이 지우지 않은 것)', ...ai.map(describeAiCard))

  L.push('', '## 종합 다이어그램에 그린 기호 (번호 S1… = 지도의 기호, [대지 주변] = 작은 스케일 도판 57, 나머지는 큰 흐름 도판 56)')
  if (!items.length) L.push('- (아직 없음)')
  items.forEach((it: SynthItem, i: number) => {
    const ev = evidenceOf(it, ctx.cards)
    const evText = needsEvidence(it) ? (hasEvidence(ev) ? ` — 근거: ${evidenceText(ev, panelLabel)}${it.basis ? ` (${it.basis})` : ''}` : ' — 근거 없음') : ''
    L.push(`- ${symNo(i)}${it.scale === 'site' ? ' [대지 주변]' : ''} ${summaryLine(it, ctx.cards)}${evText}`)
  })

  const claim = ctx.state.claim?.trim()
  const fds = (ctx.state.findings ?? []).filter((f) => f.result.trim() || f.response.trim())
  if (claim || fds.length) {
    L.push('', '## 학생이 지금 쓴 주장·발견 (있으면 다듬어 주세요)')
    if (claim) L.push(`- 주장: ${claim}`)
    fds.forEach((f, i) => L.push(`- 발견 ${i + 1}: 근거 ${f.evidence || '(없음)'} / 결과 ${f.result} / 대응 ${f.response}`))
  }

  L.push(
    '',
    '## 요청',
    '1. **주장 한 문장**: 이 대지에서 설계가 무엇을 해야 하는지에 대한 학생의 관점 (60~90자). 위 사실·관찰·카드·기호에서 나온 것이어야 합니다.',
    '2. **핵심 발견 3~5개**: 주장을 받치는 발견을 중요한 것부터. 발견마다',
    '   - 근거: 위 목록의 번호 (F-·O-·T-·P-·H- 등 카드 번호, "도판 35"처럼 도판 번호)',
    '   - 결과: 그 근거 때문에 대지에서 무엇이 일어나는지',
    '   - 대응: 설계가 할 수 있는 것 ("~할 수 있다", "~을 고려한다" 수준)',
    '   - 기호: 이 발견과 관련된 지도의 기호 번호 (S1, S2 …, 없으면 비움)',
    '',
    '## 지켜 주세요',
    '- 가설 하나를 정답처럼 고르지 마세요. 서로 다른 가설이 있으면 주장은 그 가설들이 함께 답하려는 질문 쪽으로 쓰세요.',
    '- **근거 번호가 없는 발견은 쓰지 마세요.** 위 목록에 없는 사실·수치를 만들지 마세요.',
    '- 근거가 "근거 없음"인 기호만으로 발견을 만들지 마세요.',
    '- 짧게: 결과·대응은 각각 40자 안팎.',
    '',
    '## 답변 형식 (꼭 지켜 주세요 — 학생의 프로그램이 이 형식을 읽어 칸을 채웁니다)',
    '다른 설명은 붙이지 마세요.',
    '',
    '### [주장]',
    '주장: …',
    '',
    '### [발견] 1',
    '근거: F-03, O-02, 도판 35',
    '결과: …',
    '대응: …',
    '기호: S1, S4',
    '',
    '### [발견] 2',
    '…',
  )
  return L.join('\n')
}

export interface SynthAnswer {
  claim: string | null
  findings: { evidence: string; result: string; response: string; symbols: number[] }[]
  /** 읽으며 걸린 것 (근거 없음, 없는 기호 번호 등) */
  problems: string[]
}

/** 답 읽기 — 머리(### [주장]·[발견] n)가 조금 틀려도, 굵은 글씨·글머리표가 섞여도 읽음 */
export function parseSynthAnswer(text: string, itemCount: number): SynthAnswer {
  const out: SynthAnswer = { claim: null, findings: [], problems: [] }
  let cur: SynthAnswer['findings'][number] | null = null
  let inClaim = false
  const field = /^(주장|근거|결과|대응|기호)\s*[:：]\s*(.*)$/
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').replace(/^\s*[-·•>]\s*/, '').trim()
    if (!line) continue
    if (/^#{0,4}\s*\[?\s*주장\s*\]?\s*$/.test(line)) {
      inClaim = true
      cur = null
      continue
    }
    if (/^#{0,4}\s*\[?\s*(핵심\s*)?발견\s*\]?\s*\d*\s*[.)]?\s*$/.test(line)) {
      cur = { evidence: '', result: '', response: '', symbols: [] }
      out.findings.push(cur)
      inClaim = false
      continue
    }
    const m = line.match(field)
    if (m) {
      const [, k, v] = m
      if (k === '주장') {
        out.claim = v.trim()
        inClaim = false
        continue
      }
      // 머리('### [발견] n') 없이 쓴 답: 근거가 다시 나오면 새 발견
      if (!cur || (k === '근거' && cur.evidence)) {
        cur = { evidence: '', result: '', response: '', symbols: [] }
        out.findings.push(cur)
      }
      {
        if (k === '근거') cur.evidence = v.trim()
        else if (k === '결과') cur.result = v.trim()
        else if (k === '대응') cur.response = v.trim()
        else if (k === '기호') cur.symbols = [...v.matchAll(/S\s*(\d+)/gi)].map((x) => Number(x[1]) - 1)
      }
      continue
    }
    // '### [주장]' 다음 줄에 '주장:' 없이 바로 쓴 문장
    if (inClaim && !out.claim) {
      out.claim = line
      inClaim = false
    }
  }
  out.findings = out.findings.filter((f) => f.result || f.response)
  out.findings.forEach((f, i) => {
    if (!/[A-Z]{1,2}-\d+|도판\s*\d+/.test(f.evidence)) out.problems.push(`발견 ${i + 1}: 근거 번호가 없습니다`)
    const bad = f.symbols.filter((s) => s < 0 || s >= itemCount)
    if (bad.length) out.problems.push(`발견 ${i + 1}: 지도에 없는 기호 ${bad.map(symNo).join(', ')}`)
    f.symbols = f.symbols.filter((s) => s >= 0 && s < itemCount)
  })
  if (out.findings.length > 5) out.problems.push(`발견이 ${out.findings.length}개 — 앞의 5개만 넣었습니다`)
  out.findings = out.findings.slice(0, 5)
  if (!out.claim && !out.findings.length) out.problems.push("'### [주장]'·'### [발견] 1' 형식의 답을 찾지 못했습니다")
  return out
}

/** 읽은 답 → 칸 (초안 표시) */
export function findingsFromAnswer(a: SynthAnswer, items: SynthItem[], newId: () => string): SynthFinding[] {
  return a.findings.map((f) => ({
    id: newId(),
    evidence: f.evidence,
    result: f.result,
    response: f.response,
    ...(f.symbols.length ? { items: [...new Set(f.symbols.map((s) => items[s].id))] } : {}),
    draft: true,
  }))
}
