// 15-A 작업대 3D 미리보기: 대지 모형(SiteModel)을 three.js 장면 자료로. 라이노 파일과 같은 자료·같은 어림(나무 높이·쉘터 크기 등)을 쓴다.
// 2026-12-12 화면 멈춤 줄이기: 이 파일은 일꾼(siteModel.worker.ts)에서 돈다 — 삼각형·법선·나무 배치를 숫자 배열(PreviewSpec)로 만들어 넘기고,
// 화면은 previewMesh.ts의 sceneFromSpec으로 그 배열을 그대로 three.js 물체로 놓기만 한다 (예전 buildPreview와 같은 장면).
// 좌표: x 동쪽, y 북쪽, z 위 (m) — 카메라 up을 z로.

import { ownGroundZ } from './samplers'
import * as THREE from 'three'
import { deckOpts, groundOpts, lightMesh, rimOf, SINK, THIN, type LightOpts } from './lightMesh'
import { dashesOf, densify, offsetLine, triangulate, type Poly, type SiteModel, type XY } from './siteModel'
import { gableGeometry, parapetGeometry } from './roofs'
import { SHAPE_LABEL, treeShapeTris, type TreeShape } from './trees'
import { belowAtFn, deckZ, lineZ, markZ, pieceZ, railZ, underRoadZ } from './bridges'
import { TREE_SPLIT } from './modelQuality'
import { gridNormals, slopeNormal, soften } from './softNormals'
import { deckTris } from './bridgeMesh'
import { BANK_LIFT, gridTris } from './drape'
import { fenceMesh, fenceSort, type FenceSort } from './fenceShape'
import { roadFaces } from './groundCover'
import { railTieTris, railTris, slabTris } from './railMesh'
import type { PreviewItem, PreviewMat, PreviewSpec } from './previewMesh'

/** 담장·철책 종류별 색 (fenceShape.ts) */
const FENCE_COLOR: Record<FenceSort, string> = {
  wall: '#b9b1a5',
  panel: '#a3abae',
  iron: '#d5d8da',
  guard: '#d5d8da',
  wood: '#94714f',
  rail: '#c9ccd0',
  block: '#bdbab3',
  noise: '#93a5ab',
  gate: '#a79f93',
}
const TREE_COLOR: Record<TreeShape, string> = { cone: '#5c8c4c', broad: '#6f9d5a', round: '#82ad66' }
import { barrierPosts, barrierRail, boxMesh, densifyLine, hatchStripes, lampBoxes, poleBoxes, ribbon, ringMid, ringParts, shelterBoxes, signalBoxes, signPanels, type Box, type SignColor } from './streetDetail'

const COLORS = {
  terrain: '#ddd3c1',
  siteGround: '#ecdcb8',
  siteWall: '#b9b1a3',
  bldg: '#f1efea',
  bldgSite: '#e7a3a0',
  bldgUnknown: '#cfccc6',
  road: '#a3a19c',
  walk: '#cfc6b3',
  crosswalk: '#f6f6f4',
  mark: '#f3f3f1',
  hdPath: '#d3c6ae',
  park: '#93bd7f',
  garage: '#3b3b3e',
  river: '#82b4d8',
  bank: '#a9c98f',
  /** 고수부지 잔디 · 제방 비탈 · 천변 산책로 · 옹벽 */
  berm: '#b7d197',
  levee: '#8fb274',
  trail: '#d9cfbd',
  wallFace: '#a8a39a',
  stone: '#8f8a80',
  coping: '#c6c2b8',
  // 상판 옆·밑면과 교각은 도로보다 어둡게 (2026-12-03 — 동운고가처럼 겹친 고가가 땅 위 도로와 한 색이라 구분이 어려웠음), 난간은 밝게
  deck: '#8f8b84',
  rail: '#e4e1da',
  /** 다리·고가 위 도로 면 — 땅 위 도로보다 조금 밝게 (위에서 볼 때 고가가 땅 도로와 한 면으로 보이지 않게) */
  /** 다리·고가 위 아스팔트도 땅 위와 같은 색 (2026-12-23 — 밝게 두면 다리 끝에 비스듬한 색 경계가 졌음) */
  deckRoad: '#a3a19c',
  contour: '#a9865c',
  wall: '#6f6a64',
  curb: '#808080',
  site: '#d63a2f',
  laneWhite: '#ffffff',
  laneYellow: '#e8b923',
  laneBlue: '#3e6fd8',
  tree: '#6f9d5a',
  trunk: '#7d6248',
  stop: '#4b5563',
  glass: '#a9cbe0',
  lamp: '#7d7d7d',
  lampHead: '#ece6cf',
  island: '#cfcac0',
  hatch: '#e8b923',
  /** 적색 포장: 검은 아스팔트 위 붉은 칠 — 항공사진에서 잰 붉은 기(옆 아스팔트의 1.4~1.9배)에 맞춤 (2026-12-23) */
  school: '#8a5049',
  pole: '#8d8f91',
  signal: '#262626',
  barrier: '#c9ccd0',
  bump: '#e8b923',
  ballast: '#9c968c',
  railSteel: '#55585d',
  railTie: '#b4afa6',
  platform: '#d2ccc0',
  platformRoof: '#7f8790',
}
/** 양면 (THREE.DoubleSide) */
const DOUBLE = THREE.DoubleSide

