// 라이노 .3dm 예상 크기 (2026-12-18 다시 맞춤): to3dm.ts가 쓰는 것을 그대로 세어(메시 꼭짓점·면, 선 점, 물체, 사용자 글) 바이트로 바꾼다.
// 예전 어림(넓이·물체 수 × 상수)은 유스퀘어 600m 한 곳에 맞춘 것이라 항목마다 2~14배 틀렸고(인도·하천·교통섬·등고선은 작게, 지형은 크게),
// 범위가 넓어지면 서로 상쇄가 깨져 1km에서 실제의 절반쯤으로 나왔음.
// 무거운 것(땅에 얹는 면의 삼각형 나누기)은 모형 일꾼이 한 번 세어 모형에 붙여 두고(drapeCountsOf), 나머지는 화면에서 바로 셈(가벼움).
// to3dm.ts에서 그리는 방식을 바꾸면 여기도 같이 고칠 것 — tests/modelSize.test.ts가 가짜 대지로 예상과 실제를 비교함.

import { deckTris } from './bridgeMesh'
import { belowAtFn, deckZ, markZ, pieceZ, underRoadZ } from './bridges'
import { gridTris, onCorner } from './drape'
import { fenceMesh } from './fenceShape'
import { roadFaces } from './groundCover'
import { deckOpts, groundOpts, lightMesh, rimOf, THIN, type LightOpts } from './lightMesh'
import { TREE_SPLIT } from './modelQuality'
import { railTieTris, railTris, slabTris } from './railMesh'
import { gableGeometry, parapetGeometry } from './roofs'
import { barrierPosts, hatchStripes, lampBoxes, poleBoxes, ringMid, shelterBoxes, signalBoxes, signPanels } from './streetDetail'
import { dashesOf, offsetLine, type Poly, type SiteModel, type XY } from './siteModel'

/** 땅에 얹는 면 묶음마다 메시 하나씩 (꼭짓점·면 수, 테두리 옆면의 점·변 수) — 하천·공원·상판 위 조각처럼 물체마다 메시가 따로면 여럿 */
type DrapeCount = { v: number; f: number; rv: number; rf: number }
export type DrapeCounts = Record<DrapeKey, DrapeCount[]>

const DRAPE_KEYS = ['roads', 'overpass', 'walks', 'roadsOnDeck', 'walksOnDeck', 'parks', 'garages', 'banks', 'trails', 'rivers', 'hdPaths', 'zebra', 'crosswalks', 'marks', 'arrows', 'islands', 'hatch', 'yellowMarks', 'school', 'bumps', 'bumpStripes'] as const
type DrapeKey = (typeof DRAPE_KEYS)[number]

type ZFn = (x: number, y: number) => number
/** 메시 하나: 면마다 [높이, 나누는 잣대] */
type Drape = { polys: Poly[]; z: (p: Poly) => ZFn; o: LightOpts }

function fitCount(polys: Poly[], t: NonNullable<SiteModel['terrain']>): DrapeCount {
  const c = { v: 0, f: 0, rv: 0, rf: 0 }
  for (const p of polys) {
    const g = gridTris(p, t)
    c.v += g.pts.length
    c.f += g.tris.length / 3
  }
  return c
}

function drapeCount(d: Drape): DrapeCount {
  const c = { v: 0, f: 0, rv: 0, rf: 0 }
  for (const p of d.polys) {
    const t = lightMesh(p, d.z(p), d.o)
    c.v += t.pts.length
    c.f += t.tris.length / 3
    const rim = rimOf(t)
    c.rf += rim.length
    c.rv += new Set(rim.flat()).size
  }
  return c
}

/**
 * 땅에 얹는 면을 to3dm.ts와 같게(같은 높이·같은 잣대) 삼각형 나누기 해 센다 — 모형 일꾼에서 한 번.
 * 항목을 꺼도(filterModel) 도형은 그대로라 다시 셀 필요 없음.
 */
