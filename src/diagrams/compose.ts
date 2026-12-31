// 도판 한 장을 SVG 문자열로 짠다.
// 그룹마다 id를 붙여 일러스트레이터에서 레이어로 열리게 한다.

import type { DiagramSettings, HideLayer, PanelRules } from '../model/types'
import { frameShapeSvg, MAP_CX, MAP_CY, MAP_R, niceLength, SHEET_W, type Frame } from './frame'
import type { Palette } from './palette'
import { UNIT_TYPE, type TypeScale } from './typeScale'

export interface LegendItem {
  color: string
  label: string
  /** box 면, dot 점, square 네모 점, line 선, outline 테두리 */
  shape?: 'box' | 'dot' | 'square' | 'line' | 'outline'
  /** 직접 그린 작은 그림 (26×18, 원점 0,0) — 있으면 shape 대신 (종합 다이어그램 기호) */
  glyph?: string
  /** 범례 줄 오른쪽 수치 (예: '312동 · 27%') — 2026-12-03, 있으면 */
  value?: string
}

export interface PanelLayer {
  /** 그룹 이름 (일러스트레이터 레이어 이름) */
  id: string
  svg: string
  /** true면 도판 틀로 자르지 않음 (예: 태양 궤적 글자) */
  noClip?: boolean
}

export interface PanelOutput {
  layers: PanelLayer[]
  legend: LegendItem[]
  legendTitle?: string
  /** 도판에서 읽은 수치 (화면 표시 + 챗봇 프롬프트) */
  summary: string[]
  /** 출처·기준일·한계 */
  caption: string
  /** 자료가 없어 그릴 수 없을 때의 안내 */
  empty?: string
  /** 대지 표시를 그리지 않음 (예: 항공사진은 위에 따로) */
  hideBase?: boolean
  /** 축척 막대를 그리지 않음 (지도가 아닌 그림) */
  noScale?: boolean
  /** 원·사각 지도 틀 없이 도판 영역 전체에 그림 (단면도 등): 틀·방위표·축척·대지 표시 없음, 자르지 않음 */
  noFrame?: boolean
  /** 이 도판을 만든 점 자료 목록 — 앱 화면 카드 아래에서 학생이 확인·빼기 (그림·SVG·PNG·리포트에는 안 들어감) */
  basis?: BasisGroup[]
  /** 주장 한 문장 + 핵심 발견 (종합 다이어그램, 2026-12-12) — 정보 열·제목 아래, 범례 위. 패널 모드에는 넣지 않음(지도 위 번호만) */
  statement?: Statement
}

export interface Statement {
  claim: string
  /** n = 지도 위 발견 번호 */
  findings: { n: number; evidence: string; result: string; response: string }[]
}

/** 도판 근거 목록의 한 줄 (2026-11-21 사용자 결정: 점 자료 도판 전부, 화면에서만) */
export interface BasisItem {
  layer: HideLayer
  name: string
  /** 분류 (예: 카페, 지하철역, 음식 · 한식) */
  kind: string
  lon: number
  lat: number
  /** 대지 중심에서 직선거리(m) */
  distM: number
  addr?: string
  /** 원래 자료의 장소 페이지 (없으면 화면에서 카카오맵 좌표 링크) */
  url?: string
  /** 덧붙임 (걸어서 n분, 정류소 번호, 건물·층 등) */
  note?: string
}

export interface BasisGroup {
  title: string
  items: BasisItem[]
}

export const FONT = "Pretendard, 'Pretendard Variable', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif"

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** 글자 폭 어림 (한글은 글자 크기만큼, 영숫자는 약 0.56배) */
export function textWidth(s: string, size: number): number {
  let w = 0
  for (const ch of s) w += /[ㄱ-힣一-鿿]/.test(ch) ? size : /[A-Z]/.test(ch) ? size * 0.66 : size * 0.56
  return w
}

export function wrap(text: string, size: number, maxW: number): string[] {
  const words = text.split(/(\s+)/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if (textWidth(cur + w, size) > maxW && cur.trim()) {
      lines.push(cur.trim())
      cur = w.trimStart()
    } else cur += w
  }
  if (cur.trim()) lines.push(cur.trim())
  return lines
}

/**
 * 주장 + 핵심 발견 칸 (2026-12-12 사용자 결정: 정보 열 / 범례 위). fs = 발견 글자 크기 — 주장은 1.3배.
 * maxY를 넘는 발견은 뺌 (범례 자리를 남김). 돌려주는 h = 쓴 높이
 */
