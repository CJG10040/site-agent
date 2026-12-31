// 분석에서 매스까지 (2026-12-31 사용자 결정 — 4컷 작은 판): 법규 한계 → 해와 바람 → 소음과 동선 → 출발 매스(또는 보는 설계안).
// 셈은 src/law/massSteps.ts. 컷마다 '왜 덜어 냈는지'를 자료의 수치로 적고, 비우는 까닭(바람·길·걷는 길)을 바닥에 그림.

import { sunAt } from '../lib/sun'
import type { XY } from '../lib/network'
import { toXY } from '../lib/xy'
import { bcrOf, envelopeOf, farOf, simplifiedSlabs } from '../law/envelopeData'
import type { EnvEdge } from '../law/envelope'
import { massSteps, type MassState } from '../law/massSteps'
import { loadOrdinances } from '../law/ordinances'
import { DIR16, prevailing } from '../sources/wind'
import { esc, textWidth, type PanelOutput } from './compose'
import type { DiagramData } from './data'
import { MAP_CX, MAP_CY } from './frame'
import { projOf, siteRingsXY } from './move'
import { mix } from './palette'
import type { PanelDef } from './panels'
import { camOf, frameRing, projector, to3d } from './view3d'

export const MASSING_ID = 'massing'

const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d })
const empty = (msg: string): PanelOutput => ({ layers: [], legend: [], summary: [], caption: '', empty: msg })
const farOfSite = (d: DiagramData) => Math.max(0, ...siteRingsXY(d).flat().map(([x, y]) => Math.hypot(x, y)))
const midOf = (e: EnvEdge): XY => [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** 소음 쪽으로 볼 길의 너비(m) */
const LOUD = 12

/** 폭 안에 들어가게 낱말에서 줄을 나눔 */
function wrap(text: string, width: number, fs: number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.split(' ')) {
    const t = line ? `${line} ${w}` : w
    if (line && textWidth(t, fs) > width) {
      out.push(line)
      line = w
    } else line = t
  }
  return line ? [...out, line] : out
}

/** 걷는 길의 두 끝: 가장 가까운 역(없으면 정류장) 쪽 경계 → 그 맞은편 길 쪽 */
export function passOf(d: DiagramData, edges: EnvEdge[], site: XY[][]): { ends: [XY, XY]; from: string; to: string } | null {
  const p = projOf(d)
  const near = (list: { lon: number; lat: number; name: string }[], max: number) =>
    list
      .map((s) => ({ name: s.name, xy: toXY(p, [s.lon, s.lat]) }))
      .map((s) => ({ ...s, d: Math.hypot(...s.xy) }))
      .filter((s) => s.d <= max)
      .sort((a, b) => a.d - b.d)[0]
  const src = near(d.stations, 1000) ?? near(d.stops, 500)
  const road = edges.filter((e) => e.kind === 'road').sort((a, b) => dist(b.a, b.b) - dist(a.a, a.b))
  if (!src && road.length < 2) return null
  // 경계 위에서 출발점과 가장 가까운 곳
  let a: XY = road[0] ? midOf(road[0]) : [0, 0]
  if (src) {
    let best = Infinity
    for (const e of edges) {
      const L = Math.max(1, Math.ceil(dist(e.a, e.b) / 2))
      for (let k = 0; k <= L; k++) {
        const q: XY = [e.a[0] + ((e.b[0] - e.a[0]) * k) / L, e.a[1] + ((e.b[1] - e.a[1]) * k) / L]
        const dd = dist(q, src.xy)
        if (dd < best) {
          best = dd
          a = q
        }
      }
    }
  }
  // 비스듬히 자르면 쓸 수 없는 자투리가 남으므로 대지의 두 축(가장 긴 변과 그 직각) 가운데 출발점에서 안쪽을 더 보는 쪽으로 곧게,
  // 모서리에 붙지 않게 대지 폭의 가운데 40% 안으로
  const long = [...edges].sort((x, y) => dist(y.a, y.b) - dist(x.a, x.b))[0]
  if (!long) return null
  const L = dist(long.a, long.b)
  const e1: XY = [(long.b[0] - long.a[0]) / L, (long.b[1] - long.a[1]) / L]
  const e2: XY = [-e1[1], e1[0]]
  const dot = (p1: XY, u: XY) => p1[0] * u[0] + p1[1] * u[1]
  const pts = site.flat()
  const span = (u: XY) => [Math.min(...pts.map((q) => dot(q, u))), Math.max(...pts.map((q) => dot(q, u)))]
  // 출발점이 어느 쪽 끝에 더 붙어 있는지 (끝까지 거리 ÷ 그 축의 길이)
  const near1 = (u: XY) => {
    const [lo, hi] = span(u)
    return Math.min(dot(a, u) - lo, hi - dot(a, u)) / (hi - lo || 1)
  }
  const [u, v] = near1(e1) < near1(e2) - 0.02 ? [e1, e2] : [e2, e1]
  const [lo, hi] = span(v)
  const at = Math.max(lo + (hi - lo) * 0.3, Math.min(hi - (hi - lo) * 0.3, dot(a, v)))
  // 그 줄이 대지 경계와 만나는 두 끝
  const cross: { q: XY; t: number; e: EnvEdge }[] = []
  for (const e of edges) {
    const pa = dot(e.a, v) - at
    const pb = dot(e.b, v) - at
    if (pa === pb || pa * pb > 0) continue
    const k = pa / (pa - pb)
    const q: XY = [e.a[0] + (e.b[0] - e.a[0]) * k, e.a[1] + (e.b[1] - e.a[1]) * k]
    cross.push({ q, t: dot(q, u), e })
  }
  if (cross.length < 2) return null
  cross.sort((x, y) => x.t - y.t)
  const [one, two] = [cross[0], cross[cross.length - 1]]
  const [st, to] = dist(one.q, a) <= dist(two.q, a) ? [one, two] : [two, one]
  const w = to.e.kind === 'road' ? to.e.roadWidth : null
  return { ends: [st.q, to.q], from: src ? src.name.replace(/\s.*$/, '') : '길', to: to.e.kind === 'road' ? (w ? `맞은편 폭 ${fmt(w)}m 길` : '맞은편 길') : '맞은편 경계' }
}