export function drapeCountsOf(m: SiteModel): DrapeCounts {
  const ground = groundOpts(m)
  const thin = groundOpts(m, THIN)
  const below = belowAtFn(m.samp.decks, m.zAt, m.samp.low)
  const on = (z: ZFn) => () => z
  const one = (polys: Poly[], z: (p: Poly) => ZFn, o: LightOpts): Drape[] => [{ polys, z, o }]
  const mark = (p: Poly) => markZ(m.samp.decks, p, m.roadAt, below, m.zAt)
  const piece = (p: Poly) => pieceZ(m.samp.decks, ringMid(p.outer), m.zAt)
  const safety = (k: string) => m.safety.filter((s) => s.kind === k).map((s) => s.poly)
  const water: ZFn = (x, y) => m.waterAt(x, y) ?? m.zAt(x, y)
  const face = roadFaces(m)
  const onDeck = (list: SiteModel['roadsOnDeck'], of = (q: SiteModel['roadsOnDeck'][number]): Poly[] => [q.poly]): Drape[] => list.map((q) => ({ polys: of(q), z: on((x, y) => deckZ(q.deck, x, y)), o: deckOpts(m) }))
  const fit = (polys: Poly[]): Drape | DrapeCount => (m.terrain ? fitCount(polys, m.terrain) : { polys, z: on(m.zAt), o: thin })
  const src: Record<DrapeKey, (Drape | DrapeCount)[]> = {
    roads: one(face.roads, on(m.zAt), ground),
    overpass: m.decks.filter((d) => d.kind === 'overpass').flatMap((d) => [...one(face.under(d), on(underRoadZ(d, m.zAt)), ground), ...one(face.skirt(d), on(m.zAt), ground)]),
    walks: one(m.walks, on(m.zAt), ground),
    roadsOnDeck: onDeck(m.roadsOnDeck, face.onDeck),
    walksOnDeck: onDeck(m.walksOnDeck),
    parks: m.parks.flatMap((a) => one(a.polys, on(m.zAt), ground)),
    garages: one(m.garages, on(m.zAt), ground),
    banks: m.banks.filter((a) => a.polys.length).map((a) => fit(a.polys)),
    trails: m.trails.length ? [fit(m.trails)] : [],
    rivers: m.rivers.flatMap((a) => one(a.polys, on(water), ground)),
    hdPaths: one(m.hdPaths, on(below), ground),
    zebra: one(m.zebra, on(below), thin),
    crosswalks: one(m.crosswalks, on(below), thin),
    marks: one(m.marks, mark, thin),
    arrows: one(m.arrows, mark, thin),
    islands: one(safety('island'), on(below), ground),
    hatch: one(m.hatch, piece, thin),
    yellowMarks: one(m.yellowMarks, piece, thin),
    school: one(safety('school'), on(below), ground),
    bumps: one(m.bumps, on(m.roadAt), thin),
    bumpStripes: one(m.bumps.flatMap((p) => hatchStripes(p)), on(m.roadAt), thin),
  }
  const out = {} as DrapeCounts
  for (const k of DRAPE_KEYS) out[k] = src[k].filter((d) => 'v' in d || d.polys.length).map((d) => ('v' in d ? d : drapeCount(d)))
  return out
}

type MeshKind = 'grid' | 'drape' | 'strip' | 'soup'

/** .3dm에 들어갈 것을 종류별로 센 값 */
export interface SizeCounts {
  /** 메시 꼭짓점: 지형 면(고른 격자) · 땅에 얹은 삼각형 면 · 띠·옆면·벽 · 따로 놓인 삼각형·상자(다리·철도·지붕·정류장…) */
  gridV: number
  drapeV: number
  stripV: number
  soupV: number
  /** 메시 면 (삼각형·사각형) / 그중 꼭짓점이 65,536개 넘는 큰 메시의 면 (번호가 커서 덜 줄어듦) */
  faces: number
  bigFaces: number
  /** 선(폴리라인) 점 (표고점 포함) */
  curveP: number
  /** 물체 (선·점·메시 — 건물 돌출·나무는 따로) */
  objs: number
  /** 사용자 글이 붙은 물체 */
  userObjs: number
  /** 건물 돌출 물체 / 그 바닥 고리 점 */
  extr: number
  extrP: number
  /** 나무 블록 놓기 */
  trees: number
}

const zero = (): SizeCounts => ({ gridV: 0, drapeV: 0, stripV: 0, soupV: 0, faces: 0, bigFaces: 0, curveP: 0, objs: 0, userObjs: 0, extr: 0, extrP: 0, trees: 0 })

/** 큰 메시: 꼭짓점 번호가 16비트를 넘음 */
const BIG_MESH = 65536