export function statementSvg(st: Statement, x: number, y0: number, w: number, fs: number, pal: Palette, maxY = Infinity): { svg: string; h: number } {
  const parts: string[] = []
  let y = y0
  const head = (t: string) => {
    parts.push(`<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(fs * 1.08)}" font-weight="700" fill="${pal.accent}">${esc(t)}</text>`)
    y += fs * 1.75
  }
  if (st.claim.trim()) {
    head('주장')
    const cs = fs * 1.3
    const lines = wrap(st.claim.trim(), cs, w).slice(0, 4)
    lines.forEach((l, i) => parts.push(`<text x="${r1(x)}" y="${r1(y + i * cs * 1.32)}" font-size="${r1(cs)}" font-weight="600" fill="${pal.ink}">${esc(l)}</text>`))
    y += (lines.length - 1) * cs * 1.32 + fs * 2
  }
  const fds = st.findings.filter((f) => f.result.trim() || f.response.trim())
  if (fds.length && y + fs * 4 < maxY) {
    head('핵심 발견')
    const rr = fs * 0.72
    const tx = x + rr * 2 + fs * 0.5
    for (const f of fds) {
      const main = [f.result.trim(), f.response.trim()].filter(Boolean).join(' → ')
      const lines = wrap(main, fs, w - (tx - x)).slice(0, 4)
      const ev = f.evidence.trim() ? wrap(`근거: ${f.evidence.trim()}`, fs * 0.86, w - (tx - x)).slice(0, 2) : []
      const need = lines.length * fs * 1.35 + ev.length * fs * 1.15
      if (y + need > maxY) break
      parts.push(
        `<circle cx="${r1(x + rr)}" cy="${r1(y - fs * 0.36)}" r="${r1(rr)}" fill="${pal.dark ? pal.paper : '#ffffff'}" stroke="${pal.ink}" stroke-width="${r1(fs * 0.12)}"/><text x="${r1(x + rr)}" y="${r1(y - fs * 0.36 + fs * 0.34)}" font-size="${r1(fs * 0.92)}" font-weight="700" text-anchor="middle" fill="${pal.ink}">${f.n}</text>`,
      )
      lines.forEach((l, i) => parts.push(`<text x="${r1(tx)}" y="${r1(y + i * fs * 1.35)}" font-size="${r1(fs)}" fill="${pal.ink}">${esc(l)}</text>`))
      y += lines.length * fs * 1.35
      ev.forEach((l, i) => parts.push(`<text x="${r1(tx)}" y="${r1(y + i * fs * 1.15 - fs * 0.15)}" font-size="${r1(fs * 0.86)}" fill="${pal.subtle}">${esc(l)}</text>`))
      y += ev.length * fs * 1.15 + fs * 0.55
    }
  }
  return { svg: parts.length ? `<g id="주장_발견">${parts.join('')}</g>` : '', h: parts.length ? y - y0 + fs * 0.4 : 0 }
}

function swatch(item: LegendItem, x: number, y: number, pal: Palette): string {
  if (item.glyph) return `<g transform="translate(${x - 2} ${y})">${item.glyph}</g>`
  const c = esc(item.color)
  switch (item.shape) {
    case 'dot':
      return `<circle cx="${x + 9}" cy="${y + 9}" r="7" fill="${c}" stroke="${pal.paper}" stroke-width="1.5"/>`
    case 'square':
      return `<rect x="${x + 2}" y="${y + 2}" width="14" height="14" fill="${c}" stroke="${pal.paper}" stroke-width="1.5"/>`
    case 'line':
      return `<line x1="${x}" y1="${y + 9}" x2="${x + 22}" y2="${y + 9}" stroke="${c}" stroke-width="4" stroke-linecap="round"/>`
    case 'outline':
      return `<rect x="${x + 1}" y="${y + 1}" width="18" height="16" fill="none" stroke="${c}" stroke-width="2.5"/>`
    default:
      return `<rect x="${x}" y="${y}" width="20" height="18" fill="${c}" stroke="${pal.ink}" stroke-opacity="0.2" stroke-width="0.8"/>`
  }
}

export interface ComposeMeta {
  id: string
  number: number
  title: string
  subtitle: string
  /** 영문 부제 (titlesEn) */
  en?: string
}