export const MASSING_PANEL: PanelDef = {
  id: MASSING_ID,
  title: '분석에서 매스까지',
  group: '종합',
  needs: "대지 경계가 있으면 그립니다. ④에서 '기후·바람'과 '대중교통'을 모으면 바람길과 걷는 길까지 나옵니다.",
  frameR: (d) => Math.min(d.R, Math.max(45, Math.ceil((farOfSite(d) * 1.2 + 15) / 5) * 5)),
  render: async (c): Promise<PanelOutput> => {
    const law = c.law
    if (!law) return empty('법규 자료를 받지 못했습니다')
    const { result: r, zones, region, siteArea: area0 } = envelopeOf(c.d, law, await loadOrdinances())
    if (!r) return empty('대지 경계가 없습니다')
    const siteArea = area0 || r.siteArea
    const site = siteRingsXY(c.d)
    const floorH = law.env.floorH ?? 3.5
    const bcr = bcrOf(region, zones)
    const far = farOf(region, zones)

    // ── 자료에서 읽은 까닭
    const [lon, lat] = c.d.center
    const sun = sunAt(lon, lat, 'winter', 12, new Date().getFullYear())
    const windT = c.d.wind?.tables[2]?.hours ? c.d.wind.tables[2] : null
    const pv = windT ? prevailing(windT) : null
    const loud = Math.max(0, ...r.edges.map((e) => (e.kind === 'road' ? e.roadWidth ?? 0 : 0)))
    const noiseE = loud >= LOUD ? r.edges.filter((e) => e.kind === 'road' && e.roadWidth === loud) : []
    const pass = passOf(c.d, r.edges, site)
    const m = massSteps({ env: r, site, siteArea, floorH, bcrPct: bcr, farPct: far, winterAlt: sun.altitude, windFrom: pv ? pv.dir * 22.5 : null, noiseEdges: noiseE.map((e) => [e.a, e.b]), pass: pass?.ends ?? null })
    if (!m) return empty('띄울 거리를 빼고 나면 지을 수 있는 곳이 없습니다 — ⑪에서 띄울 거리를 확인하세요')

    // ── 바닥 그림
    const { pal, f } = c
    const X = (q: XY) => `${(MAP_CX + q[0] * f.s).toFixed(1)} ${(MAP_CY - q[1] * f.s).toFixed(1)}`
    const roadC = mix(pal.paper, pal.ink, pal.dark ? 0.2 : 0.1)
    // 틀에 걸치는 길만 (컷이 넷이라 반경 밖 길까지 넣으면 큰 대지에서 그림이 10MB를 넘음)
    const proj = projOf(c.d)
    const inFrame = (geom: DiagramData['roads'][number]['geom'], w: number) => {
      const pts = (geom.type === 'LineString' ? geom.coordinates : geom.coordinates.flat()).map((q) => toXY(proj, q))
      const xs = pts.map((q) => q[0])
      const ys = pts.map((q) => q[1])
      return Math.max(Math.min(...xs), -Math.max(...xs), Math.min(...ys), -Math.max(...ys)) <= f.R + w
    }
    const roads = c.d.roads.filter((rd) => inFrame(rd.geom, (rd.width ?? 4) / 2)).map((rd) => `<path d="${f.path(rd.geom)}" fill="none" stroke="${roadC}" stroke-width="${(Math.max(2, rd.width ?? 4) * f.s).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`).join('')
    const windC = pal.single ? pal.seq[3] : pal.div[0]
    const loudC = pal.single ? pal.seq[4] : pal.div[4]
    const line = (a: XY, b: XY, color: string, w: number, dash = '') => `<path d="M${X(a)}L${X(b)}" fill="none" stroke="${color}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/>`
    /** a → b 화살표 */
    const arrow = (a: XY, b: XY, color: string, w = 7) => {
      const L = dist(a, b) || 1
      const u: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
      const s = Math.min(L * 0.4, 26 / f.s)
      const back: XY = [b[0] - u[0] * s, b[1] - u[1] * s]
      const side = (t: number): XY => [back[0] - u[1] * t, back[1] + u[0] * t]
      return line(a, back, color, w) + `<path d="M${X(b)}L${X(side(s * 0.5))}L${X(side(-s * 0.5))}Z" fill="${color}"/>`
    }
    const reach = farOfSite(c.d)
    const windArrows = () => {
      if (!pv || !m.did.wind) return ''
      const u: XY = [Math.sin((pv.dir * 22.5 * Math.PI) / 180), Math.cos((pv.dir * 22.5 * Math.PI) / 180)]
      // 실제로 비운 자리(대지 한가운데)를 지나게
      const at = (t: number): XY => [m.mid[0] + u[0] * t, m.mid[1] + u[1] * t]
      const out = reach * 1.2 + 12
      return line(at(out), at(-out), windC, Math.max(3, 5), '10 9') + arrow(at(out), at(reach * 0.75), windC) + arrow(at(-reach * 0.75), at(-out), windC)
    }
    const passLine = () => {
      if (!pass || !m.did.pass) return ''
      const [a, b] = pass.ends
      const L = dist(a, b) || 1
      const u: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
      const e = Math.max(8, reach * 0.15)
      return arrow([a[0] - u[0] * e, a[1] - u[1] * e], [b[0] + u[0] * e, b[1] + u[1] * e], pal.ink, 5)
    }
    const loudLines = m.did.noise ? noiseE.map((e) => line(e.a, e.b, loudC, 9)).join('') : ''

    // ── 컷 네 개
    const sc = c.d.scenario
    const pct = (s: MassState) => `건폐율 ${fmt((s.footprint / siteArea) * 100)}% · 용적률 ${fmt((s.gfa / siteArea) * 100)}%`
    const [s1, s2, s3, s4] = m.steps
    const w1 = fmt(m.width, 1)
    const none = '이 대지에서는 덜어 낸 것이 없음'
    const why2 = [
      m.did.sun ? `동지 정오 해 높이 ${fmt(sun.altitude)}° → 남쪽을 ${m.southFloors}층으로 낮춤` : '',
      m.did.wind && pv ? `여름 ${DIR16[pv.dir]}풍 ${fmt(pv.share * 100)}% → 폭 ${w1}m 바람길` : '',
    ].filter(Boolean)
    const why3 = [
      m.did.noise ? `폭 ${fmt(loud)}m 길의 차 소리 → ${w1}m 물러남` : '',
      m.did.pass && pass ? `${pass.from} ↔ ${pass.to} → 폭 ${w1}m 길을 냄` : '',
    ].filter(Boolean)
    const limit = [bcr !== undefined ? `건폐율 ${bcr}%` : '', far !== undefined ? `용적률 ${far}%` : ''].filter(Boolean).join('·')
    const over = [m.overBcr ? '건폐율' : '', m.overFar ? '용적률' : ''].filter(Boolean).join('·')
    const how = m.fit === 'open' && m.finalWidth > m.width ? `비운 곳을 폭 ${fmt(m.finalWidth, 1)}m로 넓혀 ` : m.fit === 'edge' && m.finalWidth > 0 ? `가장자리를 ${fmt(m.finalWidth, 1)}m 물려 ` : ''
    const why4 = !limit ? '용도지역을 몰라 건폐율·용적률 상한에 맞추지 못함' : over ? `${how}줄여도 ${over}이 상한(${limit})을 넘음 — 매스를 더 덜어야 함` : `${how}상한(${limit}) 안으로 맞춤`
    const cuts: { title: string; num: string; why: string[]; ground: string; state: MassState | null }[] = [
      { title: '법규 한계', num: `가장 높은 곳 ${s1.floors}층 · ${pct(s1)}`, why: ['띄울 거리·정북 일조·높이만 지킨 가장 큰 덩어리'], ground: '', state: s1 },
      { title: '해와 바람', num: pct(s2), why: why2.length ? why2 : [none], ground: windArrows(), state: s2 },
      { title: '소음과 동선', num: pct(s3), why: why3.length ? why3 : [none], ground: loudLines + passLine(), state: s3 },
      sc
        ? { title: `내 설계안 — ${sc.name}`, num: `가장 높은 곳 약 ${fmt(sc.maxHeight, 1)}m · 위에서 본 넓이 대지의 ${fmt((sc.footprint / siteArea) * 100)}%`, why: ['앞의 세 컷이 비운 자리와 견주어 보기'], ground: windArrows() + loudLines + passLine(), state: null }
        : { title: '출발 매스', num: `${s4.floors}층 · ${pct(s4)}`, why: [why4], ground: windArrows() + loudLines + passLine(), state: s4 },
    ]
    const others = c.d.buildings.filter((b) => b.src !== 'design')
    const sitePath = `<path d="${f.path(c.d.boundary, false)}" fill="${pal.accent}" fill-opacity="0.08" stroke="${pal.accent}" stroke-width="3"/>`
    // 높은 덩어리가 제목까지 올라가면 그만큼 줄임 (판 앞 모서리는 늘 같은 자리)
    const pr = projector(camOf(c.st), f)
    const tall = Math.max(s1.floors * floorH, sc?.maxHeight ?? 0)
    const topY = Math.min(...site.flat().map((q) => pr.P(MAP_CX + q[0] * f.s, MAP_CY - q[1] * f.s, tall)[1]))
    const foot = Math.max(...frameRing(f).map(([px, py]) => pr.P(px, py)[1])) + 12
    const K = Math.min(0.5, 395 / Math.max(1, foot - topY))
    let svg = ''
    let north = ''
    let note = ''
    cuts.forEach((cut, i) => {
      const x = (i % 2) * 500
      const y = Math.floor(i / 2) * 500
      const flat: PanelOutput = { layers: [{ id: '도로', svg: roads }], legend: [], summary: [], caption: '' }
      const out = to3d(flat, { d: { buildings: others, scenario: cut.state ? null : sc }, f, pal, st: c.st, ty: c.ty }, sitePath + cut.ground, `massing-${i}`, cut.state ? { stack: { slabs: simplifiedSlabs({ ...r, slabs: cut.state.slabs }), note: '' } } : {})
      if (!i) note = out.caption
      const at = `translate(${(x + 250 - 500 * K).toFixed(1)} ${(y + 446 - foot * K).toFixed(1)}) scale(${K.toFixed(4)})`
      // 방위표는 첫 컷에만 (패널 규칙에서 끌 수 있게 따로 둠)
      if (!i) north = `<g transform="translate(0 0) scale(0.5)">${out.layers.find((l) => l.id === '3D_방위')?.svg ?? ''}</g>`
      const body = out.layers.filter((l) => l.id !== '3D_방위').map((l) => l.svg).join('')
      svg += `<g id="컷_${i + 1}"><clipPath id="massing-cut-${i}"><rect x="${x}" y="${y}" width="500" height="500"/></clipPath><g clip-path="url(#massing-cut-${i})"><g transform="${at}">${body}</g></g>`
      const fsT = c.ty.v('label', 17)
      const fsN = c.ty.v('note', 12.5)
      const say = (t: string, yy: number, fs: string | number, color: string, weight = 400) => `<text x="${x + 16}" y="${yy.toFixed(1)}" font-size="${fs}" font-weight="${weight}" fill="${color}" stroke="${pal.paper}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">${t}</text>`
      const top = y + Math.max(24, Number(fsT) * 1.15)
      svg += say(`<tspan fill="${pal.accent}">${i + 1}</tspan>  ${esc(cut.title)}`, top, fsT, pal.ink, 600)
      svg += say(esc(cut.num), top + Number(fsN) * 1.55, fsN, pal.subtle)
      const lines = cut.why.flatMap((t) => wrap(t, 466, Number(fsN)))
      lines.slice(0, 3).forEach((t, k) => {
        svg += say(esc(t), y + 494 - (Math.min(3, lines.length) - 1 - k) * Number(fsN) * 1.4, fsN, pal.ink)
      })
      svg += '</g>'
    })

    const summary = cuts.map((cut, i) => `${i + 1} ${cut.title}: ${cut.why.join(' / ')} (${cut.num})`)
    if (sc) summary.push(`셈으로 만든 출발 매스: ${s4.floors}층 · ${pct(s4)} — 보는 안을 '현황'으로 바꾸면 그림으로`)
    const lost = s1.gfa ? Math.round((1 - s4.gfa / s1.gfa) * 100) : 0
    summary.push(`법규 한계 덩어리에서 연면적 ${lost}%를 덜어 약 ${fmt(s4.gfa)}㎡${far !== undefined ? ` (용적률 상한 연면적의 ${fmt((s4.gfa / ((siteArea * far) / 100)) * 100)}%)` : ''}`)
    const no = [...m.skipped, ...(pv ? [] : ["바람길 — ④에서 '기후·바람'을 모으면 나옴"]), ...(noiseE.length ? [] : [`소음 — 대지에 닿은 폭 ${LOUD}m 이상 길이 없음`]), ...(pass ? [] : ["가로지르는 길 — ④에서 '대중교통'을 모으거나 길이 두 곳 넘게 닿으면 나옴"])]
    if (no.length) summary.push(`넣지 않은 것: ${no.join(' · ')}`)
    summary.push(`가정: 비우는 폭은 대지 크기에 맞춤(${w1}m) · 층고 ${fmt(floorH, 1)}m${law.plan.use ? '' : ' · 주용도를 고르지 않음'}`)

    return {
      layers: [{ id: '매스_네_컷', svg, noClip: true }, { id: '3D_방위', svg: north, noClip: true }],
      legend: [
        { color: mix(pal.paper, pal.accent, 0.45), label: sc ? '덜어 내는 덩어리 · 설계안' : '덜어 내는 덩어리' },
        ...(m.did.wind ? [{ color: windC, label: '여름 바람길' }] : []),
        ...(m.did.noise ? [{ color: loudC, label: '차 소리가 큰 길 쪽' }] : []),
        ...(m.did.pass ? [{ color: pal.ink, label: '가로질러 걷는 길' }] : []),
      ],
      legendTitle: '분석이 덜어 낸 자리',
      summary,
      caption: `설계 제안이 아니라 분석을 규칙대로 옮긴 출발점 · 1 = 건축 가능 영역(참고용, 법적 판정이 아님) · 비우는 폭은 대지 넓이의 제곱근 × 8%(3~15m)로 가정 · 소음은 길 폭으로, 바람은 관측소의 가장 잦은 방향으로 어림${note ? ` · ${note.replace(/ · (?= ·|$)/g, '').replace(/ ·\s+·/g, ' ·')}` : ''}`,
      noFrame: true,
      hideBase: true,
    }
  },
}