/** siteModel.densify 결과 점 수 (+ 닫힌 선이면 처음 점을 한 번 더 — to3dm draped) */
function densifyN(pts: XY[], step: number, closed: boolean): number {
  const n = pts.length
  if (!n) return 0
  const segs = closed ? n : n - 1
  let c = 0
  for (let i = 0; i < segs; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    c += 1 + Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)
  }
  return c + 1
}

/** streetDetail.densifyLine 결과 점 수 */
function densifyLineN(pts: XY[], step: number, closed: boolean): number {
  const n = pts.length
  if (!n) return 0
  const segs = closed ? n : n - 1
  let c = 0
  for (let i = 0; i < segs; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    c += Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step))
  }
  return c + 1
}

/** 메시 하나를 모으는 그릇 (종류별 꼭짓점 + 면) */
type Acc = { v: Record<MeshKind, number>; f: number }
const acc = (): Acc => ({ v: { grid: 0, drape: 0, strip: 0, soup: 0 }, f: 0 })

/**
 * to3dm.ts가 쓰는 것을 센다 (끈 항목은 filterModel이 비워 0). drape는 모형 일꾼이 세어 둔 값 (없으면 여기서 셈 — 시험).
 * 순서와 갈래는 to3dm.ts와 같게.
 */
export function sizeCountsOf(m: SiteModel, drape: DrapeCounts = m.drapeCounts ?? drapeCountsOf(m)): SizeCounts {
  const c = zero()
  const line = (n: number, user = false) => {
    if (n < 2) return
    c.curveP += n
    c.objs++
    if (user) c.userObjs++
  }
  /** 메시 물체 하나를 더함 (면이 없으면 to3dm도 안 씀) */
  const put = (a: Acc, user = false) => {
    if (!a.f) return
    const v = a.v.grid + a.v.drape + a.v.strip + a.v.soup
    c.gridV += a.v.grid
    c.drapeV += a.v.drape
    c.stripV += a.v.strip
    c.soupV += a.v.soup
    c.faces += a.f
    if (v >= BIG_MESH) c.bigFaces += a.f
    c.objs++
    if (user) c.userObjs++
  }
  /** 따로 놓인 삼각형 (9개 숫자 = 삼각형 하나) */
  const tris = (a: Acc, n: number) => {
    a.v.soup += n / 3
    a.f += n / 9
    return a
  }
  const soup = (n: number, user = false) => put(tris(acc(), n), user)
  const boxes = (a: Acc, k: number) => {
    a.v.soup += 8 * k
    a.f += 6 * k
    return a
  }
  /** 땅에 얹은 면 (세어 둔 것) */
  const draped = (a: Acc, d: DrapeCount | undefined) => {
    if (d) {
      a.v.drape += d.v
      a.f += d.f
    }
    return a
  }
  // 세어 둔 삼각형은 꺼지지 않은(비지 않은) 묶음만
  const on: Record<DrapeKey, boolean> = {
    roads: m.roads.length > 0,
    overpass: m.decks.some((d) => d.kind === 'overpass'),
    walks: m.walks.length > 0,
    roadsOnDeck: m.roadsOnDeck.length > 0,
    walksOnDeck: m.walksOnDeck.length > 0,
    parks: m.parks.length > 0,
    garages: m.garages.length > 0,
    banks: m.banks.length > 0,
    trails: m.trails.length > 0,
    rivers: m.rivers.length > 0,
    hdPaths: m.hdPaths.length > 0,
    zebra: m.zebra.length > 0,
    crosswalks: m.crosswalks.length > 0,
    marks: m.marks.length > 0,
    arrows: m.arrows.length > 0,
    islands: m.safety.some((s) => s.kind === 'island'),
    hatch: m.hatch.length > 0,
    yellowMarks: m.yellowMarks.length > 0,
    school: m.safety.some((s) => s.kind === 'school'),
    bumps: m.bumps.length > 0,
    bumpStripes: m.bumps.length > 0,
  }
  const meshes = (k: DrapeKey) => (on[k] ? drape[k] : [])
  /** 띠 (to3dm addRibbon): 점마다 꼭짓점 2개, 사이마다 사각형 */
  const ribbon = (a: Acc, pts: XY[], closed = false) => {
    const n = densifyLineN(pts, 2, closed)
    if (n < 2) return a
    a.v.strip += 2 * n
    a.f += n - 1
    return a
  }
  /** 옆면 (to3dm addSides) */
  const sides = (a: Acc, ring: XY[], closed = true) => {
    const n = densifyLineN(ring, 2, closed)
    a.v.strip += 2 * n
    a.f += Math.max(0, n - 1)
    return a
  }
  /** 올라온 면 (to3dm addRaised): 윗면 + 테두리 옆면 */
  const rim = (a: Acc, d: DrapeCount) => {
    a.v.strip += 2 * d.rv
    a.f += d.rf
    return draped(a, d)
  }
  const raised = (k: DrapeKey) => {
    for (const d of meshes(k)) put(rim(acc(), d))
  }

  // 정보 (원점 점) + 지형 면 (세 꼭짓점이 다 있는 삼각형만)
  c.objs++
  const t = m.terrain
  if (t) {
    const a = acc()
    const ok = (r: number, cc: number) => !Number.isNaN(t.z[r * t.cols + cc])
    for (let k = 0; k < t.z.length; k++) if (!Number.isNaN(t.z[k])) a.v.grid++
    for (let r = 0; r + 1 < t.rows; r++)
      for (let cc = 0; cc + 1 < t.cols; cc++) {
        const tl = ok(r, cc)
        const br = ok(r + 1, cc + 1)
        const cut = t.cut ? t.cut.skip[r * t.cols + cc] : 0
        if (tl && br) a.f += (ok(r + 1, cc) && !(cut & 1) ? 1 : 0) + (ok(r, cc + 1) && !(cut & 2) ? 1 : 0)
      }
    const g = m.siteGround
    // 같은 자리 꼭짓점은 하나로 (to3dm weldTris)
    const weld = (q: Acc, t2: number[], known: (x: number, y: number, z: number) => boolean = () => false) => {
      const seen = new Set<string>()
      for (let i = 0; i < t2.length; i += 3) if (!known(t2[i], t2[i + 1], t2[i + 2])) seen.add(`${Math.round(t2[i] * 1e4)},${Math.round(t2[i + 1] * 1e4)},${Math.round(t2[i + 2] * 1e4)}`)
      q.v.soup += seen.size
      q.f += t2.length / 9
      return q
    }
    if (t.cut)
      weld(a, t.cut.tris, (x, y, z) => {
        const i = onCorner(t, x, y)
        return i >= 0 && Math.abs(t.z[i] - z) < 1e-3
      })
    put(a)
    if (g?.flat) {
      for (const p of g.polys) {
        c.objs++
        c.userObjs++
        c.extr++
        c.extrP += p.outer.length + 1 + p.holes.reduce((s, h) => s + h.length + 1, 0)
      }
      put(weld(acc(), g.wall))
    } else if (g) put(weld(weld(acc(), g.top), g.side))
  }
  for (const ct of m.contours) line(ct.pts.length, true)

  // 건물 (to3dm.ts 건물 갈래)
  const roof = acc()
  const roofSite = acc()
  const par = acc()
  const parSite = acc()
  for (const b of m.buildings)
    for (const p of b.parts) {
      if (b.top === null) {
        line(p.outer.length + 1, true)
        continue
      }
      if (b.roof && b.roof.kind !== 'flat') {
        const g = gableGeometry(p, b.base, b.top, b.roof.kind, b.roof.kind === 'gable' ? m.dims.pitchGable : m.dims.pitchMetal)
        if (g) {
          soup(g.walls.length, true)
          tris(b.onSite ? roofSite : roof, g.roof.length)
          continue
        }
      }
      if (b.roof) tris(b.onSite ? parSite : par, parapetGeometry(p, b.top, m.dims.parapetH, m.dims.parapetW).length)
      c.extr++
      c.extrP += p.outer.length + 1 + p.holes.reduce((s, h) => s + h.length + 1, 0)
    }
  for (const a of [roof, par, roofSite, parSite]) put(a)
  if (m.design?.indices.length) {
    const a = acc()
    a.v.soup += m.design.positions.length / 3
    a.f += m.design.indices.length / 3
    put(a, true)
  }
  for (const s of m.envelope?.slabs ?? []) {
    const a = acc()
    a.v.soup += s.positions.length / 3
    a.f += s.indices.length / 3
    put(a, true)
  }

  // 수치지도 원본 선·점
  for (const ct of m.mapContours) line(ct.pts.length, true)
  c.objs += m.spots.length
  c.userObjs += m.spots.length
  c.curveP += m.spots.length
  for (const w of m.walls) {
    line(densifyN(w.pts, 4, false), true)
  }
  for (const w of m.wallFaces) {
    soup(w.tris.length, true)
    soup(w.cap.length, true)
    if (w.hole) soup(w.hole.length, true)
  }
  for (const cf of m.cutfill) line(densifyN(cf.pts, 4, false))
  for (const p of m.minor) line(densifyN(p.outer, 4, true))

  // 도로·필지·하천
  for (const d of meshes('roads')) put(draped(acc(), d))
  for (const d of meshes('overpass')) put(draped(acc(), d))
  raised('walks')
  for (const d of meshes('roadsOnDeck')) put(draped(acc(), d))
  raised('walksOnDeck')
  for (const r of m.roadCenters) line(densifyN(r.pts, 4, false))
  for (const p of m.parcels) for (const poly of p.polys) line(densifyN(poly.outer, 4, true), true)
  for (const d of meshes('parks')) put(draped(acc(), d))
  for (const a of m.parks) for (const poly of a.polys) line(densifyN(poly.outer, 4, true))
  for (const d of meshes('garages')) put(draped(acc(), d))
  for (const d of meshes('banks')) put(draped(acc(), d))
  for (const d of meshes('trails')) put(draped(acc(), d))
  for (const d of meshes('rivers')) put(draped(acc(), d))
  for (const a of m.rivers) for (const poly of a.polys) line(densifyN(poly.outer, 4, true))
  for (const d of m.decks) {
    const g = deckTris(d, m.zAt, deckOpts(m))
    soup(g.slab.length + g.piers.length, true)
    soup(g.rail.length, true)
  }
  for (const r of m.rails) {
    const g = railTris(r, m.dims)
    soup(g.bed.length, true)
    soup(g.steel.length, true)
    if (m.railTies) soup(railTieTris(r, m.dims).length, true)
  }
  for (const p of [...m.platforms, ...m.platformRoofs]) soup(slabTris(p.poly, p.bottom, p.top).length, true)
  for (const p of m.site) {
    line(m.siteGround?.flat ? p.outer.length + 1 : densifyN(p.outer, 4, true))
    for (const h of p.holes) line(m.siteGround?.flat ? h.length + 1 : densifyN(h, 4, true))
  }

  // 1:1,000·정밀도로지도 디테일
  raised('hdPaths')
  for (const d of meshes(m.zebra.length ? 'zebra' : 'crosswalks')) put(draped(acc(), d))
  for (const d of meshes('marks')) put(draped(acc(), d))
  for (const d of meshes('arrows')) put(draped(acc(), d))
  const islands = m.safety.filter((s) => s.kind === 'island')
  raised('islands')
  if (islands.length) {
    const a = acc()
    for (const s of islands) for (const r of [s.poly.outer, ...s.poly.holes]) ribbon(a, r, true)
    put(a)
  }
  {
    const a = acc()
    for (const d of meshes('hatch')) draped(a, d)
    for (const s of m.safety) if (s.kind === 'painted') ribbon(a, s.poly.outer, true)
    put(a)
  }
  for (const d of meshes('yellowMarks')) put(draped(acc(), d))
  for (const d of meshes('school')) put(draped(acc(), d))
  if (m.curbs.length) {
    const a = acc()
    for (const cb of m.curbs) {
      ribbon(a, cb)
      const n = densifyLineN(cb, 2, false)
      // 양옆 옆면 (띠 가장자리를 다시 2m로 — 점 수는 거의 같음)
      a.v.strip += 4 * n
      a.f += 2 * Math.max(0, n - 1)
    }
    put(a)
  }
  for (const color of ['white', 'yellow', 'blue'] as const) {
    const a = acc()
    for (const l of m.lanes) {
      if (l.color !== color) continue
      for (const ln of l.double ? [offsetLine(l.pts, m.dims.laneDouble / 2), offsetLine(l.pts, -m.dims.laneDouble / 2)] : [l.pts])
        for (const seg of l.dashed ? dashesOf(ln, m.dims.dashOn, m.dims.dashOff) : [ln]) ribbon(a, seg)
    }
    put(a)
  }
  for (const w of m.fences) {
    const g = fenceMesh(w, m.dims, () => 0)
    if (!g.q.length) continue
    const a = acc()
    a.v.strip += g.v.length / 3
    a.f += g.q.length / 4
    put(a)
  }
  if (m.trees.length) {
    // 블록 정의 (모양마다 수관·줄기 메시 — 작음) + 나무마다 블록 놓기
    const shapes = new Set(m.trees.map((tr) => tr.shape)).size
    const split = TREE_SPLIT[m.quality?.tree ?? 'normal']
    const f = 20 * 4 ** split + 12 * split
    c.soupV += shapes * 3 * f
    c.faces += shapes * f
    c.objs += shapes * 2
    c.trees += m.trees.length
  }
  for (const st of m.stops) {
    const bs = shelterBoxes(st.x, st.y, st.along, st.toRoad, m.dims)
    const glass = bs.filter((b) => b.part === 'glass').length
    put(boxes(acc(), bs.length - glass), true)
    put(boxes(acc(), glass), true)
    c.objs++
    c.userObjs++
  }
  if (m.lamps.length) put(boxes(acc(), m.lamps.reduce((s, l) => s + lampBoxes(l.x, l.y, l.toRoad, m.dims, l.both).length, 0)))
  if (m.poles.length) put(boxes(acc(), m.poles.reduce((s, p) => s + poleBoxes(p, m.dims).length, 0)))
  if (m.signals.length) put(boxes(acc(), m.signals.reduce((s, sg) => s + signalBoxes(sg, m.dims).length, 0)))
  if (m.signs.length) {
    const byColor = new Map<string, Acc>()
    for (const s of m.signs)
      for (const pan of signPanels(s)) {
        const a = byColor.get(pan.color) ?? acc()
        a.v.soup += pan.ring.length
        a.f += 2 * Math.max(0, pan.ring.length - 2)
        byColor.set(pan.color, a)
      }
    for (const a of byColor.values()) put(a)
  }
  if (m.barriers.length) {
    const a = acc()
    for (const b of m.barriers) {
      boxes(a, barrierPosts(b.pts, m.dims).length)
      sides(a, b.pts, false)
    }
    put(a)
  }
  if (m.bumps.length) {
    raised('bumps')
    for (const d of meshes('bumpStripes')) put(draped(acc(), d))
  }
  return c
}