/** k = 대지 경계 선 배율 (패널 규칙, 보통 도판은 1) */
export function siteMarkSvg(frame: Frame, boundaryPath: string, center: [number, number], settings: DiagramSettings, pal: Palette, k = 1): string {
  const [cx, cy] = frame.pt(center[0], center[1])
  const w = (n: number) => (k === 1 ? String(n) : String(Math.round(n * k * 100) / 100))
  if (settings.siteMark === 'dot') {
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="${pal.accent}" stroke="${pal.paper}" stroke-width="${w(2.5)}"/>`
  }
  if (settings.siteMark === 'fill') {
    return `<path d="${boundaryPath}" fill="${pal.accent}" fill-opacity="0.85" stroke="${pal.accent}" stroke-width="${w(2)}" stroke-linejoin="round"/>`
  }
  // 경계선 (2026-12-03 다듬음): 채움 없이 또렷한 선 + 종이색 테두리 — 예전엔 옅은 분홍 채움이 주제 색을 흐렸음
  const tiny = boundaryPath.length < 400 && frame.R >= 800
  return `<path d="${boundaryPath}" fill="none" stroke="${pal.paper}" stroke-width="${w(5)}" stroke-linejoin="round"/><path d="${boundaryPath}" fill="none" stroke="${pal.accent}" stroke-width="${w(2.6)}" stroke-linejoin="round"/>${
    tiny ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="${pal.accent}"/>` : ''
  }`
}

const r1 = (x: number) => String(Math.round(x * 10) / 10)

/** 방위표 (위 꼭짓점 x·y, 배율 k) */
export function northSvg(x: number, y: number, pal: Palette, k = 1, fs = 16): string {
  const P = (dx: number, dy: number) => `${r1(x + dx * k)} ${r1(y + dy * k)}`
  return `<g id="방위표"><path d="M${P(0, 0)} L${P(11, 32)} L${P(0, 25)} L${P(-11, 32)} Z" fill="${pal.ink}"/><text x="${r1(x)}" y="${r1(y + 50 * k)}" font-size="${r1(fs)}" font-weight="600" text-anchor="middle" fill="${pal.ink}">N</text></g>`
}

/**
 * 축척 막대 (2026-12-03 다듬음 — 고라니처럼 네 칸 번갈아 칠하고 0 · 절반 · 끝 눈금 글자).
 * x·y = 막대 왼쪽 위, maxPx = 막대가 넘지 않을 길이(도판 단위)
 */
export function scaleBarSvg(x: number, y: number, frame: Frame, pal: Palette, maxPx: number, k = 1, fs = 13): string {
  const len = niceLength(Math.min(frame.R * 0.45, maxPx / frame.s))
  const L = len * frame.s
  const h = 5 * k
  const seg = L / 4
  const cells = [0, 1, 2, 3]
    .map((i) => `<rect x="${r1(x + i * seg)}" y="${r1(y)}" width="${r1(seg)}" height="${r1(h)}" fill="${i % 2 ? pal.paper : pal.ink}" stroke="${pal.ink}" stroke-width="${r1(0.8 * k)}"/>`)
    .join('')
  const lab = (m: number) => (m >= 1000 ? `${m / 1000}km` : `${m}`)
  const ty = y + h + fs * 1.05
  const t = (px: number, s: string, anchor: string) => `<text x="${r1(px)}" y="${r1(ty)}" font-size="${r1(fs)}" text-anchor="${anchor}" fill="${pal.ink}">${s}</text>`
  return `<g id="축척">${cells}${t(x, '0', 'start')}${t(x + L / 2, lab(len / 2), 'middle')}${t(x + L, `${lab(len)}${len >= 1000 ? '' : 'm'}`, 'end')}</g>`
}

/** 칸 채움 틀(fill): 분석 범위(원) 바깥을 종이색으로 흐리고 범위를 점선으로 (2026-12-03 사용자 결정 — 고라니 도판처럼) */
export function rangeMarkSvg(frame: Frame, pal: Palette, k = 1): string {
  if (frame.shape !== 'fill') return ''
  const sq = `M${MAP_CX - frame.hx} ${MAP_CY - frame.hy}h${frame.hx * 2}v${frame.hy * 2}h${-frame.hx * 2}Z`
  const R = MAP_R
  const circ = `M${MAP_CX + R} ${MAP_CY}A${R} ${R} 0 1 0 ${MAP_CX - R} ${MAP_CY}A${R} ${R} 0 1 0 ${MAP_CX + R} ${MAP_CY}Z`
  return `<g id="분석_범위"><path d="${sq}${circ}" fill="${pal.paper}" fill-opacity="0.55" fill-rule="evenodd"/><circle cx="${MAP_CX}" cy="${MAP_CY}" r="${R}" fill="none" stroke="${pal.ink}" stroke-opacity="0.75" stroke-width="${r1(1.4 * k)}" stroke-dasharray="${r1(7 * k)} ${r1(5 * k)}"/></g>`
}

/** 범례 한 줄: 견본 + 이름 (+ 오른쪽 수치) */
function legendRow(item: LegendItem, x: number, y: number, w: number, fs: number, pal: Palette, sw = 1): string {
  let label = item.label
  const valW = item.value ? textWidth(item.value, fs * 0.92) + 8 : 0
  while (textWidth(label, fs) > w - 30 * sw - valW && label.length > 2) label = label.slice(0, -2) + '…'
  return `<g transform="translate(${r1(x)} ${r1(y)}) scale(${sw})">${swatch(item, 0, 0, pal)}</g><text x="${r1(x + 28 * sw)}" y="${r1(y + 14 * sw)}" font-size="${r1(fs)}" fill="${pal.ink}">${esc(label)}</text>${
    item.value ? `<text x="${r1(x + w)}" y="${r1(y + 14 * sw)}" font-size="${r1(fs * 0.92)}" text-anchor="end" fill="${pal.subtle}">${esc(item.value)}</text>` : ''
  }`
}

/** 지도 칸 (틀 바탕·그림·범위 표시·대지·틀 선) — 두 판형이 함께 씀 */
function mapBlock(meta: ComposeMeta, out: PanelOutput, frame: Frame, pal: Palette, siteSvg: string, clipId: string, extraTop = ''): string {
  const nf = !!out.noFrame
  const layers = out.layers
    .map((l) => `<g id="${esc(l.id.replace(/\s+/g, '_'))}"${l.noClip || nf ? '' : ` clip-path="url(#${clipId})"`}>${l.svg}</g>`)
    .join('')
  // 자료 없음 안내: 대지 표시와 겹치지 않게 중심보다 아래, 종이색 테두리로 바탕 위에서도 읽히게
  const emptyNote = out.empty
    ? `<text x="${MAP_CX}" y="${r1(MAP_CY + MAP_R * 0.32)}" font-size="22" text-anchor="middle" fill="${pal.ink}" fill-opacity="0.7" stroke="${pal.paper}" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${esc(out.empty)}</text>`
    : ''
  return [
    nf ? '' : frameShapeSvg(frame, ` id="틀_바탕" fill="${pal.paper}"`),
    layers,
    nf ? '' : `<g clip-path="url(#${clipId})">${rangeMarkSvg(frame, pal)}</g>`,
    out.hideBase || nf ? '' : `<g id="대지" clip-path="url(#${clipId})">${siteSvg}</g>`,
    nf ? '' : frameShapeSvg(frame, ` id="틀" fill="none" stroke="${pal.ink}" stroke-opacity="0.45" stroke-width="1.5"`),
    emptyNote,
    extraTop,
  ].join('')
  void meta
}

/** 세로 판형 (bottom): 지도 아래 번호·제목·영문 부제·범례·출처 */
export function composePanel(meta: ComposeMeta, out: PanelOutput, frame: Frame, settings: DiagramSettings, pal: Palette, siteSvg: string, ty: TypeScale = UNIT_TYPE): string {
  const clipId = `clip-${meta.id}`
  const nf = !!out.noFrame
  const en = settings.subtitleEn !== false && meta.en ? meta.en : ''

  // 제목 줄: 큰 번호(강조색) + 제목, 아래 영문 부제·반경·수집일
  const titleY = 1018
  const numW = meta.number > 0 ? textWidth(String(meta.number).padStart(2, '0'), 40) + 14 : 0
  const head = [
    meta.number > 0 ? `<text x="40" y="${titleY + 6}" font-size="40" font-weight="700" fill="${pal.accent}">${String(meta.number).padStart(2, '0')}</text>` : '',
    `<text x="${40 + numW}" y="${titleY - (en ? 6 : 0)}" font-size="30" font-weight="700" fill="${pal.ink}">${esc(meta.title)}</text>`,
    en ? `<text x="${40 + numW}" y="${titleY + 14}" font-size="12.5" letter-spacing="0.6" fill="${pal.subtle}">${esc(en.toUpperCase())}</text>` : '',
    `<text x="40" y="${titleY + 42}" font-size="15" fill="${pal.subtle}">${esc(meta.subtitle)}</text>`,
    `<rect x="40" y="${titleY + 54}" width="${SHEET_W - 80}" height="1.4" fill="${pal.ink}"/>`,
  ].join('')

  // 주장 + 핵심 발견 (종합 다이어그램): 제목 아래, 범례 위
  const stmt = out.statement ? statementSvg(out.statement, 40, titleY + 88, SHEET_W - 80, 17, pal) : { svg: '', h: 0 }
  const stmtH = stmt.h ? stmt.h + 22 : 0

  // 범례: 3열 (수치가 있으면 칸 오른쪽에)
  const colW = (SHEET_W - 80) / 3
  const legendTitles = out.legendTitle ? wrap(out.legendTitle, 15 * ty.k('legend'), SHEET_W - 80) : []
  const titleGap = 20 * ty.k('legend')
  const legendTop = titleY + 72 + stmtH + (legendTitles.length ? 26 + (legendTitles.length - 1) * titleGap : 0)
  const rows = Math.ceil(out.legend.length / 3)
  const L = 16 * ty.k('legend')
  const legendSvg = out.legend.map((item, i) => legendRow(item, 40 + (i % 3) * colW, legendTop + Math.floor(i / 3) * 30, colW - 16, L, pal, 0.9)).join('')
  const captionTop = legendTop + rows * 30 + (rows ? 16 : 0)
  const captionLines = wrap(out.caption, 12.5, SHEET_W - 80)
  const height = Math.ceil(captionTop + captionLines.length * 18 + 28)

  const sq = frame.shape !== 'circle'
  const north = northSvg(MAP_CX + MAP_R - (sq ? 40 : 10), MAP_CY - MAP_R + (sq ? 30 : 14), pal, ty.k('mark'), 16 * ty.k('mark'))
  const scale = scaleBarSvg(MAP_CX - MAP_R + (sq ? 30 : 46), MAP_CY + MAP_R - (sq ? 46 : 40), frame, pal, MAP_R * 0.6, ty.k('mark'), 13 * ty.k('mark'))
  const bg = settings.background === 'white' ? `<rect id="바탕색" width="${SHEET_W}" height="${height}" fill="${pal.paper}"/>` : ''

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_W}" height="${height}" viewBox="0 0 ${SHEET_W} ${height}" font-family="${esc(FONT)}">`,
    `<title>${esc(meta.title)}</title>`,
    `<defs><clipPath id="${clipId}">${frameShapeSvg(frame)}</clipPath></defs>`,
    bg,
    `<g id="도판_${meta.number}_${esc(meta.title.replace(/[\s·()]+/g, '_'))}">`,
    mapBlock(meta, out, frame, pal, siteSvg, clipId),
    nf ? '' : north,
    out.noScale || nf ? '' : scale,
    `<g id="제목">${head}</g>`,
    stmt.svg,
    `<g id="범례">${legendTitles.map((l, i) => `<text x="40" y="${r1(legendTop - 10 - (legendTitles.length - 1 - i) * titleGap)}" font-size="${ty.v('legend', 15)}" font-weight="700" fill="${pal.ink}">${esc(l)}</text>`).join('')}${legendSvg}</g>`,
    `<g id="출처">${captionLines.map((l, i) => `<text x="40" y="${captionTop + 14 + i * 18}" font-size="12.5" fill="${pal.subtle}">${esc(l)}</text>`).join('')}</g>`,
    `</g></svg>`,
  ].join('')
}