const SIGN_HEX: Record<SignColor, string> = { red: '#c8322a', yellow: '#f2c230', white: '#f4f4f2', blue: '#2a5bb0' }

/** 그림자를 드리우는 면 이름 */
const CASTS = /건물|층수 모름|지붕|파라펫|다리·고가|교각|난간|정류장 쉘터|승강장/

/** 미리보기 장면 자료: 물체마다 삼각형(위치·법선)·선·나무 배치를 숫자 배열로 (일꾼에서 만들어 화면으로 옮김 — 배열은 넘겨줌) */
export function previewSpec(m: SiteModel): PreviewSpec {
  const items: PreviewItem[] = []
  let triangles = 0
  /** 위치 배열의 면 법선 (three.js computeVertexNormals 그대로 — 예전에 화면에서 하던 계산) */
  const normalsOf = (position: Float32Array): Float32Array => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(position, 3))
    g.computeVertexNormals()
    return g.getAttribute('normal').array as Float32Array
  }
  const addMesh = (positions: number[], color: string, extra: PreviewMat = {}, name = '', soft?: ArrayLike<number>, stone?: number[]) => {
    if (!positions.length) return
    const position = new Float32Array(positions)
    const normal = normalsOf(position)
    if (soft) soften(normal, soft)
    // 그림자 (2026-12-03): 모든 면이 받고, 서 있는 것(건물·지붕·다리·고가·교각·난간)만 드리움 — 그림자가 없으면 고가가 땅 위 도로와 한 덩어리로 보였음
    items.push({ kind: 'mesh', name, color, mat: extra, position, normal, cast: CASTS.test(name), receive: true, ...(stone ? { stone: new Float32Array(stone) } : {}) })
    triangles += positions.length / 9
  }
  const addLines = (segs: number[], color: string, name = '') => {
    if (!segs.length) return
    items.push({ kind: 'lines', name, color, position: new Float32Array(segs) })
  }
  /** 얹는 높이 (구간마다 바꿈: 땅 zAt / 도로 roadAt / 물 waterAt / 상판) */
  let Z: (x: number, y: number) => number = m.zAt
  const z = (x: number, y: number) => Z(x, y)
  /** 선 → 선분 쌍 (지형에 얹음) */
  const drapedSegs = (pts: XY[], lift: number, out: number[], closed = false) => {
    const d = densify(pts, 4, closed)
    if (closed && d.length) d.push(d[0])
    for (let i = 0; i + 1 < d.length; i++) out.push(d[i][0], d[i][1], z(d[i][0], d[i][1]) + lift, d[i + 1][0], d[i + 1][1], z(d[i + 1][0], d[i + 1][1]) + lift)
  }
  /** 면 → 지형에 얹은 삼각형 */
  const ground = groundOpts(m)
  const thin = groundOpts(m, THIN)
  const drapedPolys = (polys: Poly[], lift: number, o: LightOpts, out: number[], soft?: number[]) => {
    for (const p of polys) {
      const { pts, zs, tris } = lightMesh(p, z, o)
      for (const k of tris) out.push(pts[k][0], pts[k][1], zs[k] + lift)
      if (soft) pushSoft(soft, pts, tris)
    }
  }
  /** 꼭짓점마다 땅의 기울기 방향 (softNormals.ts) — 삼각형 꼭짓점 순서대로 */
  const gap = m.samp.ground?.g.cell ?? 10
  const pushSoft = (soft: number[], pts: XY[], tris: number[]) => {
    const n = pts.map(([x, y]) => slopeNormal(z, x, y, gap))
    for (const k of tris) soft.push(n[k][0], n[k][1], n[k][2])
  }

  // ── 지형 면
  const t = m.terrain
  const sgd = m.siteGround
  if (t) {
    const pos: number[] = []
    const soft: number[] = []
    const nor = gridNormals(t)
    const dir = (r: number, c: number) => {
      const i = (r * t.cols + c) * 3
      soft.push(nor[i], nor[i + 1], nor[i + 2])
    }
    const at = (r: number, c: number): [number, number, number] | null => {
      const v = t.z[r * t.cols + c]
      return Number.isNaN(v) ? null : [t.x0 + c * t.cell, t.y0 - r * t.cell, v]
    }
    for (let r = 0; r + 1 < t.rows; r++)
      for (let c = 0; c + 1 < t.cols; c++) {
        const tl = at(r, c)
        const tr = at(r, c + 1)
        const bl = at(r + 1, c)
        const br = at(r + 1, c + 1)
        // 대지 자리는 따로 (siteGround.ts)
        const cut = t.cut ? t.cut.skip[r * t.cols + c] : 0
        if (tl && bl && br && !(cut & 1)) {
          pos.push(...tl, ...bl, ...br)
          dir(r, c)
          dir(r + 1, c)
          dir(r + 1, c + 1)
        }
        if (tl && br && tr && !(cut & 2)) {
          pos.push(...tl, ...br, ...tr)
          dir(r, c)
          dir(r + 1, c + 1)
          dir(r, c + 1)
        }
      }
    if (t.cut) {
      for (const v of t.cut.tris) pos.push(v)
      for (let i = 0; i < t.cut.tris.length; i += 3) soft.push(...slopeNormal(z, t.cut.tris[i], t.cut.tris[i + 1], gap))
    }
    addMesh(pos, COLORS.terrain, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }, '지형 면', soft)
    if (sgd) {
      addMesh([...sgd.top, ...sgd.side], COLORS.siteGround, { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }, '대지 땅')
      addMesh(sgd.wall, COLORS.siteWall, { side: DOUBLE }, '대지 둘레 벽')
    }
  }

  // ── 얹은 면들
  const layer = (polys: Poly[], color: string, lift: number, name: string, o = ground) => {
    const out: number[] = []
    const soft: number[] = []
    drapedPolys(polys, lift, o, out, soft)
    addMesh(out, color, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, name, soft)
  }
  layer(m.parks.flatMap((a) => a.polys), COLORS.park, 0.05, '공원·녹지')
  // 지하주차장 출입구: 경사로 자리를 어두운 면으로 (땅은 매끈하게 — 2026-12-03)
  layer(m.garages, COLORS.garage, 0.07, '지하주차장 출입구')
  // 둔치·고수부지·제방·산책로는 지형 칸대로 잘라 꼭 맞게 (2026-12-23, drape.ts)
  const fit = (polys: Poly[], color: string, lift: number, name: string) => {
    if (!t) return layer(polys, color, lift, name, thin)
    const out: number[] = []
    const soft: number[] = []
    for (const p of polys) {
      const { pts, tris } = gridTris(p, t)
      for (const k of tris) out.push(pts[k][0], pts[k][1], z(pts[k][0], pts[k][1]) + lift)
      pushSoft(soft, pts, tris)
    }
    addMesh(out, color, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, name, soft)
  }
  const bankOf = (kind?: string) => m.banks.filter((a) => a.kind === kind).flatMap((a) => a.polys)
  fit(bankOf('berm'), COLORS.berm, BANK_LIFT.berm, '고수부지 잔디')
  fit(bankOf(), COLORS.bank, BANK_LIFT.bank, '하천 둔치')
  fit(bankOf('levee'), COLORS.levee, BANK_LIFT.levee, '제방 비탈')
  fit(m.trails, COLORS.trail, BANK_LIFT.trail, '천변 산책로')
  addMesh(m.wallFaces.filter((w) => w.sort !== 'stone').flatMap((w) => w.tris), COLORS.wallFace, { side: DOUBLE }, '옹벽 벽면')
  addMesh(m.wallFaces.flatMap((w) => w.hole ?? []), COLORS.garage, { side: DOUBLE }, '터널 안')
  const stones = m.wallFaces.filter((w) => w.sort === 'stone')
  addMesh(stones.flatMap((w) => w.tris), COLORS.stone, { side: DOUBLE }, '석축 돌면', undefined, stones.flatMap((w) => w.uv ?? w.tris.filter((_, i) => i % 3 !== 1)))
  addMesh(m.wallFaces.flatMap((w) => w.cap), COLORS.coping, { side: DOUBLE }, '옹벽·석축 윗머리')
  Z = (x, y) => m.waterAt(x, y) ?? m.zAt(x, y)
  layer(m.rivers.flatMap((a) => a.polys), COLORS.river, 0, '하천 물')
  Z = m.zAt
  const face = roadFaces(m)
  {
    const out: number[] = []
    const soft: number[] = []
    drapedPolys(face.roads, 0.08, ground, out, soft)
    // 고가 밑도 도로
    for (const d of m.decks) {
      if (d.kind !== 'overpass') continue
      Z = underRoadZ(d, m.zAt)
      drapedPolys(face.under(d), 0.08, ground, out, soft)
      Z = m.zAt
      drapedPolys(face.skirt(d), 0.08, ground, out, soft)
    }
    Z = m.zAt
    addMesh(out, COLORS.road, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, '도로 면', soft)
  }
  {
    // 다리·고가 위 도로 면 (상판 높이)
    const out: number[] = []
    const soft: number[] = []
    for (const o of m.roadsOnDeck) {
      Z = (x, y) => deckZ(o.deck, x, y)
      drapedPolys(face.onDeck(o), 0.08, deckOpts(m), out, soft)
    }
    Z = m.zAt
    addMesh(out, COLORS.deckRoad, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, '도로 면 (다리·고가 위)', soft)
    // 상판·교각·난간
    const slab: number[] = []
    const rail: number[] = []
    for (const d of m.decks) {
      const g = deckTris(d, m.zAt, deckOpts(m))
      // 큰 배열을 펼쳐 넘기면 호출 스택을 넘음 (2026-11-16 동운고가 425m)
      for (const v of g.slab) slab.push(v)
      for (const v of g.piers) slab.push(v)
      for (const v of g.rail) rail.push(v)
    }
    addMesh(slab, COLORS.deck, { side: DOUBLE }, '다리·고가 상판·교각')
    addMesh(rail, COLORS.rail, { side: DOUBLE }, '다리·고가 난간')
  }
  // ── 철도 (2026-12-03): 자갈 둑·레일, 승강장·지붕
  if (m.rails.length || m.platforms.length || m.platformRoofs.length) {
    const bed: number[] = []
    const steel: number[] = []
    for (const r of m.rails) {
      const g = railTris(r, m.dims)
      for (const v of g.bed) bed.push(v)
      for (const v of g.steel) steel.push(v)
    }
    addMesh(bed, COLORS.ballast, { side: DOUBLE }, '철도 자갈 둑')
    addMesh(steel, COLORS.railSteel, { side: DOUBLE }, '철도 레일')
    if (m.railTies) {
      const ties: number[] = []
      for (const r of m.rails) for (const v of railTieTris(r, m.dims)) ties.push(v)
      addMesh(ties, COLORS.railTie, { side: DOUBLE }, '철도 침목')
    }
    const plat: number[] = []
    for (const p of m.platforms) for (const v of slabTris(p.poly, p.bottom, p.top)) plat.push(v)
    addMesh(plat, COLORS.platform, { side: DOUBLE }, '승강장')
    const roof: number[] = []
    for (const p of m.platformRoofs) for (const v of slabTris(p.poly, p.bottom, p.top)) roof.push(v)
    addMesh(roof, COLORS.platformRoof, { side: DOUBLE }, '승강장 지붕')
  }
  // ── 거리 디테일 (2026-11-13): 인도·교통섬 단차, 횡단보도 줄무늬, 안전지대 빗금, 차선·연석 띠
  const R = m.dims.roadLift
  const H = m.dims.curbH
  /** 선 → 폭 w 띠 삼각형 (지형에 얹음) */
  const ribbonTris = (pts: XY[], w: number, lift: number, out: number[], closed = false) => {
    const d = densifyLine(pts, 2, closed)
    if (d.length < 2) return
    const { left, right } = ribbon(d, w)
    const v = (q: XY) => [q[0], q[1], z(q[0], q[1]) + lift]
    for (let i = 0; i + 1 < d.length; i++) {
      const a = v(left[i])
      const b = v(right[i])
      const c = v(right[i + 1])
      const e = v(left[i + 1])
      out.push(...a, ...b, ...c, ...a, ...c, ...e)
    }
  }
  /** 고리를 따라 세운 옆면 (땅 + lo ~ 땅 + hi) */
  const sideTris = (ring: XY[], lo: number, hi: number, out: number[], closed = true) => {
    const d = densifyLine(ring, 2, closed)
    for (let i = 0; i + 1 < d.length; i++) {
      const [x1, y1] = d[i]
      const [x2, y2] = d[i + 1]
      const z1 = z(x1, y1)
      const z2 = z(x2, y2)
      out.push(x1, y1, z1 + lo, x2, y2, z2 + lo, x2, y2, z2 + hi, x1, y1, z1 + lo, x2, y2, z2 + hi, x1, y1, z1 + hi)
    }
  }
  /** 윗면 + 옆면 (도로 면에서 h만큼 올라옴) */
  const raisedTris = (polys: Poly[], h: number, o: LightOpts, out: number[], soft?: number[]) => {
    for (const p of polys) {
      const face = lightMesh(p, z, o)
      const { pts, zs, tris } = face
      for (const k of tris) out.push(pts[k][0], pts[k][1], zs[k] + R + h)
      if (soft) pushSoft(soft, pts, tris)
      // 옆면은 윗면 테두리와 같은 점으로, 밑은 도로 면에 살짝 묻히게
      for (const [a, b] of rimOf(face)) {
        const [A, B] = [pts[a], pts[b]]
        const [lo, hi] = [R - SINK, R + h]
        out.push(...A, zs[a] + lo, ...B, zs[b] + lo, ...B, zs[b] + hi, ...A, zs[a] + lo, ...B, zs[b] + hi, ...A, zs[a] + hi)
        for (let k = 0; soft && k < 18; k++) soft.push(0)
      }
    }
  }
  /** 올라온 면: 인도·교통섬 */
  const raised = (polys: Poly[], color: string, name: string, o = ground) => {
    if (!polys.length) return
    const out: number[] = []
    const soft: number[] = []
    raisedTris(polys, H, o, out, soft)
    addMesh(out, color, { side: DOUBLE, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, name, soft)
  }
  raised(m.walks, COLORS.walk, '인도')
  for (const o of m.walksOnDeck) {
    Z = (x, y) => deckZ(o.deck, x, y)
    raised([o.poly], COLORS.walk, '인도 (다리 위)', deckOpts(m))
  }
  // 보도·교통섬·횡단보도는 고가 위에 없음 → 고가 자리면 밑 땅에 (2026-12-22)
  const below = belowAtFn(m.samp.decks, m.zAt, m.samp.low)
  Z = below
  raised(m.hdPaths, COLORS.hdPath, '보도 면')
  raised(
    m.safety.filter((s) => s.kind === 'island').map((s) => s.poly),
    COLORS.island,
    '교통섬',
  )
  {
    const rim: number[] = []
    for (const s of m.safety) if (s.kind === 'island') for (const r of [s.poly.outer, ...s.poly.holes]) ribbonTris(r, 0.3, R + H + 0.01, rim, true)
    addMesh(rim, '#96938c', { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, '교통섬 연석')
  }
  layer(m.zebra.length ? m.zebra : m.crosswalks, COLORS.crosswalk, R + 0.03, '횡단보도 줄무늬', thin)
  // 도로 위 표시·차선은 다리·고가 위면 상판 높이로, 고가를 가로지르는 밑 길의 것은 땅에
  const flat = (polys: Poly[], name: string) => {
    const out: number[] = []
    for (const p of polys) {
      Z = markZ(m.samp.decks, p, m.roadAt, below, m.zAt)
      drapedPolys([p], R + 0.04, thin, out)
    }
    Z = below
    addMesh(out, COLORS.mark, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, name)
  }
  flat(m.marks, '노면표시')
  flat(m.arrows, '노면표시 화살표')
  layer(
    m.safety.filter((s) => s.kind === 'school').map((s) => s.poly),
    COLORS.school,
    R,
    '어린이보호구역',
  )
  Z = m.roadAt
  {
    const out: number[] = []
    // 상판 가장자리에 걸친 것은 조각(빗금 한 줄·테두리 한 토막)마다 상판이나 땅 한쪽에
    for (const p of [...m.hatch, ...m.yellowMarks]) {
      Z = pieceZ(m.samp.decks, ringMid(p.outer), m.zAt)
      drapedPolys([p], R + 0.03, thin, out)
    }
    for (const sz of m.safety)
      if (sz.kind === 'painted')
        for (const [a, b] of ringParts(sz.poly.outer)) {
          Z = pieceZ(m.samp.decks, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m.zAt)
          ribbonTris([a, b], m.dims.hatchEdge, R + 0.03, out)
        }
    Z = m.roadAt
    addMesh(out, COLORS.hatch, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, '안전지대 표시')
  }
  {
    const out: number[] = []
    for (const c of m.curbs) {
      Z = lineZ(m.samp.decks, c, m.roadAt, m.roadAt, m.zAt)
      ribbonTris(c, m.dims.curbW, R + H, out)
      const { left, right } = ribbon(densifyLine(c, 2), m.dims.curbW)
      sideTris(left, R, R + H, out, false)
      sideTris(right, R, R + H, out, false)
    }
    addMesh(out, COLORS.curb, { side: DOUBLE }, '연석')
    const lanes: Record<'white' | 'yellow' | 'blue', number[]> = { white: [], yellow: [], blue: [] }
    for (const l of m.lanes) {
      Z = lineZ(m.samp.decks, l.pts, m.roadAt, below, m.zAt)
      for (const line of l.double ? [offsetLine(l.pts, m.dims.laneDouble / 2), offsetLine(l.pts, -m.dims.laneDouble / 2)] : [l.pts])
        for (const seg of l.dashed ? dashesOf(line, m.dims.dashOn, m.dims.dashOff) : [line]) ribbonTris(seg, m.dims.laneW, R + 0.03, lanes[l.color])
    }
    Z = m.roadAt
    const lo = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }
    addMesh(lanes.white, COLORS.laneWhite, lo, '차선 (흰색)')
    addMesh(lanes.yellow, COLORS.laneYellow, lo, '차선 (황색)')
    addMesh(lanes.blue, COLORS.laneBlue, lo, '차선 (청색)')
  }
  /** 상자들 → 삼각형 */
  const boxTris = (boxes: Box[], ground: number, out: number[]) => {
    for (const b of boxes) {
      const { v, f } = boxMesh(b, ground)
      for (const [a, bb, c, d] of f) out.push(...v[a], ...v[bb], ...v[c], ...v[a], ...v[c], ...v[d])
    }
  }

  Z = m.zAt
  // ── 건물 (벽 + 지붕), 층수 모르면 납작한 발자국
  const walls: Record<'bldg' | 'bldgSite' | 'bldgUnknown', number[]> = { bldg: [], bldgSite: [], bldgUnknown: [] }
  const roofTris: number[] = []
  for (const b of m.buildings) {
    // 대지 안 기존 건물은 .3dm에서 꺼진 레이어 — 미리보기에서도 뺌 (2026-11-21)
    if (b.onSite) continue
    const key = b.top === null ? 'bldgUnknown' : b.onSite ? 'bldgSite' : 'bldg'
    const top = b.top ?? b.base + 0.4
    const out = walls[key]
    for (const p of b.parts) {
      // 15-D: 경사 지붕 (벽은 지붕에 맞춤), 평지붕은 파라펫
      if (b.top !== null && b.roof && b.roof.kind !== 'flat') {
        const g = gableGeometry(p, b.base, b.top, b.roof.kind, b.roof.kind === 'gable' ? m.dims.pitchGable : m.dims.pitchMetal)
        if (g) {
          for (const v of g.walls) out.push(v)
          for (const v of g.roof) roofTris.push(v)
          continue
        }
      }
      if (b.top !== null && b.roof) for (const v of parapetGeometry(p, b.top, m.dims.parapetH, m.dims.parapetW)) out.push(v)
      for (const ring of [p.outer, ...p.holes])
        for (let i = 0; i < ring.length; i++) {
          const [x1, y1] = ring[i]
          const [x2, y2] = ring[(i + 1) % ring.length]
          out.push(x1, y1, b.base, x2, y2, b.base, x2, y2, top, x1, y1, b.base, x2, y2, top, x1, y1, top)
        }
      const { pts, tris } = triangulate(p, 1e9)
      for (let i = 0; i < tris.length; i += 3)
        for (const k of [tris[i], tris[i + 1], tris[i + 2]]) out.push(pts[k][0], pts[k][1], top)
    }
  }
  addMesh(walls.bldg, COLORS.bldg, { side: DOUBLE }, '주변 건물')
  addMesh(walls.bldgSite, COLORS.bldgSite, { side: DOUBLE }, '대지 안 건물')
  addMesh(walls.bldgUnknown, COLORS.bldgUnknown, { side: DOUBLE }, '층수 모름')
  addMesh(roofTris, '#a8705c', { side: DOUBLE }, '경사 지붕')
  // ── 보는 설계안 (올린 매스 그대로)
  if (m.design) {
    const P = m.design.positions
    const I = m.design.indices
    const tris: number[] = []
    for (let i = 0; i + 2 < I.length; i += 3) for (const k of [I[i], I[i + 1], I[i + 2]]) tris.push(P[3 * k], P[3 * k + 1], P[3 * k + 2])
    addMesh(tris, '#d42a1e', { side: DOUBLE }, `설계안 ${m.design.name}`)
  }
  // ── ⑪ 건축 가능 영역 (참고용, 주황). 단이 층층이 겹쳐 반투명은 거의 불투명해지고 겹침 순서가 어긋나므로 불투명으로
  if (m.envelope?.slabs.length) {
    const tris: number[] = []
    for (const s of m.envelope.slabs) {
      const P = s.positions
      const I = s.indices
      for (let i = 0; i + 2 < I.length; i += 3) for (const k of [I[i], I[i + 1], I[i + 2]]) tris.push(P[3 * k], P[3 * k + 1], P[3 * k + 2])
    }
    addMesh(tris, '#e68c28', { side: DOUBLE }, '법규_가능영역')
  }

  // ── 담장·철책 (종류별 모양 — fenceShape.ts). 대지를 비우며 헌 것은 옛 건물처럼 뺌
  {
    const by = new Map<FenceSort, number[]>()
    for (const w of m.fences) {
      if (w.old) continue
      const sort = fenceSort(w.kind, w.material)
      const out = by.get(sort) ?? []
      by.set(sort, out)
      const { v, q } = fenceMesh(w, m.dims, railZ(m.samp.decks, w, m.zAt))
      for (let i = 0; i < q.length; i += 4)
        for (const k of q[i + 2] === q[i + 3] ? [q[i], q[i + 1], q[i + 2]] : [q[i], q[i + 1], q[i + 2], q[i], q[i + 2], q[i + 3]]) out.push(v[3 * k], v[3 * k + 1], v[3 * k + 2])
    }
    for (const [sort, out] of by) addMesh(out, FENCE_COLOR[sort], { side: DOUBLE }, `담장 ${sort}`)
  }

  // ── 선: 등고선·옹벽·연석·차선·대지 경계
  {
    const cont: number[] = []
    for (const c of m.contours) for (let i = 0; i + 1 < c.pts.length; i++) cont.push(c.pts[i][0], c.pts[i][1], c.level + 0.05, c.pts[i + 1][0], c.pts[i + 1][1], c.level + 0.05)
    addLines(cont, COLORS.contour, '등고선')
    const wl: number[] = []
    for (const w of m.walls) drapedSegs(w.pts, 0.1, wl)
    addLines(wl, COLORS.wall, '옹벽·석축')
    const site: number[] = []
    const was = Z
    Z = ownGroundZ(m.samp.ground, m.zAt)
    for (const p of m.site) drapedSegs(p.outer, 0.3, site, true)
    Z = was
    addLines(site, COLORS.site, '대지 경계')
  }

  Z = m.roadAt
  // ── 가로등 (기둥 + 도로 쪽 팔 + 등 머리), 정류장 쉘터 (지붕·기둥·의자·표지 + 유리)
  {
    const pole: number[] = []
    const head: number[] = []
    for (const l of m.lamps) {
      const bs = lampBoxes(l.x, l.y, l.toRoad, m.dims, l.both)
      const g = z(l.x, l.y) + R + H
      boxTris(
        bs.filter((b) => b.part !== 'head'),
        g,
        pole,
      )
      boxTris(
        bs.filter((b) => b.part === 'head'),
        g,
        head,
      )
    }
    addMesh(pole, COLORS.lamp, {}, '가로등')
    addMesh(head, COLORS.lampHead, {}, '가로등 머리')
    const frame: number[] = []
    const glass: number[] = []
    for (const st of m.stops) {
      const bs = shelterBoxes(st.x, st.y, st.along, st.toRoad, m.dims)
      const g = below(st.x, st.y) + R + H
      boxTris(
        bs.filter((b) => b.part !== 'glass'),
        g,
        frame,
      )
      boxTris(
        bs.filter((b) => b.part === 'glass'),
        g,
        glass,
      )
    }
    addMesh(frame, COLORS.stop, {}, '정류장 쉘터')
    addMesh(glass, COLORS.glass, { transparent: true, opacity: 0.45, depthWrite: false }, '정류장 유리')
  }

  // ── 정밀도로지도 지주·신호등·표지판·방호시설·과속방지턱 (2026-11-13)
  {
    const pole: number[] = []
    for (const p of m.poles) boxTris(poleBoxes(p, m.dims), z(p.x, p.y) + R, pole)
    addMesh(pole, COLORS.pole, {}, '지주')
    const sig: number[] = []
    for (const s of m.signals) boxTris(signalBoxes(s, m.dims), below(s.x, s.y) + R, sig)
    addMesh(sig, COLORS.signal, {}, '신호등')
    const sc: Record<SignColor, number[]> = { red: [], yellow: [], white: [], blue: [] }
    for (const s of m.signs) {
      const g = z(s.x, s.y) + R
      for (const pan of signPanels(s)) {
        const r = pan.ring
        for (let i = 1; i + 1 < r.length; i++) sc[pan.color].push(r[0][0], r[0][1], g + r[0][2], r[i][0], r[i][1], g + r[i][2], r[i + 1][0], r[i + 1][1], g + r[i + 1][2])
      }
    }
    for (const c of ['red', 'yellow', 'white', 'blue'] as SignColor[]) addMesh(sc[c], SIGN_HEX[c], { side: DOUBLE }, '교통안전표지')
    const bar: number[] = []
    for (const b of m.barriers) {
      Z = railZ(m.samp.decks, b, m.zAt)
      for (const pb of barrierPosts(b.pts, m.dims)) boxTris([pb], z(pb.c[0], pb.c[1]) + R, bar)
      sideTris(b.pts, R + barrierRail(m.dims)[0], R + barrierRail(m.dims)[1], bar, false)
    }
    Z = m.roadAt
    addMesh(bar, COLORS.barrier, { side: DOUBLE }, '방호시설')
    const bump: number[] = []
    raisedTris(m.bumps, m.dims.bumpH, thin, bump)
    addMesh(bump, COLORS.bump, { side: DOUBLE }, '과속방지턱')
    const bs: number[] = []
    drapedPolys(
      m.bumps.flatMap((p) => hatchStripes(p)),
      R + m.dims.bumpH + 0.005,
      thin,
      bs,
    )
    addMesh(bs, COLORS.crosswalk, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, '과속방지턱 줄')
  }

  Z = m.zAt
  // ── 나무 (수관 + 줄기), 정류장 쉘터 — 같은 모양을 여러 번 (InstancedMesh)
  const dummy = new THREE.Object3D()
  // 15-E 나무: 모양(원뿔형·넓은형·둥근형)마다 높이 10m 모양 하나를 h/10배로 여러 번
  for (const shape of ['cone', 'broad', 'round'] as TreeShape[]) {
    const list = m.trees.filter((t) => t.shape === shape)
    if (!list.length) continue
    // 화면에서는 두 번까지만 나눔 — 수천 그루가 저마다 그려져 무거움 (라이노는 블록이라 하나만 듦)
    const { crown, trunk } = treeShapeTris(shape, Math.min(2, TREE_SPLIT[m.quality?.tree ?? 'normal']))
    const crownP = new Float32Array(crown)
    const trunkP = new Float32Array(trunk)
    // 배치 행렬: InstancedMesh.setMatrixAt과 같게 (matrix.toArray(배열, i × 16))
    const matrices = new Float32Array(list.length * 16)
    list.forEach((tr, i) => {
      const k = tr.h / 10
      dummy.position.set(tr.x, tr.y, z(tr.x, tr.y))
      dummy.scale.set(k, k, k)
      dummy.rotation.set(0, 0, 0)
      dummy.updateMatrix()
      dummy.matrix.toArray(matrices, i * 16)
    })
    // 수관·줄기는 그림자를 드리우기만 (받지 않음 — 예전과 같게)
    items.push({ kind: 'inst', name: `나무 (${SHAPE_LABEL[shape]})`, color: TREE_COLOR[shape], mat: { flatShading: true }, position: crownP, normal: normalsOf(crownP), matrices, count: list.length, cast: true })
    items.push({ kind: 'inst', name: '', color: COLORS.trunk, mat: {}, position: trunkP, normal: normalsOf(trunkP), matrices: matrices.slice(), count: list.length, cast: true })
    triangles += list.length * (crown.length / 9 + trunk.length / 9)
  }

  return { items, triangles: Math.round(triangles), half: m.half }
}

/** 일꾼에서 화면으로 넘겨줄 큰 배열 (복사하지 않고 옮김) */
export function specTransfer(spec: PreviewSpec): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>()
  for (const it of spec.items) {
    out.add(it.position.buffer as ArrayBuffer)
    if (it.kind !== 'lines') out.add(it.normal.buffer as ArrayBuffer)
    if (it.kind === 'mesh' && it.stone) out.add(it.stone.buffer as ArrayBuffer)
    if (it.kind === 'inst') out.add(it.matrices.buffer as ArrayBuffer)
  }
  return [...out]
}