/**
 * 바이트로 (2026-12-18): 광주 실제 자료 반경 0.3·0.5·1·2km에서 항목마다 따로 써 본 크기로 맞춘 값(항목마다 대개 ±10%)에 5% 넉넉히.
 * 메시는 라이노가 압축해 씀 — 같은 모양이 되풀이되는 상자·삼각형은 꼭짓점이 싸고, 꼭짓점이 65,536개 넘는 큰 메시는
 * 면의 꼭짓점 번호가 커서 덜 줄어듦 (지형 면: 4만 칸 칸당 38B → 9만 칸 칸당 52B).
 * 재질을 넣으면(재질 없음 말고) 메시마다 UV가 붙어 꼭짓점마다 조금 더. 무늬 이미지·항공사진은 따로 (화면에 '+ 약 1MB'로).
 */
export const SIZE_BYTES = {
  gridV: 15.5,
  drapeV: 26.5,
  stripV: 26.5,
  soupV: 7.3,
  /** 면 하나 + 큰 메시면 더 */
  face: 12.4,
  bigFace: 7.9,
  curveP: 33,
  obj: 218,
  userObj: 310,
  /** 건물 돌출 하나 (물체·사용자 글 몫 말고) + 바닥 고리 점마다 */
  extr: 502,
  extrP: 34,
  /** 나무 블록 놓기 하나 (이름·사용자 글 4개 포함) */
  tree: 910,
  uvV: 5,
  /** 파일 머리 (레이어·재질·문서 정보) */
  head: 40_000,
}

export function bytesOf(c: SizeCounts, withMaterials: boolean): number {
  const B = SIZE_BYTES
  const meshV = c.gridV + c.drapeV + c.stripV + c.soupV
  return (
    B.head +
    c.gridV * B.gridV +
    c.drapeV * B.drapeV +
    c.stripV * B.stripV +
    c.soupV * B.soupV +
    c.faces * B.face +
    c.bigFaces * B.bigFace +
    c.curveP * B.curveP +
    c.objs * B.obj +
    c.userObjs * B.userObj +
    c.extr * (B.obj + B.userObj + B.extr) +
    c.extrP * B.extrP +
    c.trees * B.tree +
    (withMaterials ? meshV * B.uvV : 0)
  )
}