/** A3 가로 판형 (side, 2026-12-03 사용자 결정 기본): 왼쪽 정사각 지도 칸 + 오른쪽 정보 열 (번호·제목·영문 부제·범례·주요 수치·축척·방위·출처) */
export const SIDE_W = 1414
export function composeSheetSide(meta: ComposeMeta, out: PanelOutput, frame: Frame, settings: DiagramSettings, pal: Palette, siteSvg: string, ty: TypeScale = UNIT_TYPE): string {
  const clipId = `clip-${meta.id}`
  const nf = !!out.noFrame
  const H = 1000
  const X0 = 1004
  const CW = SIDE_W - 40 - X0
  const en = settings.subtitleEn !== false && meta.en ? meta.en : ''
  const parts: string[] = []

  // 머리: 큰 번호(강조색) + 제목 + 영문 부제, 아래 반경·수집일, 굵은 선
  const num = meta.number > 0 ? String(meta.number).padStart(2, '0') : ''
  const numW = num ? textWidth(num, 46) + 12 : 0
  let titleSize = 25
  while (textWidth(meta.title, titleSize) > CW - numW && titleSize > 15) titleSize -= 1
  const titleLines = textWidth(meta.title, titleSize) > CW - numW ? wrap(meta.title, titleSize, CW - numW).slice(0, 2) : [meta.title]
  if (num) parts.push(`<text x="${X0}" y="84" font-size="46" font-weight="700" fill="${pal.accent}">${num}</text>`)
  titleLines.forEach((l, i) => parts.push(`<text x="${X0 + numW}" y="${(titleLines.length > 1 ? 62 : 70) + i * (titleSize + 4)}" font-size="${titleSize}" font-weight="700" fill="${pal.ink}">${esc(l)}</text>`))
  let y = (titleLines.length > 1 ? 62 : 70) + (titleLines.length - 1) * (titleSize + 4)
  if (en) {
    y += 18
    parts.push(`<text x="${X0 + numW}" y="${y}" font-size="10.5" letter-spacing="0.5" fill="${pal.subtle}">${esc(en.toUpperCase())}</text>`)
  }
  y = Math.max(y, 84) + 26
  parts.push(`<text x="${X0}" y="${y}" font-size="12" fill="${pal.subtle}">${esc(meta.subtitle)}</text>`)
  y += 12
  parts.push(`<rect x="${X0}" y="${y}" width="${CW}" height="1.6" fill="${pal.ink}"/>`)
  y += 28

  // 아래쪽부터 자리 잡기: 출처(작은 글자) → 축척·방위
  const capFs = 9
  const captionLines = wrap(out.caption, capFs, CW)
  const capTop = H - 40 - captionLines.length * (capFs + 3.5)
  const caption = captionLines.map((l, i) => `<text x="${X0}" y="${r1(capTop + capFs + i * (capFs + 3.5))}" font-size="${capFs}" fill="${pal.subtle}">${esc(l)}</text>`).join('')
  const barY = capTop - 46
  const tools = nf
    ? ''
    : [
        `<rect x="${X0}" y="${r1(capTop - 12)}" width="${CW}" height="0.8" fill="${pal.ink}" fill-opacity="0.5"/>`,
        out.noScale ? '' : scaleBarSvg(X0, barY, frame, pal, CW - 60, 1, 11),
        northSvg(X0 + CW - 12, barY - 18, pal, 0.8, 12),
      ].join('')
  const limit = barY - 30

  // 주장 + 핵심 발견 (종합 다이어그램, 2026-12-12): 머리 아래, 범례 위 — 범례 몇 줄 자리는 남김
  if (out.statement) {
    const st = statementSvg(out.statement, X0, y, CW, 12, pal, limit - 90)
    if (st.h) {
      parts.push(st.svg)
      y += st.h + 14
    }
  }

  // 범례 (한 줄, 많으면 두 칸)
  const items = out.legend
  const L = 12.5 * ty.k('legend')
  const rowH = 22
  if (items.length && y + 20 < limit) {
    // 긴 범례 제목은 줄을 바꿈 (2026-12-31: 42·47·55가 종이 밖으로 나갔음)
    wrap(out.legendTitle || '범례', 12.5, CW).forEach((l, i) => {
      if (i) y += 17
      parts.push(`<text x="${X0}" y="${y}" font-size="12.5" font-weight="700" fill="${pal.ink}">${esc(l)}</text>`)
    })
    y += 12
    const cols = items.length > 10 ? 2 : 1
    const colW = cols === 2 ? (CW - 14) / 2 : CW
    const fit = Math.max(1, Math.floor((limit - y) / rowH) * cols)
    items.slice(0, fit).forEach((it, i) => parts.push(legendRow(it, X0 + (i % cols) * (colW + 14), y + Math.floor(i / cols) * rowH, colW, L, pal, 0.72)))
    y += Math.ceil(Math.min(items.length, fit) / cols) * rowH + 18
  }

  // 주요 수치 (도판에서 읽은 것) — 남은 자리만큼
  const bodyFs = 11
  if (out.summary.length && y + 30 < limit) {
    parts.push(`<text x="${X0}" y="${y}" font-size="12.5" font-weight="700" fill="${pal.ink}">주요 수치</text>`)
    y += 20
    for (const s of out.summary) {
      const lines = wrap(s, bodyFs, CW - 12)
      if (y + lines.length * 15 > limit) break
      parts.push(`<circle cx="${X0 + 3}" cy="${y - 4}" r="1.8" fill="${pal.subtle}"/>`)
      lines.forEach((l, i) => parts.push(`<text x="${X0 + 12}" y="${y + i * 15}" font-size="${bodyFs}" fill="${pal.ink}">${esc(l)}</text>`))
      y += lines.length * 15 + 5
    }
  }

  const bg = settings.background === 'white' ? `<rect id="바탕색" width="${SIDE_W}" height="${H}" fill="${pal.paper}"/>` : ''
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE_W}" height="${H}" viewBox="0 0 ${SIDE_W} ${H}" font-family="${esc(FONT)}">`,
    `<title>${esc(meta.title)}</title>`,
    `<defs><clipPath id="${clipId}">${frameShapeSvg(frame)}</clipPath></defs>`,
    bg,
    `<g id="도판_${meta.number}_${esc(meta.title.replace(/[\s·()]+/g, '_'))}">`,
    mapBlock(meta, out, frame, pal, siteSvg, clipId),
    `<g id="정보">${parts.join('')}</g>`,
    `<g id="축척_방위">${tools}</g>`,
    `<g id="출처">${caption}</g>`,
    `</g></svg>`,
  ].join('')
}

// ───────────────────────── 패널 모드 (2026-11-21 묶음 D2·D4) ─────────────────────────
// 사용자 결정: 제목·부제·출처·캡션을 모두 빼고 다이어그램만 / 판 크기 = 지도 지름 mm, 범례는 아래·오른쪽에 필요한 만큼(또는 빼기) /
// 범례·방위표·축척은 각각 켜고 끄기. 조판은 일러스트레이터 등 바깥 프로그램에서 하므로 그룹 이름(레이어)은 그대로 둔다.

export interface PanelModeOpts {
  rules: PanelRules
  /** 도판 단위 1칸 = mm */
  unit: number
  ty: TypeScale
}

const f1 = (x: number) => String(Math.round(x * 10) / 10)
const f2 = (x: number) => String(Math.round(x * 100) / 100)

export function composePanelMode(meta: ComposeMeta, out: PanelOutput, frame: Frame, settings: DiagramSettings, pal: Palette, siteSvg: string, o: PanelModeOpts): string {
  const { rules, unit, ty } = o
  const clipId = `clip-${meta.id}`
  const nf = !!out.noFrame
  const sq = frame.shape !== 'circle'
  // 틀 반폭·반높이: 원·정사각은 MAP_R, 직사각(2026-11-22)은 긴 쪽이 MAP_R
  const hx = frame.hx
  const hy = frame.hy
  const frameShape = frameShapeSvg(frame)

  // 그림 영역: 지도면 틀 둘레에 조금 여유, 지도가 아닌 그림(단면·그래프·3D)은 보통 도판의 그림 칸 그대로
  const PAD = 24
  const box = nf ? { x: 0, y: 0, w: SHEET_W, h: SHEET_W } : { x: MAP_CX - hx - PAD, y: MAP_CY - hy - PAD, w: 2 * (hx + PAD), h: 2 * (hy + PAD) }
  const inner = nf ? { x: 40, w: SHEET_W - 80, y: 40 } : { x: MAP_CX - hx, w: 2 * hx, y: MAP_CY - hy }

  // 범례: 글자 단계에 맞춰 견본·줄 간격도 함께
  const L = 17 * ty.k('legend')
  const sw = L / 17
  const rowH = 32 * sw
  const items = rules.legend === 'none' ? [] : out.legend
  const itemW = Math.max(0, ...items.map((it) => 30 * sw + textWidth(it.label, L))) + 16 * sw
  const titleW = rules.legend === 'below' ? inner.w : Math.max(itemW, 240 * sw)
  const titles = out.legendTitle && items.length ? wrap(out.legendTitle, 16 * sw, titleW) : []
  const titleH = titles.length ? (26 + (titles.length - 1) * 21) * sw : 0
  const gap = 20 * sw
  let W = box.w
  let H = box.h
  let legendSvg = ''
  if (items.length) {
    const below = rules.legend === 'below'
    const cols = below ? Math.max(1, Math.min(4, Math.floor(inner.w / itemW))) : 1
    const colW = below ? inner.w / cols : itemW
    const x0 = below ? inner.x : box.x + box.w + gap
    const y0 = below ? box.y + box.h + gap : inner.y
    const top = y0 + titleH
    legendSvg = items
      .map((item, i) => {
        const x = x0 + (i % cols) * colW
        const y = top + Math.floor(i / cols) * rowH
        let label = item.label
        while (textWidth(label, L) > colW - 34 * sw && label.length > 2) label = label.slice(0, -2) + '…'
        return `<g transform="translate(${f2(x)} ${f2(y)}) scale(${f2(sw)})">${swatch(item, 0, 0, pal)}</g><text x="${f1(x + 30 * sw)}" y="${f1(y + 15 * sw)}" font-size="${ty.v('legend', 17)}" fill="${pal.ink}">${esc(label)}</text>`
      })
      .join('')
    legendSvg = titles.map((l, i) => `<text x="${f1(x0)}" y="${f1(y0 + (16 + i * 21) * sw)}" font-size="${ty.v('legend', 16)}" font-weight="600" fill="${pal.ink}">${esc(l)}</text>`).join('') + legendSvg
    const rows = Math.ceil(items.length / cols)
    const bottom = top + rows * rowH
    if (below) H = Math.max(H, bottom - box.y + 4 * sw)
    else {
      W = x0 + (titles.length ? titleW : itemW) - box.x
      H = Math.max(H, bottom - box.y)
    }
  }

  // 방위표·축척: 글자 단계(방위표·축척)에 맞춰 그림도 함께 (일러스트레이터에서 글자 크기가 바로 보이게 변환 없이)
  const km = ty.k('mark')
  const nx = MAP_CX + hx - (sq ? 40 : 10)
  const ny = MAP_CY - hy + (sq ? 30 : 14)
  const P = (dx: number, dy: number) => `${f1(nx + dx * km)} ${f1(ny + dy * km)}`
  const north = `<g id="방위표"><path d="M${P(0, 0)} L${P(11, 32)} L${P(0, 25)} L${P(-11, 32)} Z" fill="${pal.ink}"/><text x="${f1(nx)}" y="${f1(ny + 52 * km)}" font-size="${ty.v('mark', 16)}" font-weight="600" text-anchor="middle" fill="${pal.ink}">N</text></g>`
  const len = niceLength(frame.R * 0.45)
  const lenPx = len * frame.s
  const sx = MAP_CX - hx + (sq ? 30 : 40)
  const sy = MAP_CY + hy - (sq ? 30 : 18)
  const scale = `<g id="축척"><rect x="${sx}" y="${f1(sy)}" width="${lenPx.toFixed(1)}" height="${f2(6 * km)}" fill="${pal.ink}"/><rect x="${sx}" y="${f1(sy - 6 * km)}" width="${f2(2 * km)}" height="${f2(12 * km)}" fill="${pal.ink}"/><rect x="${f1(sx + lenPx - 2 * km)}" y="${f1(sy - 6 * km)}" width="${f2(2 * km)}" height="${f2(12 * km)}" fill="${pal.ink}"/><text x="${f1(sx + lenPx + 10 * km)}" y="${f1(sy + 7 * km)}" font-size="${ty.v('mark', 15)}" fill="${pal.ink}">${len >= 1000 ? `${len / 1000}km` : `${len}m`}</text></g>`

  // 3D 그림은 자기 방위표를 그림 안에 그림 — 방위표를 끄면 함께 뺌
  const layers = out.layers
    .filter((l) => rules.north || l.id !== '3D_방위')
    .map((l) => `<g id="${esc(l.id.replace(/\s+/g, '_'))}"${l.noClip || nf ? '' : ` clip-path="url(#${clipId})"`}>${l.svg}</g>`)
    .join('')
  const frameW = f2(rules.line.frame / unit)
  const font = rules.font ? `'${rules.font.replace(/['"<>&]/g, '')}', ${FONT}` : FONT
  const bg = settings.background === 'white' ? `<rect id="바탕색" x="${box.x}" y="${box.y}" width="${f1(W)}" height="${f1(H)}" fill="${pal.paper}"/>` : ''
  const emptyNote = out.empty
    ? `<text x="${MAP_CX}" y="${f1(MAP_CY + MAP_R * 0.32)}" font-size="${ty.v('label', 22)}" text-anchor="middle" fill="${pal.ink}" fill-opacity="0.7" stroke="${pal.paper}" stroke-width="8" stroke-linejoin="round" paint-order="stroke">${esc(out.empty)}</text>`
    : ''
  const mm = (x: number) => f2(x * unit)

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${mm(W)}mm" height="${mm(H)}mm" viewBox="${box.x} ${box.y} ${f1(W)} ${f1(H)}" font-family="${esc(font)}">`,
    `<defs><clipPath id="${clipId}">${frameShape}</clipPath></defs>`,
    bg,
    `<g id="도판_${meta.number}_${esc(meta.title.replace(/[\s·()]+/g, '_'))}">`,
    nf ? '' : sq ? `<rect id="틀_바탕" x="${MAP_CX - hx}" y="${MAP_CY - hy}" width="${hx * 2}" height="${hy * 2}" fill="${pal.paper}"/>` : `<circle id="틀_바탕" cx="${MAP_CX}" cy="${MAP_CY}" r="${MAP_R}" fill="${pal.paper}"/>`,
    layers,
    nf ? '' : `<g clip-path="url(#${clipId})">${rangeMarkSvg(frame, pal)}</g>`,
    out.hideBase || nf ? '' : `<g id="대지" clip-path="url(#${clipId})">${siteSvg}</g>`,
    nf
      ? ''
      : sq
        ? `<rect id="틀" x="${MAP_CX - hx}" y="${MAP_CY - hy}" width="${hx * 2}" height="${hy * 2}" fill="none" stroke="${pal.ink}" stroke-opacity="0.45" stroke-width="${frameW}"/>`
        : `<circle id="틀" cx="${MAP_CX}" cy="${MAP_CY}" r="${MAP_R}" fill="none" stroke="${pal.ink}" stroke-opacity="0.45" stroke-width="${frameW}"/>`,
    emptyNote,
    nf || !rules.north ? '' : north,
    out.noScale || nf || !rules.scale ? '' : scale,
    legendSvg ? `<g id="범례">${legendSvg}</g>` : '',
    `</g></svg>`,
  ].join('')
}
