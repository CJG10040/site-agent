// 올린 수치지도(등고선·표고점·옹벽)로 대지 주변 2m 지형 격자를 만든다 (EPSG:5179 정렬, TerrainGrid 형식 — 해발 높이).
// 방법: 10m 지형 타일과 같은 원자료라 같은 방식(들로네 삼각망 + 선형 보간)을 2m로 촘촘히 하고,
// 옹벽·석축·제방 '상단' 선을 단절선(브레이크라인)으로 넣는다 — 선 양옆 0.3m에 높이 차 h만큼 벌어진 점을 3m마다 더해 삼각망을 다시 만든다.
//  - 낮은 쪽: 선을 그린 방향의 오른쪽(수치지도 규칙, 상단–하단 짝 12쌍 중 11쌍으로 확인). 첫 삼각망이 반대로 0.5m 넘게 기울면 뒤집는다.
//  - 높이: 첫 삼각망의 선 위 높이를 가운데로 위·아래 h/2씩. 30m 안 같은 쪽에 표고점이 있으면 그 높이에 맞게 옮긴다(±h/2 안).
//  처음엔 선에서 멀어질수록 줄어드는 단차를 더했으나 옹벽 양옆에 도랑·둑 같은 굴곡이 생겨 이 방식으로 바꿈(2026-11-11).
// 등고선 사이 1m 안팎의 높낮이는 원자료에 없으므로 여전히 정확하지 않다.
// 평평한 삼각형 보정(2026-12-03): 같은 높이 등고선끼리 이은 삼각형은 판처럼 평평해져 지형이 계단이 된다(광주 서구 시험에서 칸의 30~37%).
//  - 4m 칸에서 등고선을 벽으로 두고 이웃 등고선까지 '벽을 넘지 않는 거리'의 비율로 높이를 매긴 면(contourFill)을 만들어,
//    평평한 삼각형 안에 6m 간격으로 그 높이의 점을 더해 삼각망을 다시 만든다 — 골짜기 끝은 아래 등고선 쪽으로 내려가고 등성이는 이어진다.
//    (라플라스 방정식으로 메우는 방법을 먼저 써 봤으나 한 높이 등고선에 둘러싸이고 좁은 틈으로만 이어진 곳이 그대로 평평해 바꿈)
//  - 한 높이 등고선에만 둘러싸인 곳(산꼭대기·움푹한 곳)은 바깥이 낮으면 올리고 높으면 내린다(가운데서 등고선 간격의 45%까지).
//  - 더한 점은 원래 등고선 높이 ± 간격의 90% 안에서만 — 이웃 등고선을 넘지 않는다.
// 빈 구멍 메우기(2026-12-03 유스퀘어 확인): 평지 도엽은 등고선이 몇 개뿐이라 변이 300m 넘는 삼각형이 빠져 구멍이 나고,
//  그 구멍을 바탕 공개 지형(건물·나무 높이가 섞임)이 메워 건물이 언덕처럼 보였다(터미널 동쪽, 실제 24~26m인데 32~38m).
//  → 1:1,000이 성긴 곳에 1:5,000 표고점을 보태고(sourcePick.supplementSpots), 긴 삼각형도 빼지 않는다(MAX_EDGE 1,500m —
//    올린 도엽 밖 칸은 어차피 비움). 구멍은 실제 자료 점을 잇는 평면으로 메워짐.
//  처음(같은 날 오전)에는 변 100m 넘는 '성긴 삼각형' 안에도 거리 비율 높이 면(contourFill)의 점을 더했으나, 그 면은 등고선이 없는 곳에서
//  '가장 가까운 표고점 하나의 높이'를 넓게 퍼뜨려(칸 수 거리라 네모꼴) 표고점마다 둘레가 절벽인 평평한 판이 생겼다 —
//  잘못 찍힌 표고점 하나(신세계 앞 32.47m)가 네모난 6m 언덕이 되고, 멀쩡한 표고점 둘레에도 작은 가짜 언덕·웅덩이가 생김.
//  광주 9곳(±400m) 시험 — 자료가 받치지 않는 1m 꼭대기(옹벽에서 먼 것의 넓이): 오늘 전 248개(17,169㎡) · 평평한 삼각형 보정 뒤
//  331개(18,002㎡, 늘어난 것은 옹벽 둘레의 작은 고리) · 성긴 곳 메우기 뒤 423개(31,253㎡) · 뺀 뒤 330개(18,708㎡).
//  신세계 둘레 1:5,000 측량과 5m 넘게 어긋난 넓이 2,528 → 9,440 → 2,528㎡, 유스퀘어 ±600m 구멍 0% 그대로·1:5,000과 차이 중앙값 0.37→0.28m.
//  → 성긴 삼각형 메우기는 뺐다(사용자 보고, 2026-12-03 오후). 거리 비율 높이 면은 평평한 삼각형 안에서만 쓰고, 그 값은
//    등고선 높이 ± 간격의 90% 안으로 묶여 표고점 하나가 크게 퍼지지 않는다. 잘못 찍힌 표고점 자체는 model/spotCheck가 거른다.
// 성긴 곳 부드럽게(2026-12-10 사용자 선택 '성긴 곳만 매끈하게'): 1:1,000 표고점은 도엽(약 450×550m)마다 3개쯤이라, 등고선이 드문 평지는
//  표고점 몇 개를 잇는 큰 삼각형 판이 되어 접힌 모서리가 도판 음영·3D에 그대로 보였다. 광주 23곳(1:1,000만, ±300m)에서 1:5,000 표고점과
//  견줘 보니 자연 이웃 보간(Sibson)도 오차가 거의 같음(중앙값 0.94 → 0.90m, 위 10% 3.42 → 3.02m) — 자료가 없는 높낮이는 어느 쪽도 모름.
//  그래서 정확도가 아니라 모양 문제로 보고, 가장 가까운 자료 점(등고선·표고점)이 20m 넘게 먼 곳만 8m 칸 자연 이웃 면으로 서서히 바꾼다
//  (50m 넘으면 모두). 옹벽 단절선 50m 안·등고선이 촘촘한 곳은 그대로. 자료 점 높이는 그대로 지나고, 삼각망 밖으로 넓히지 않음.
// 1:5,000 반 섞기(2026-12-10 사용자 선택 — docs/지형-등고선-조사.md): 정밀도로지도 노면 높이(차량 측량) 11,639점으로 재 보니 도로 위에서는
//  1:5,000만으로 만든 지형(중앙값 0.68m)이 1:1,000(1.22m)보다 현실에 가깝고, 두 측량의 지형을 반씩 평균하면 1:1,000 + 1:5,000 표고점(지금까지 기본,
//  0.81m · 위 10% 3.23m) → 0.71m · 2.90m로 줄면서 꺾임은 늘지 않음(두 등고선을 한 삼각망에 섞으면 0.70m지만 측량이 어긋나는 곳에 주름 — 꺾임 위 1% 0.29 → 0.64).
//  → 1:1,000으로 지형을 고르고 1:5,000도 올렸으면 1:5,000 등고선·표고점만으로 면을 하나 더 만들어(같은 거르기·평평한 삼각형 보정·성긴 곳 부드럽게)
//    '1:5,000 면 − 1:1,000 면'(옹벽 없이)의 절반을 더한다 — 옹벽 단차는 1:1,000 면 그대로. 1:5,000이 덮는 가장자리 30m는 서서히 0으로.
// 정밀도로지도 노면 높이에 맞춤(2026-12-10 사용자 선택 — docs/지형-등고선-조사.md 후보 B): 차량 측량 노면 높이(5m 칸)와 지형의 차이를 도로 위에서
//  매끈한 보정 면으로 만들어 더한다. 3D 모형(groundShape)은 2.5m 넘게 어긋난 점을 버렸는데, 그것이 바로 깎은 길·쌓은 둑이라 여기서는 15m까지 씀.
//  - 도로 면(수치지도 도로경계) 안: 가장 가까운 실측점에서 60m까지 서서히 줄임 — 실측 구간을 100~300m씩 빼고 재 보니 10~20m 밖 오차 중앙값 0.46 → 0.17m,
//    20~40m 0.54 → 0.38m(60m보다 멀면 효과 없음)
//  - 도로 밖: 도로 가장자리에서 20m 안에서 0까지(깎은 비탈·둑 비탈 폭 어림), 옹벽·석축 선은 넘지 않음(옹벽 위 땅은 그대로), 다리 상판 밑은 안 고침
//    무게는 3×3 평균 두 번 — 옹벽 선을 2m 칸으로 칠한 계단이 톱니로 보였음(옹벽 단차 변화 중앙값 0.03m)
//  - 지형과 정밀도로지도의 높이 기준 차이(중앙값, 광주 −0.1m 안팎)는 먼저 뺌, 다리·고가 위와 지하차도·지하주차장 경사로 둘레 점은 안 씀
// 도로 위 표고점 잇기(2026-12-10 사용자 선택 — docs/지형-등고선-조사.md §8, 후보 C '깎은 길·쌓은 둑'을 조사하다 바꿈): 절토·성토 비탈 선에는 높이가 없어
//  단절선으로 넣어도 효과가 없었고(정밀도로지도 노면과 견줘 0), 큰 어긋남은 도로가 같은 높이 등고선 사이(깎은 길·인터체인지)를 지나 평평하게 메워진 곳.
//  1:5,000 표고점의 절반은 도로 면 위에 있고 노면 실측과 중앙값 0.41m로 맞음 → 도로 칸마다 도로를 따라(도로 칸만 지나) 가까운 도로 위 표고점 둘을
//  거리 비율로 이어 도로 면에 씀. 가까운 표고점에서 120m까지 서서히 줄이고, 지형과 1m 안 다른 몫은 그대로 둠(표고점도 노면과 0.4m쯤 어긋나
//  다 맞추면 이미 맞던 곳이 나빠짐). 도로 밖은 정밀도로지도 맞춤과 같은 무게(20m·옹벽·상판). 정밀도로지도가 있으면 그다음 실측으로 다시 맞춤.
//  평면 삼각망으로 이으면 블록 건너 높은 길의 표고점과 이어져 낮은 도로가 9m 솟았음 → 도로를 따라 잇기로 바꿈.
//  노면 실측과 견줘(앱): 광천동 중앙값 0.62 그대로, 위 10% 2.77 → 1.99m, 3m 넘게 틀린 곳 98 → 50 / 광산 인터체인지 1.22 → 1.08m, 120 → 88
// 골짜기 잇기(2026-12-10, 남은 후보 D — docs/지형-등고선-조사.md §9): ArcGIS Topo to Raster(ANUDEM)처럼 등고선이 가장 많이 꺾인 점으로 골짜기 선을 잡아 삼각망에 넣는다.
//  등고선마다 앞뒤 12m 점과 130°보다 날카롭게 꺾인 점 → 꺾인 끝이 가리키는 쪽 첫 다른 높이 등고선이 높으면 골짜기. 한 간격 아래 골짜기 꺾임 중
//  내리막 쪽 150m 안 가장 가까운 것과 이어(다른 등고선을 건너거나 6m 안에 두 끝 높이 밖 등고선이 있으면 안 이음) 4m마다 직선 높이 점.
//  등고선 하나 걸러 빼고(무등산 자락 1:5,000, 10m 간격) 뺀 등고선 높이로 재 보니: 골짜기 꺾임에서 지형이 1.24m 높게(메워짐) → 0.76m, 오차 1.27 → 0.80m,
//  위 10% 3.63 → 2.40m, 곧은 곳·완만한 꺾임은 그대로. 능선도 이으면 능선 중앙값은 1.34 → 1.13m지만 수가 훨씬 많은 완만한 꺾임이 0.42 → 0.46m로 나빠져 골짜기만.
//  도심 등고선 꺾임은 대개 도로·옹벽이라(광산 노면 실측 1.08 → 1.13m로 나빠졌음) 도로 면 안·옹벽 10m 안을 지나는 선은 안 씀 → 1.08m 그대로.
//  능선이 1m쯤 낮게 깎이는 것은 삼각망이 둥근 등성이를 평면으로 잇는 탓이라 이 방법으로는 안 고쳐짐 → 아래 곡면 보간
// 곡면 보간(2026-12-10, 사용자 '능선 곡면 보간' — docs/지형-등고선-조사.md §11): 삼각형 안을 평면 대신 Clough–Tocher 3차 곡면(SciPy
//  CloughTocher2DInterpolator와 같은 식, 꼭짓점 기울기 = 2겹 이웃 점에 2차 곡면 거리² 무게 맞춤)으로 — 평면과의 차이를 등고선 간격의 0.3배로 묶어 더함.
//  옹벽 높이는 평면에서 읽고(곡면에서 읽으면 옹벽 둘레가 한도의 1.7배까지 출렁였음), 차이는 옹벽 단절선 8m 안에서 0으로 줄임.
//  등고선 하나 걸러 빼고 잰 무등산 자락: 1:5,000만 — 능선 1.34 → 0.96m(깎임 −1.07 → −0.54m), 골짜기 0.80 → 0.58m, 전체 위 10% 1.25 → 1.18m.
//  1:1,000이 있는 곳은 모두 쓰면 위 10%가 2.37 → 2.47m로 나빠져(1:1,000은 축대·깎은 비탈까지 그려 매끈한 땅 가정이 덜 맞음)
//  평평한 삼각형일수록만 씀(꼭짓점 높이 차가 간격의 1.5배면 0) → 능선 1.46 → 1.34m, 골짜기 0.92 → 0.71m, 곧은 곳·위 10% 그대로. 도심(광천동) 노면 실측 그대로
// 인공 구조물 거르기(2026-12-03 사용자 결정 — lib/structures): 지하주차장 출입구 6m·지하차도 10m 둘레의 표고점·옹벽 단절선과
//  다리·고가 상판 위 표고점(상판 높이)은 쓰지 않는다 — 땅은 주변과 자연스럽게 이어짐.
// 상판 옆 변을 따라 그린 등고선 거르기(2026-12-26): deckContours.ts

import Delaunator from 'delaunator'
import type { NgiiData } from '../diagrams/data'
import { wgs84ToUtmk } from './proj'
import { deckContourCutter, drawsContours } from './deckContours'
import { structureZones } from './structures'
import { sampleAt, type TerrainGrid } from './terrain'

export const FINE_CELL = 2
/**
 * 삼각형 변이 이보다 길면 뺀다. 2026-12-03 300 → 1,500m: 평지 도엽은 등고선·표고점이 드물어 300m 넘는 삼각형이 빠지면 구멍이 나고
 * 그 구멍을 건물이 섞인 공개 지형이 메웠음. 올린 도엽 밖 칸은 끝에서 비우므로 자료가 없는 바깥을 잇지는 않음
 */
const MAX_EDGE = 1500
const PAD = 250
const BREAK_OFFSET = 0.3
const BREAK_STEP = 3
/** 평평한 삼각형에 더하는 점 간격(m)과 높이 면 칸(m) */
const FLAT_STEP = 6
const LAP_CELL = 4

type P = [number, number]

function linesOf(g: NgiiData['contours'][number]['geom']): number[][][] {
  return g.type === 'LineString' ? [g.coordinates] : g.coordinates
}

interface Spec {
  x0: number
  y0: number
  nx: number
  ny: number
  cell: number
}

/** 점들로 들로네 삼각망을 만들어 칸 가운데 높이를 선형 보간 (삼각망 밖·긴 변은 NaN) */
function tinGrid(xs: number[], zs: number[], g: Spec, del = new Delaunator(Float64Array.from(xs))): Float32Array {
  const { x0, y0, nx, ny, cell } = g
  const z = new Float32Array(nx * ny).fill(NaN)
  const tri = del.triangles
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]
    const b = tri[t + 1]
    const c = tri[t + 2]
    const ax = xs[2 * a]
    const ay = xs[2 * a + 1]
    const bx = xs[2 * b]
    const by = xs[2 * b + 1]
    const qx = xs[2 * c]
    const qy = xs[2 * c + 1]
    if (Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(qx - bx, qy - by), Math.hypot(ax - qx, ay - qy)) > MAX_EDGE) continue
    const det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
    if (Math.abs(det) < 1e-9) continue
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - x0) / cell))
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, qx) - x0) / cell))
    const j0 = Math.max(0, Math.floor((y0 - Math.max(ay, by, qy)) / cell))
    const j1 = Math.min(ny - 1, Math.ceil((y0 - Math.min(ay, by, qy)) / cell))
    for (let j = j0; j <= j1; j++) {
      const py = y0 - (j + 0.5) * cell
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * cell
        const l1 = ((by - qy) * (px - qx) + (qx - bx) * (py - qy)) / det
        const l2 = ((qy - ay) * (px - qx) + (ax - qx) * (py - qy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        z[j * nx + i] = l1 * zs[a] + l2 * zs[b] + l3 * zs[c]
      }
    }
  }
  return z
}

/** 등고선 간격: 서로 다른 높이 사이 가장 작은 차 (0.5~20m, 모르면 5m) */
function contourStep(levels: Iterable<number>): number {
  const u = [...new Set([...levels].map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b)
  let best = Infinity
  for (let i = 1; i < u.length; i++) best = Math.min(best, u[i] - u[i - 1])
  return Number.isFinite(best) ? Math.max(0.5, Math.min(20, best)) : 5
}

/**
 * 등고선 사이 칸 높이 — 거리 비율 보간(등고선 → 지형 격자의 흔한 방법): 등고선 칸을 벽으로 두고 빈 칸 덩어리마다
 * 둘레 등고선 높이별로 '벽을 넘지 않는 거리'를 재고, 가장 가까운 두 높이 A·B 사이를 거리 비율로: z = A + (B − A)·dA/(dA + dB).
 * 아래 등고선 L−5와 L 사이면 그 비율대로 이어진다. 가장 가까운 표고점도 한 높이로 친다
 * (가장 가까운 표고점 하나만 보므로 등고선이 없는 넓은 곳에서는 표고점마다 평평한 판이 된다 — 평평한 삼각형 안에서만, 등고선 높이 ± 간격의 90%로 묶어 씀).
 * (처음엔 모든 높이를 거리 역수로 섞었으나 먼 등고선까지 섞여 값이 한쪽으로 쏠렸음 — 가까운 두 높이만) 한 높이 등고선에만 둘러싸인 곳(꼭대기·움푹한 곳)은 등고선 바로 바깥이
 * 낮으면 올리고 높으면 내린다 — 가운데서 간격의 45%까지, 가장자리 기울기 8% 안.
 * @param fixed 등고선 칸 높이 (없으면 NaN) · spot 표고점 칸 높이 (없으면 NaN) · blocked 자료가 없는 칸(올린 도엽 밖 — 벽처럼 막되 높이는 없음)
 */
export function contourFill(nx: number, ny: number, fixed: Float32Array, spot: Float32Array, step: number, cell: number, blocked?: Uint8Array): { z: Float32Array; domes: number } {
  const N = nx * ny
  const z = Float32Array.from(fixed)
  const label = new Int32Array(N).fill(-1)
  const dist = new Int32Array(N)
  const carry = new Float32Array(N)
  const isFree = (k: number) => Number.isNaN(fixed[k]) && !blocked?.[k]
  /** 높이가 있는 벽 칸 (등고선·표고점) */
  const isWall = (k: number) => !Number.isNaN(fixed[k])
  const nb4 = (k: number, f: (m: number) => void) => {
    const i = k % nx
    if (i > 0) f(k - 1)
    if (i + 1 < nx) f(k + 1)
    if (k >= nx) f(k - nx)
    if (k + nx < N) f(k + nx)
  }
  const nb8 = (k: number, f: (m: number) => void) => {
    const i = k % nx
    const l = i > 0
    const r = i + 1 < nx
    const u = k >= nx
    const d = k + nx < N
    if (l) f(k - 1)
    if (r) f(k + 1)
    if (u) f(k - nx)
    if (d) f(k + nx)
    if (l && u) f(k - nx - 1)
    if (r && u) f(k - nx + 1)
    if (l && d) f(k + nx - 1)
    if (r && d) f(k + nx + 1)
  }
  /** 덩어리 안에서 시작 칸들로부터 칸 수 거리 (8방향) — 시작 칸의 값을 함께 옮김 */
  const bfs = (cells: number[], cur: number, seeds: number[], seedVal: (k: number) => number) => {
    for (const k of cells) dist[k] = 0
    const q: number[] = []
    for (const k of seeds) {
      dist[k] = 1
      carry[k] = seedVal(k)
      q.push(k)
    }
    for (let h = 0; h < q.length; h++) {
      const k = q[h]
      nb8(k, (m) => {
        if (label[m] === cur && dist[m] === 0) {
          dist[m] = dist[k] + 1
          carry[m] = carry[k]
          q.push(m)
        }
      })
    }
  }
  let domes = 0
  let id = 0
  for (let s0 = 0; s0 < N; s0++) {
    if (label[s0] >= 0 || !isFree(s0)) continue
    const cur = id++
    const cells: number[] = [s0]
    label[s0] = cur
    for (let h = 0; h < cells.length; h++)
      nb4(cells[h], (m) => {
        if (isFree(m) && label[m] < 0) {
          label[m] = cur
          cells.push(m)
        }
      })
    // 둘레 등고선 높이별 시작 칸, 표고점 시작 칸
    const byLevel = new Map<number, number[]>()
    const spotSeeds: number[] = []
    const spotOf = new Map<number, number>()
    for (const k of cells) {
      let lv: number | null = null
      let sv: number | null = null
      nb4(k, (m) => {
        if (!isWall(m)) return
        if (Number.isNaN(spot[m])) lv = fixed[m]
        else sv = spot[m]
      })
      if (lv !== null) {
        const key = Math.round(lv * 100) / 100
        const arr = byLevel.get(key) ?? []
        arr.push(k)
        byLevel.set(key, arr)
      }
      if (sv !== null) {
        spotSeeds.push(k)
        spotOf.set(k, sv)
      }
    }
    const levels = [...byLevel.keys()]
    if (levels.length >= 2 || (levels.length && spotSeeds.length)) {
      // 칸마다 가장 가까운 두 높이
      const aL = new Float64Array(cells.length).fill(NaN)
      const aD = new Float64Array(cells.length).fill(Infinity)
      const bL = new Float64Array(cells.length).fill(NaN)
      const bD = new Float64Array(cells.length).fill(Infinity)
      const acc = (v: (k: number) => number) =>
        cells.forEach((k, i) => {
          const d = dist[k]
          if (!d) return
          const lv = v(k)
          if (lv === aL[i]) aD[i] = Math.min(aD[i], d)
          else if (d < aD[i]) {
            if (!Number.isNaN(aL[i])) {
              bL[i] = aL[i]
              bD[i] = aD[i]
            }
            aL[i] = lv
            aD[i] = d
          } else if (lv !== bL[i] && d < bD[i]) {
            bL[i] = lv
            bD[i] = d
          } else if (lv === bL[i]) bD[i] = Math.min(bD[i], d)
        })
      for (const L of levels) {
        bfs(cells, cur, byLevel.get(L)!, () => L)
        acc(() => L)
      }
      if (spotSeeds.length) {
        bfs(cells, cur, spotSeeds, (k) => spotOf.get(k)!)
        acc((k) => carry[k])
      }
      cells.forEach((k, i) => (z[k] = Number.isNaN(bL[i]) ? aL[i] : aL[i] + ((bL[i] - aL[i]) * aD[i]) / (aD[i] + bD[i])))
      continue
    }
    if (levels.length !== 1) continue
    // 한 높이에만 둘러싸임: 등고선 너머(이 덩어리가 아닌 빈 칸)의 높이로 꼭대기·움푹한 곳 가리기 — 너머 칸은 아직 못 채웠을 수 있어 원래 등고선 값과 비교
    const L = levels[0]
    for (const k of cells) z[k] = L
    let up = 0
    let down = 0
    for (const k of byLevel.get(L)!)
      nb4(k, (m) => {
        if (!isWall(m)) return
        nb8(m, (o) => {
          if (!isWall(o) || o === m) return
          if (fixed[o] > L + 0.01) up++
          else if (fixed[o] < L - 0.01) down++
        })
      })
    // 등고선 바로 너머에서 못 가리면 덩어리 둘레를 한 칸 더 넘어 본다
    if (!up && !down)
      for (const k of byLevel.get(L)!)
        nb4(k, (m) => {
          if (!isWall(m)) return
          nb8(m, (o) => {
            if (!isFree(o) || label[o] === cur) return
            nb8(o, (w) => {
              if (!isWall(w) || Math.abs(fixed[w] - L) <= 0.01) return
              if (fixed[w] > L) up++
              else down++
            })
          })
        })
    if (up === down) continue
    const sign = down > up ? 1 : -1
    bfs(cells, cur, byLevel.get(L)!, () => L)
    let dmax = 1
    for (const k of cells) dmax = Math.max(dmax, dist[k])
    const hgt = Math.min(0.45 * step, dmax * cell * 0.08)
    for (const k of cells) {
      if (!dist[k]) continue
      const t = Math.min(1, (dist[k] - 0.5) / dmax)
      z[k] = L + sign * hgt * (1 - (1 - t) * (1 - t))
    }
    domes++
  }
  return { z, domes }
}

/**
 * 평평한 삼각형(세 꼭짓점이 모두 같은 높이의 등고선 점)에 더할 점: 거리 비율 높이 면으로 6m 간격 (세밀 격자 범위 + 60m 안, 올린 도엽 안만).
 * 성긴 삼각형(변 100m 넘음)에는 더하지 않는다 — 2026-12-03 오후, 표고점마다 둘레가 절벽인 평평한 판(가짜 언덕)이 생겨 뺌 (파일 머리 설명)
 * @param nContour xs·zs 앞쪽 몇 개가 등고선 점인지 (뒤는 표고점)
 */
function flatFixPoints(xs: number[], zs: number[], nContour: number, del: Delaunator<ArrayLike<number>>, lines: { pts: P[]; z: number }[], spots: { x: number; y: number; z: number }[], g: Spec, inSheets: (x: number, y: number) => boolean): { xs: number[]; zs: number[]; flat: number; domes: number; same: number } {
  const tri = del.triangles
  const flatTris: number[] = []
  // 격자점을 둘 범위: 세밀 격자 + 60m
  const bx0 = g.x0 - 60
  const bx1 = g.x0 + g.nx * g.cell + 60
  const by1 = g.y0 + 60
  const by0 = g.y0 - g.ny * g.cell - 60
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]
    const b = tri[t + 1]
    const c = tri[t + 2]
    const ax = xs[2 * a]
    const ay = xs[2 * a + 1]
    const bx = xs[2 * b]
    const by = xs[2 * b + 1]
    const qx = xs[2 * c]
    const qy = xs[2 * c + 1]
    if (Math.max(ax, bx, qx) < bx0 || Math.min(ax, bx, qx) > bx1 || Math.max(ay, by, qy) < by0 || Math.min(ay, by, qy) > by1) continue
    if (a >= nContour || b >= nContour || c >= nContour) continue
    if (zs[a] !== zs[b] || zs[a] !== zs[c]) continue
    // 아주 작은 삼각형(넓이 18㎡ 미만)은 둠
    if (Math.abs((bx - ax) * (qy - ay) - (qx - ax) * (by - ay)) / 2 < FLAT_STEP * FLAT_STEP / 2) continue
    flatTris.push(t)
  }
  if (!flatTris.length) return { xs: [], zs: [], flat: 0, domes: 0, same: 0 }
  const step = contourStep(lines.map((l) => l.z))
  // ── 높이 면 (4m 칸, 등고선을 읽는 범위만큼 넓게 — 가장자리에서 끊긴 곳도 이웃 높이의 등고선과 이어지게)
  const M = PAD
  const lc = LAP_CELL
  const lx0 = g.x0 - M
  const ly0 = g.y0 + M
  const lnx = Math.ceil((g.nx * g.cell + 2 * M) / lc)
  const lny = Math.ceil((g.ny * g.cell + 2 * M) / lc)
  const sum = new Float64Array(lnx * lny)
  const cnt = new Uint16Array(lnx * lny)
  const cellOf = (x: number, y: number) => {
    const i = Math.floor((x - lx0) / lc)
    const j = Math.floor((ly0 - y) / lc)
    return i < 0 || j < 0 || i >= lnx || j >= lny ? -1 : j * lnx + i
  }
  for (const { pts, z } of lines)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (lc / 2)))
      for (let j = 0; j <= k; j++) {
        const c = cellOf(ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k)
        if (c < 0) continue
        sum[c] += z
        cnt[c]++
      }
    }
  const fixed = new Float32Array(lnx * lny)
  for (let k = 0; k < fixed.length; k++) fixed[k] = cnt[k] ? sum[k] / cnt[k] : NaN
  // 표고점: 등고선이 지나는 칸이 아니면 따로 (벽으로도 씀)
  const spot = new Float32Array(lnx * lny).fill(NaN)
  for (const p of spots) {
    const c = cellOf(p.x, p.y)
    if (c < 0 || cnt[c]) continue
    spot[c] = p.z
    fixed[c] = p.z
  }
  // 올린 도엽 밖은 막음 — 자료가 없는 곳을 거쳐 먼 등고선과 이어지지 않게
  const blocked = new Uint8Array(lnx * lny)
  for (let j = 0; j < lny; j++)
    for (let i = 0; i < lnx; i++) if (!inSheets(lx0 + (i + 0.5) * lc, ly0 - (j + 0.5) * lc)) blocked[j * lnx + i] = 1
  const { z: S, domes } = contourFill(lnx, lny, fixed, spot, step, lc, blocked)
  const sampleS = (x: number, y: number) => {
    const fx = Math.max(0, Math.min(lnx - 1.001, (x - lx0) / lc - 0.5))
    const fy = Math.max(0, Math.min(lny - 1.001, (ly0 - y) / lc - 0.5))
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const u = fx - i
    const v = fy - j
    const k = j * lnx + i
    return (S[k] * (1 - u) + S[k + 1] * u) * (1 - v) + (S[k + lnx] * (1 - u) + S[k + lnx + 1] * u) * v
  }
  // ── 평평한 삼각형 안 6m 격자점
  const ox: number[] = []
  const oz: number[] = []
  let same = 0
  for (const t of flatTris) {
    const a = tri[t]
    const b = tri[t + 1]
    const c = tri[t + 2]
    const ax = xs[2 * a]
    const ay = xs[2 * a + 1]
    const bx = xs[2 * b]
    const by = xs[2 * b + 1]
    const qx = xs[2 * c]
    const qy = xs[2 * c + 1]
    const L = zs[a]
    const det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
    if (Math.abs(det) < 1e-9) continue
    for (let x = Math.ceil(Math.max(bx0, Math.min(ax, bx, qx)) / FLAT_STEP) * FLAT_STEP; x <= Math.min(bx1, Math.max(ax, bx, qx)); x += FLAT_STEP)
      for (let y = Math.ceil(Math.max(by0, Math.min(ay, by, qy)) / FLAT_STEP) * FLAT_STEP; y <= Math.min(by1, Math.max(ay, by, qy)); y += FLAT_STEP) {
        const l1 = ((by - qy) * (x - qx) + (qx - bx) * (y - qy)) / det
        const l2 = ((qy - ay) * (x - qx) + (ax - qx) * (y - qy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < 0.02 || l2 < 0.02 || l3 < 0.02) continue
        const h = Math.max(L - 0.9 * step, Math.min(L + 0.9 * step, sampleS(x, y)))
        if (!Number.isFinite(h) || Math.abs(h - L) < 0.02) {
          same++
          continue
        }
        ox.push(x, y)
        oz.push(h)
      }
  }
  return { xs: ox, zs: oz, flat: flatTris.length, domes, same }
}

/** 점에서 꺾은선까지 가장 가까운 거리와 어느 쪽인지 (+ = 왼쪽) */
function nearestOnLine(pts: P[], px: number, py: number): { d: number; side: number; x: number; y: number } {
  let d = Infinity
  let side = 0
  let nx = px
  let ny = py
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, ay] = pts[s]
    const [bx, by] = pts[s + 1]
    const dx = bx - ax
    const dy = by - ay
    const L2 = dx * dx + dy * dy
    const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0
    const dd = Math.hypot(ax + dx * t - px, ay + dy * t - py)
    if (dd < d) {
      d = dd
      side = dx * (py - ay) - dy * (px - ax)
      nx = ax + dx * t
      ny = ay + dy * t
    }
  }
  return { d, side, x: nx, y: ny }
}

/** 성긴 곳 부드럽게: 자료 점이 이만큼(m) 넘게 멀면 바꾸기 시작해 SMOOTH_FULL에서 모두 */
const SMOOTH_FROM = 20
const SMOOTH_FULL = 50
/** 자연 이웃 면의 가장 작은 칸(m) — 성긴 곳에만 쓰므로 거칠어도 됨 */
const SIB_CELL = 8

/**
 * 성긴 곳 부드럽게 (파일 머리 설명): 이산 자연 이웃 보간(Park 외 2006 — 칸마다 가장 가까운 자료 점까지의 거리를 반지름으로
 * 그 점 높이를 둘레 칸에 나눠 줌, 받은 값의 평균)을 8m(넓으면 더 큰) 칸으로 만들고 두 번 3×3 평균(칸 경계 줄무늬 없앰), 자료 점에서 먼 칸만 섞는다.
 * @param nBase xs·zs 앞쪽 몇 개가 자료 점(등고선·표고점·평평한 삼각형 보정 점)인지 — 뒤는 옹벽 단절선 점(거리만 봄)
 * @returns 바꾼 몫(칸 수 비율, 섞은 정도 합)
 */
function smoothSparse(z: Float32Array, g: Spec, xs: number[], zs: number[], nBase: number): { share: number; maxDiff: number; maxAt: P; maxR: number } {
  const M = 100
  // 범위가 넓으면 칸을 키움(±1,000m면 약 17m) — 자료 점에서 20m 넘게 먼 곳에만 쓰고 두 번 평균하므로 충분
  const C = Math.max(SIB_CELL, (Math.max(g.nx, g.ny) * g.cell + 2 * M) / 130)
  const sx0 = g.x0 - M
  const sy0 = g.y0 + M
  const n = Math.ceil((g.nx * g.cell + 2 * M) / C)
  const m = Math.ceil((g.ny * g.cell + 2 * M) / C)
  // 칸마다 가장 가까운 자료 점: 점이 든 칸에서 시작해 이웃 칸의 후보를 넘겨받으며 앞뒤로 두 번 훑음(벡터 거리 변환 — 거의 정확)
  const near = new Int32Array(n * m).fill(-1)
  const rr = new Float32Array(n * m).fill(Infinity)
  const cx = (i: number) => sx0 + (i + 0.5) * C
  const cy = (j: number) => sy0 - (j + 0.5) * C
  for (let k = 0; k < nBase; k++) {
    const i = Math.floor((xs[2 * k] - sx0) / C)
    const j = Math.floor((sy0 - xs[2 * k + 1]) / C)
    if (i < 0 || j < 0 || i >= n || j >= m) continue
    const d = Math.hypot(xs[2 * k] - cx(i), xs[2 * k + 1] - cy(j))
    if (d < rr[j * n + i]) {
      rr[j * n + i] = d
      near[j * n + i] = k
    }
  }
  const take = (i: number, j: number, ii: number, jj: number) => {
    if (ii < 0 || jj < 0 || ii >= n || jj >= m) return
    const p = near[jj * n + ii]
    if (p < 0) return
    const d = Math.hypot(xs[2 * p] - cx(i), xs[2 * p + 1] - cy(j))
    if (d < rr[j * n + i]) {
      rr[j * n + i] = d
      near[j * n + i] = p
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        take(i, j, i - 1, j)
        take(i, j, i - 1, j - 1)
        take(i, j, i, j - 1)
        take(i, j, i + 1, j - 1)
      }
    for (let j = m - 1; j >= 0; j--)
      for (let i = n - 1; i >= 0; i--) {
        take(i, j, i + 1, j)
        take(i, j, i + 1, j + 1)
        take(i, j, i, j + 1)
        take(i, j, i - 1, j + 1)
      }
  }
  // 나눠 주기
  const sum = new Float64Array(n * m)
  const cnt = new Float64Array(n * m)
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      if (near[k] < 0) continue
      const r = rr[k] / C
      const v = zs[near[k]]
      const R = Math.ceil(r)
      for (let b = -R; b <= R; b++) {
        const jj = j + b
        if (jj < 0 || jj >= m) continue
        const w = Math.floor(Math.sqrt(Math.max(0, r * r - b * b)))
        for (let a = -w; a <= w; a++) {
          const ii = i + a
          if (ii < 0 || ii >= n) continue
          sum[jj * n + ii] += v
          cnt[jj * n + ii]++
        }
      }
    }
  let S = new Float32Array(n * m)
  for (let k = 0; k < S.length; k++) S[k] = cnt[k] ? sum[k] / cnt[k] : NaN
  for (let pass = 0; pass < 2; pass++) {
    const T = new Float32Array(n * m)
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        let s = 0
        let c = 0
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            const ii = i + a
            const jj = j + b
            if (ii < 0 || jj < 0 || ii >= n || jj >= m) continue
            const v = S[jj * n + ii]
            if (Number.isFinite(v)) {
              s += v
              c++
            }
          }
        T[j * n + i] = c ? s / c : NaN
      }
    S = T
  }
  // 옹벽 단절선 점까지 거리 (SMOOTH_FULL 안만)
  const wallD = new Float32Array(n * m).fill(Infinity)
  const WR = Math.ceil(SMOOTH_FULL / C) + 1
  for (let k = nBase; k < zs.length; k += 4) {
    const px = xs[2 * k]
    const py = xs[2 * k + 1]
    const ci = Math.floor((px - sx0) / C)
    const cj = Math.floor((sy0 - py) / C)
    for (let b = -WR; b <= WR; b++)
      for (let a = -WR; a <= WR; a++) {
        const ii = ci + a
        const jj = cj + b
        if (ii < 0 || jj < 0 || ii >= n || jj >= m) continue
        const d = Math.hypot(sx0 + (ii + 0.5) * C - px, sy0 - (jj + 0.5) * C - py)
        if (d < wallD[jj * n + ii]) wallD[jj * n + ii] = d
      }
  }
  const bil = (A: Float32Array, x: number, y: number) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x - sx0) / C - 0.5))
    const fy = Math.max(0, Math.min(m - 1.001, (sy0 - y) / C - 0.5))
    const i = Math.floor(fx)
    const j = Math.floor(fy)
    const u = fx - i
    const v = fy - j
    const k = j * n + i
    return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + n] * (1 - u) + A[k + n + 1] * u) * v
  }
  let wsum = 0
  let finite = 0
  let maxDiff = 0
  let maxAt: P = [0, 0]
  let maxR = 0
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i
      if (!Number.isFinite(z[k])) continue
      finite++
      const x = g.x0 + (i + 0.5) * g.cell
      const y = g.y0 - (j + 0.5) * g.cell
      const r = Math.min(bil(rr, x, y), bil(wallD, x, y))
      if (!(r > SMOOTH_FROM)) continue
      const t = Math.min(1, (r - SMOOTH_FROM) / (SMOOTH_FULL - SMOOTH_FROM))
      const w = t * t * (3 - 2 * t)
      const s = bil(S, x, y)
      if (!Number.isFinite(s)) continue
      const nz = z[k] + w * (s - z[k])
      if (Math.abs(nz - z[k]) > maxDiff) {
        maxDiff = Math.abs(nz - z[k])
        maxAt = [x, y]
        maxR = r
      }
      z[k] = nz
      wsum += w
    }
  return { share: finite ? wsum / finite : 0, maxDiff, maxAt, maxR }
}

/** 마지막 성긴 곳 부드럽게 결과 (시험·확인용) — 바꾼 몫(0~1)·가장 크게 바뀐 높이(m)와 그 자리(5179)·자료 점까지 거리 */
export let lastSmooth: { share: number; maxDiff: number; maxAt: P; maxR: number } | null = null

/** 1:5,000 반 섞기 무게 (파일 머리 설명) */
const ALT_W = 0.5
/** 1:5,000이 덮는 가장자리에서 섞기를 0까지 줄이는 폭(m) */
const ALT_FADE = 30

/** 마지막 1:5,000 반 섞기 결과 (시험·확인용) — 섞은 칸 몫, 두 면 차이 중앙값·위 10%(m) */
export let lastAlt: { share: number; medDiff: number; p90Diff: number } | null = null

/** 골짜기·능선 잇기 설정 (시험에서 바꿔 봄): on · 꺾임으로 볼 각(°, 앞뒤 win m 점과 이루는 각이 이보다 작으면) · 앞뒤 거리(m) · 아래 등고선 꺾임을 찾는 거리(m) · 이은 선 둘레에 다른 높이 등고선이 없어야 할 거리(m) */
export const SKEL = { on: true, maxAng: 130, win: 12, reach: 150, clear: 6, ridges: false }

/** 마지막 골짜기·능선 잇기 결과 (시험·확인용) — 찾은 꺾임 수, 이은 선 수(골짜기·능선), 더한 점 수 */
export let lastSkel: { bends: number; valleys: number; ridges: number; added: number } | null = null

/** 골짜기·능선 잇기를 하지 않을 곳: 도로 면 안, 옹벽·석축 선 10m 안 */
function skeletonAvoid(n: NgiiData, near: (x: number, y: number) => boolean): (x: number, y: number) => boolean {
  const GC = 50
  const polys = new Map<string, P[][][]>()
  const bbox = (rings: P[][]) => {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const r of rings)
      for (const [x, y] of r) {
        x0 = Math.min(x0, x)
        y0 = Math.min(y0, y)
        x1 = Math.max(x1, x)
        y1 = Math.max(y1, y)
      }
    return [x0, y0, x1, y1]
  }
  const put = <T,>(m: Map<string, T[]>, b: number[], v: T, pad: number) => {
    for (let i = Math.floor((b[0] - pad) / GC); i <= Math.floor((b[2] + pad) / GC); i++)
      for (let j = Math.floor((b[1] - pad) / GC); j <= Math.floor((b[3] + pad) / GC); j++) {
        const k = `${i}_${j}`
        const a = m.get(k)
        if (a) a.push(v)
        else m.set(k, [v])
      }
  }
  for (const g of n.roads) {
    const rings = ringsXY(g)
    const b = bbox(rings)
    if (!near((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) && !near(b[0], b[1]) && !near(b[2], b[3])) continue
    // 다각형 하나 = 바깥 고리 + 구멍 (ringsXY는 모든 고리를 펼침 — 짝홀 규칙으로 판정)
    put(polys, b, rings, 0)
  }
  const walls = new Map<string, [number, number, number, number][]>()
  for (const w of n.walls) {
    if ((w.h ?? 0) < 0.2) continue
    for (const line of linesOf(w.geom)) {
      const pts = line.map(([lo, la]) => wgs84ToUtmk(lo, la)) as P[]
      for (let i = 0; i + 1 < pts.length; i++) {
        const sg: [number, number, number, number] = [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]
        if (!near(sg[0], sg[1])) continue
        put(walls, [Math.min(sg[0], sg[2]), Math.min(sg[1], sg[3]), Math.max(sg[0], sg[2]), Math.max(sg[1], sg[3])], sg, 10)
      }
    }
  }
  const inRings = (rings: P[][], x: number, y: number) => {
    let c = false
    for (const r of rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i]
        const [xj, yj] = r[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
      }
    return c
  }
  return (x, y) => {
    const k = `${Math.floor(x / GC)}_${Math.floor(y / GC)}`
    for (const rings of polys.get(k) ?? []) if (inRings(rings, x, y)) return true
    for (const [ax, ay, bx, by] of walls.get(k) ?? []) if (segDist(x, y, x, y, ax, ay, bx, by) < 10) return true
    return false
  }
}

/** 두 선분 사이 가장 짧은 거리 (만나면 0) */
function segDist(px: number, py: number, qx: number, qy: number, ax: number, ay: number, bx: number, by: number): number {
  const ptSeg = (x: number, y: number, x1: number, y1: number, x2: number, y2: number) => {
    const dx = x2 - x1
    const dy = y2 - y1
    const L2 = dx * dx + dy * dy
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)) : 0
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy)
  }
  const d1 = (qx - px) * (ay - py) - (qy - py) * (ax - px)
  const d2 = (qx - px) * (by - py) - (qy - py) * (bx - px)
  const d3 = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  const d4 = (bx - ax) * (qy - ay) - (by - ay) * (qx - ax)
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0
  return Math.min(ptSeg(px, py, ax, ay, bx, by), ptSeg(qx, qy, ax, ay, bx, by), ptSeg(ax, ay, px, py, qx, qy), ptSeg(bx, by, px, py, qx, qy))
}

/**
 * 등고선 꺾임으로 골짜기·능선 선을 만들어 그 위 점을 돌려줌 (파일 머리 설명 — ArcGIS Topo to Raster(ANUDEM)의 생각을 단순하게).
 * 등고선마다 가장 많이 꺾인 점을 찾고, 꺾인 끝이 오르막을 가리키면 골짜기·내리막이면 능선. 한 간격 아래 등고선의 같은 종류 꺾임 중
 * 내리막 쪽으로 가장 가까운 것과 이어(사이에 다른 등고선을 지나지 않을 때만) 4m마다 직선 높이 점을 둔다.
 */
function skeletonPoints(lines: { pts: P[]; z: number }[], near: (x: number, y: number) => boolean, avoid: (x: number, y: number) => boolean): { xs: number[]; zs: number[]; bends: number; valleys: number; ridges: number } {
  const out = { xs: [] as number[], zs: [] as number[], bends: 0, valleys: 0, ridges: 0 }
  if (!SKEL.on || lines.length < 3) return out
  const step = contourStep(lines.map((l) => l.z))
  // 선분 칸 색인 (20m)
  const GC = 20
  const segs: [number, number, number, number, number][] = [] // ax, ay, bx, by, z
  const grid = new Map<string, number[]>()
  for (const { pts, z } of lines)
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const id = segs.length
      segs.push([ax, ay, bx, by, z])
      const i0 = Math.floor(Math.min(ax, bx) / GC)
      const i1 = Math.floor(Math.max(ax, bx) / GC)
      const j0 = Math.floor(Math.min(ay, by) / GC)
      const j1 = Math.floor(Math.max(ay, by) / GC)
      for (let ii = i0; ii <= i1; ii++)
        for (let jj = j0; jj <= j1; jj++) {
          const k = `${ii}_${jj}`
          const a = grid.get(k)
          if (a) a.push(id)
          else grid.set(k, [id])
        }
    }
  /** 선분 p→q와 만나는 등고선 선분들: [p에서의 비율, 높이] */
  const crossings = (px: number, py: number, qx: number, qy: number): [number, number][] => {
    const ids = new Set<number>()
    const i0 = Math.floor(Math.min(px, qx) / GC)
    const i1 = Math.floor(Math.max(px, qx) / GC)
    const j0 = Math.floor(Math.min(py, qy) / GC)
    const j1 = Math.floor(Math.max(py, qy) / GC)
    const L = Math.hypot(qx - px, qy - py)
    for (let ii = i0; ii <= i1; ii++)
      for (let jj = j0; jj <= j1; jj++) {
        // 선분에서 먼 칸은 건너뜀
        const cx = (ii + 0.5) * GC
        const cy = (jj + 0.5) * GC
        if (L > 0 && Math.abs((qx - px) * (cy - py) - (qy - py) * (cx - px)) / L > GC) continue
        for (const id of grid.get(`${ii}_${jj}`) ?? []) ids.add(id)
      }
    const res: [number, number][] = []
    const rx = qx - px
    const ry = qy - py
    for (const id of ids) {
      const [ax, ay, bx, by, z] = segs[id]
      const sx = bx - ax
      const sy = by - ay
      const den = rx * sy - ry * sx
      if (Math.abs(den) < 1e-12) continue
      const t = ((ax - px) * sy - (ay - py) * sx) / den
      const u = ((ax - px) * ry - (ay - py) * rx) / den
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) res.push([t, z])
    }
    return res.sort((a, b) => a[0] - b[0])
  }
  /** 선분 p→q에서 SKEL.clear m 안에 높이가 [lo, hi] 밖인 등고선이 지나는지 */
  const nearOther = (px: number, py: number, qx: number, qy: number, lo: number, hi: number): boolean => {
    const r = SKEL.clear
    const i0 = Math.floor((Math.min(px, qx) - r) / GC)
    const i1 = Math.floor((Math.max(px, qx) + r) / GC)
    const j0 = Math.floor((Math.min(py, qy) - r) / GC)
    const j1 = Math.floor((Math.max(py, qy) + r) / GC)
    const seen = new Set<number>()
    for (let ii = i0; ii <= i1; ii++)
      for (let jj = j0; jj <= j1; jj++)
        for (const id of grid.get(`${ii}_${jj}`) ?? []) {
          if (seen.has(id)) continue
          seen.add(id)
          const [ax, ay, bx, by, z] = segs[id]
          if (z >= lo && z <= hi) continue
          if (segDist(px, py, qx, qy, ax, ay, bx, by) < r) return true
        }
    return false
  }
  // ── 꺾임 찾기 (4m 간격으로 다시 나눈 점에서)
  const RS = 4
  const W = Math.max(2, Math.round(SKEL.win / RS))
  type Bend = { x: number; y: number; z: number; dx: number; dy: number; kind: 1 | -1 } // kind 1 = 골짜기, −1 = 능선, (dx, dy) = 내리막 방향
  const bends: Bend[] = []
  const cosMax = Math.cos((SKEL.maxAng * Math.PI) / 180)
  for (const { pts, z } of lines) {
    const rs: P[] = [pts[0]]
    let carry = 0
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1]
      const [bx, by] = pts[i]
      const d = Math.hypot(bx - ax, by - ay)
      let t = RS - carry
      while (t <= d) {
        rs.push([ax + ((bx - ax) * t) / d, ay + ((by - ay) * t) / d])
        t += RS
      }
      carry = d - (t - RS)
    }
    const closed = pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1
    const n = rs.length
    if (n < 2 * W + 3) continue
    const at = (i: number) => rs[closed ? ((i % n) + n) % n : i]
    const cosAt = new Float64Array(n).fill(-1)
    for (let i = closed ? 0 : W; i < (closed ? n : n - W); i++) {
      const [x, y] = at(i)
      const [ax, ay] = at(i - W)
      const [bx, by] = at(i + W)
      const ux = ax - x
      const uy = ay - y
      const wx = bx - x
      const wy = by - y
      const lu = Math.hypot(ux, uy)
      const lw = Math.hypot(wx, wy)
      if (lu < 1e-6 || lw < 1e-6) continue
      cosAt[i] = (ux * wx + uy * wy) / (lu * lw)
    }
    for (let i = 0; i < n; i++) {
      const c = cosAt[i]
      if (c < cosMax) continue
      // 앞뒤 W 안에서 가장 날카로운 점만
      let best = true
      for (let k = -W; k <= W && best; k++) {
        if (!k) continue
        const j = closed ? (((i + k) % n) + n) % n : i + k
        if (j < 0 || j >= n) continue
        if (cosAt[j] > c || (cosAt[j] === c && k < 0)) best = false
      }
      if (!best) continue
      const [x, y] = at(i)
      if (!near(x, y)) continue
      const [ax, ay] = at(i - W)
      const [bx, by] = at(i + W)
      const lu = Math.hypot(ax - x, ay - y)
      const lw = Math.hypot(bx - x, by - y)
      let tx = -((ax - x) / lu + (bx - x) / lw)
      let ty = -((ay - y) / lu + (by - y) / lw)
      const tl = Math.hypot(tx, ty)
      if (tl < 1e-6) continue
      tx /= tl
      ty /= tl
      // 꺾인 끝이 가리키는 쪽으로 처음 만나는 다른 높이 등고선
      const hit = crossings(x + tx * 0.5, y + ty * 0.5, x + tx * SKEL.reach, y + ty * SKEL.reach).find(([, hz]) => Math.abs(hz - z) > 0.01)
      if (!hit) continue
      const kind: 1 | -1 = hit[1] > z ? 1 : -1
      bends.push({ x, y, z, dx: kind === 1 ? -tx : tx, dy: kind === 1 ? -ty : ty, kind })
    }
  }
  out.bends = bends.length
  // ── 한 간격 아래 같은 종류 꺾임과 잇기
  const byLevel = new Map<number, Bend[]>()
  for (const b of bends) {
    const k = Math.round(b.z * 100)
    const a = byLevel.get(k)
    if (a) a.push(b)
    else byLevel.set(k, [b])
  }
  for (const b of bends) {
    if (b.kind === -1 && !SKEL.ridges) continue
    const lower = byLevel.get(Math.round((b.z - step) * 100))
    if (!lower) continue
    let best: Bend | null = null
    let bd = Infinity
    for (const c of lower) {
      if (c.kind !== b.kind) continue
      const vx = c.x - b.x
      const vy = c.y - b.y
      const d = Math.hypot(vx, vy)
      if (d < 1 || d > SKEL.reach || d >= bd) continue
      // b의 내리막 쪽에 있고, c에서 보면 b가 오르막 쪽
      if ((vx * b.dx + vy * b.dy) / d < 0.5 || (vx * c.dx + vy * c.dy) / d < 0.5) continue
      bd = d
      best = c
    }
    if (!best) continue
    const vx = best.x - b.x
    const vy = best.y - b.y
    // 끝 1m씩 빼고 다른 등고선을 지나면 안 이음
    const f = 1 / bd
    if (crossings(b.x + vx * f, b.y + vy * f, best.x - vx * f, best.y - vy * f).length) continue
    // 이은 선 SKEL.clear m 안에 두 끝 높이 밖의 등고선이 있으면 안 이음 — 등고선이 몰린 깎은 비탈에서 엉뚱한 높이가 들어갔음(광산 6.4m 솟음)
    if (nearOther(b.x, b.y, best.x, best.y, best.z - 0.01, b.z + 0.01)) continue
    const k = Math.max(1, Math.round(bd / RS))
    const px: number[] = []
    const pz: number[] = []
    let bad = false
    for (let j = 0; j <= k && !bad; j++) {
      const t = j / k
      const x = b.x + vx * t
      const y = b.y + vy * t
      // 도로 면·옹벽 둘레는 안 씀 — 도심 등고선 꺾임은 대개 골짜기가 아니라 도로·옹벽 (광산 도로 위 오차 1.08 → 1.13m로 나빠졌음)
      if (avoid(x, y)) bad = true
      else if (j > 0 && j < k && near(x, y)) {
        px.push(x, y)
        pz.push(b.z + (best.z - b.z) * t)
      }
    }
    if (bad) continue
    if (b.kind === 1) out.valleys++
    else out.ridges++
    out.xs.push(...px)
    out.zs.push(...pz)
  }
  return out
}

/** 등고선(10m마다 채움)·표고점(구조물 둘레 뺌)을 삼각망 점으로 */
function gatherPoints(contours: { geom: NgiiData['contours'][number]['geom']; z: number }[], spotsIn: { lon: number; lat: number; z: number }[], near: (x: number, y: number) => boolean, skipSpot: (x: number, y: number) => boolean, cut: (pts: P[]) => P[][] = (l) => [l]) {
  const xs: number[] = []
  const zs: number[] = []
  const seen = new Set<string>()
  const add = (x: number, y: number, z: number) => {
    if (!near(x, y) || !Number.isFinite(z)) return
    const k = `${Math.round(x * 2)}_${Math.round(y * 2)}`
    if (seen.has(k)) return
    seen.add(k)
    xs.push(x, y)
    zs.push(z)
  }
  const lines: { pts: P[]; z: number }[] = []
  for (const c of contours)
    for (const pts of linesOf(c.geom).flatMap((line) => cut(line.map(([lo, la]) => wgs84ToUtmk(lo, la)) as P[]))) {
      if (Number.isFinite(c.z) && pts.some(([x, y]) => near(x, y))) lines.push({ pts, z: c.z })
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i]
        add(x, y, c.z)
        if (i + 1 < pts.length) {
          const [bx, by] = pts[i + 1]
          const k = Math.floor(Math.hypot(bx - x, by - y) / 10)
          for (let j = 1; j <= k; j++) add(x + ((bx - x) * j) / (k + 1), y + ((by - y) * j) / (k + 1), c.z)
        }
      }
    }
  const nContour = zs.length
  const spots: { x: number; y: number; z: number }[] = []
  for (const s of spotsIn) {
    const [x, y] = wgs84ToUtmk(s.lon, s.lat)
    if (skipSpot(x, y)) continue
    add(x, y, s.z)
    if (near(x, y)) spots.push({ x, y, z: s.z })
  }
  return { xs, zs, nContour, lines, spots }
}

/** 정밀도로지도 맞춤: 도로 면 안에서 실측점부터 줄여 가는 거리(m) · 도로 밖으로 줄여 가는 폭(m) · 이보다 크게 어긋난 점은 안 씀(m) · 보정 면 칸(m) */
const HD_REACH = 60
const HD_SIDE = 20
const HD_MAX = 15
const HD_CELL = 4
/** 도로 위 표고점 잇기: reach = 가장 가까운 도로 위 표고점에서 이 거리(m)까지 서서히 줄임, tol = 지형과 이만큼(m) 안 다른 몫은 그대로 둠 (시험에서 바꿔 봄) */
export const ROAD_SPOT = { reach: 120, tol: 1 }

/** 마지막 도로 위 표고점 잇기 결과 (시험·확인용) — 쓴 표고점 수, 고친 칸 몫, 바뀐 높이 중앙값·위 10%(m) */
export let lastRoadSpots: { spots: number; share: number; med: number; p90: number } | null = null

/** 마지막 정밀도로지도 맞춤 결과 (시험·확인용) — 쓴 점 수, 기준 차이, 고친 칸 몫, 맞추기 전 차이 중앙값·위 10%(m) */
export let lastRoadFit: { pts: number; offset: number; share: number; med: number; p90: number } | null = null

/** 링(평면 m)들을 칸에 칠함 — 짝홀 규칙, 칸 가운데 기준 */
function fillRings(rings: P[][], g: Spec, mask: Uint8Array, v = 1) {
  let ymin = Infinity
  let ymax = -Infinity
  for (const r of rings) for (const [, y] of r) {
    if (y < ymin) ymin = y
    if (y > ymax) ymax = y
  }
  const j0 = Math.max(0, Math.floor((g.y0 - ymax) / g.cell))
  const j1 = Math.min(g.ny - 1, Math.ceil((g.y0 - ymin) / g.cell))
  const xsAt: number[] = []
  for (let j = j0; j <= j1; j++) {
    const y = g.y0 - (j + 0.5) * g.cell
    xsAt.length = 0
    for (const r of rings)
      for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
        const [ax, ay] = r[k]
        const [bx, by] = r[i]
        if (ay > y !== by > y) xsAt.push(ax + ((y - ay) * (bx - ax)) / (by - ay))
      }
    xsAt.sort((a, b) => a - b)
    for (let t = 0; t + 1 < xsAt.length; t += 2) {
      const i0 = Math.max(0, Math.ceil((xsAt[t] - g.x0) / g.cell - 0.5))
      const i1 = Math.min(g.nx - 1, Math.floor((xsAt[t + 1] - g.x0) / g.cell - 0.5))
      for (let i = i0; i <= i1; i++) mask[j * g.nx + i] = v
    }
  }
}

/** 면 도형(경위도)의 링들을 평면 m로 */
function polysXY(geom: NgiiData['roads'][number]): P[][][] {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates
  return polys.map((poly) => poly.map((r) => r.map(([lo, la]) => wgs84ToUtmk(lo, la) as P)))
}
const ringsXY = (geom: NgiiData['roads'][number]): P[][] => polysXY(geom).flat()

/** 상자 흐림 (가로·세로, 합) */
function boxSum(src: Float32Array, W: number, H: number, rad: number): Float32Array {
  const tmp = new Float32Array(W * H)
  const out = new Float32Array(W * H)
  for (let r = 0; r < H; r++) {
    let s = 0
    const o = r * W
    for (let c = -rad; c < W + rad; c++) {
      if (c + rad < W && c + rad >= 0) s += src[o + c + rad]
      if (c - rad - 1 >= 0 && c - rad - 1 < W) s -= src[o + c - rad - 1]
      if (c >= 0 && c < W) tmp[o + c] = s
    }
  }
  for (let c = 0; c < W; c++) {
    let s = 0
    for (let r = -rad; r < H + rad; r++) {
      if (r + rad < H && r + rad >= 0) s += tmp[(r + rad) * W + c]
      if (r - rad - 1 >= 0 && r - rad - 1 < H) s -= tmp[(r - rad - 1) * W + c]
      if (r >= 0 && r < H) out[r * W + c] = s
    }
  }
  return out
}

/** 칸 거리(칸 수, 8방향 근사): seed > 0인 칸에서 */
function distCells(seed: ArrayLike<number>, W: number, H: number): Float32Array {
  const dist = new Float32Array(W * H).fill(1e9)
  for (let i = 0; i < W * H; i++) if (seed[i] > 0) dist[i] = 0
  for (let r = 0; r < H; r++)
    for (let c = 0; c < W; c++) {
      const i = r * W + c
      if (c > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1)
      if (r > 0) dist[i] = Math.min(dist[i], dist[i - W] + 1)
      if (r > 0 && c > 0) dist[i] = Math.min(dist[i], dist[i - W - 1] + 1.414)
      if (r > 0 && c + 1 < W) dist[i] = Math.min(dist[i], dist[i - W + 1] + 1.414)
    }
  for (let r = H - 1; r >= 0; r--)
    for (let c = W - 1; c >= 0; c--) {
      const i = r * W + c
      if (c + 1 < W) dist[i] = Math.min(dist[i], dist[i + 1] + 1)
      if (r + 1 < H) dist[i] = Math.min(dist[i], dist[i + W] + 1)
      if (r + 1 < H && c + 1 < W) dist[i] = Math.min(dist[i], dist[i + W + 1] + 1.414)
      if (r + 1 < H && c > 0) dist[i] = Math.min(dist[i], dist[i + W - 1] + 1.414)
    }
  return dist
}

/**
 * 도로 고침의 무게(0~1): 도로 면 칸 1, 도로 밖은 가장자리에서 HD_SIDE 안에 0까지 — 옹벽·석축 선과 다리·고가 상판 칸은 못 지남.
 * 정밀도로지도 맞춤과 도로 위 표고점 잇기가 같이 씀. road = 도로 면 칸(상판 칸 뺌)
 */
function roadWeights(g: Spec, roads: P[][][], decks: P[][][], wallLines: P[][]): { wgt: Float32Array; road: Uint8Array } {
  const { nx, ny, cell, x0, y0 } = g
  const N = nx * ny
  const road = new Uint8Array(N)
  for (const rr of roads) fillRings(rr, g, road, 1)
  const block = new Uint8Array(N)
  for (const rr of decks) fillRings(rr, g, block, 1)
  for (const line of wallLines)
    for (let t = 0; t + 1 < line.length; t++) {
      const [ax, ay] = line[t]
      const [bx, by] = line[t + 1]
      const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 2)))
      for (let q = 0; q <= k; q++) {
        const i = Math.floor((ax + ((bx - ax) * q) / k - x0) / cell)
        const j = Math.floor((y0 - (ay + ((by - ay) * q) / k)) / cell)
        if (i >= 0 && j >= 0 && i < nx && j < ny) block[j * nx + i] = 1
      }
    }
  // 도로 밖 거리: 도로 칸에서 넓혀 감(8방향, 옹벽·상판 칸은 못 지남)
  const steps = Math.ceil(HD_SIDE / cell)
  const side = new Uint8Array(N).fill(255)
  let front: number[] = []
  for (let k = 0; k < N; k++)
    if (road[k] && !block[k]) {
      side[k] = 0
      front.push(k)
    }
  for (let s = 1; s <= steps && front.length; s++) {
    const next: number[] = []
    for (const k of front) {
      const j = Math.floor(k / nx)
      const i = k - j * nx
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
          const q = jj * nx + ii
          if (side[q] <= s || block[q]) continue
          side[q] = s
          next.push(q)
        }
    }
    front = next
  }
  // 무게: 도로 밖 거리로 줄이고, 2m 칸 계단(옹벽 선을 칸으로 칠한 것)이 톱니로 보이지 않게 3×3 평균 두 번
  let wgt = new Float32Array(N)
  for (let k = 0; k < N; k++) {
    if (side[k] === 255) continue
    const t = 1 - (side[k] * cell) / HD_SIDE
    if (t > 0) wgt[k] = t * t * (3 - 2 * t)
  }
  for (let pass = 0; pass < 2; pass++) {
    const nw = new Float32Array(N)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        let sum = 0
        let cnt = 0
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di
            const jj = j + dj
            if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
            sum += wgt[jj * nx + ii]
            cnt++
          }
        nw[j * nx + i] = sum / cnt
      }
    wgt = nw
  }
  for (let k = 0; k < N; k++) if (block[k]) road[k] = 0
  return { wgt, road }
}

/** 도로 위 표고점 잇기 (파일 머리 설명) — z를 바로 고침.
 *  도로 칸마다 도로를 따라(도로 칸만 지나는 거리) 가장 가까운 표고점 둘을 찾아 거리 비율로 잇는다 — 처음엔 도로 위 표고점끼리 평면 삼각망을
 *  만들었는데, 블록 건너 다른 도로(높은 길)의 표고점과 이어져 낮은 도로가 9m 솟았음(광천동). 도로 밖은 가까운 도로 칸의 고침을 평균해 이어 받음 */
function fillFromRoadSpots(z: Float32Array, g: Spec, spots: { x: number; y: number; z: number }[], wgt: Float32Array, road: Uint8Array): typeof lastRoadSpots {
  const { nx, ny, cell, x0, y0 } = g
  const N = nx * ny
  const sz: number[] = []
  const seedCell: number[] = []
  const used = new Set<number>()
  for (const p of spots) {
    const i = Math.floor((p.x - x0) / cell)
    const j = Math.floor((y0 - p.y) / cell)
    if (i < 0 || j < 0 || i >= nx || j >= ny || !Number.isFinite(p.z)) continue
    const k = j * nx + i
    if (!road[k] || used.has(k)) continue
    used.add(k)
    sz.push(p.z)
    seedCell.push(k)
  }
  if (sz.length < 2) return null
  // 도로를 따라 가까운 표고점 둘 (다익스트라, 칸마다 다른 표고점 두 개까지)
  const maxD = (ROAD_SPOT.reach * 4) / cell
  const l1 = new Int32Array(N).fill(-1)
  const l2 = new Int32Array(N).fill(-1)
  const d1 = new Float32Array(N).fill(Infinity)
  const d2 = new Float32Array(N).fill(Infinity)
  // 이진 힙 (거리, 칸, 표고점)
  const hd: number[] = []
  const hc: number[] = []
  const hl: number[] = []
  const push = (d: number, c: number, l: number) => {
    let i = hd.length
    hd.push(d)
    hc.push(c)
    hl.push(l)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (hd[p] <= hd[i]) break
      ;[hd[p], hd[i]] = [hd[i], hd[p]]
      ;[hc[p], hc[i]] = [hc[i], hc[p]]
      ;[hl[p], hl[i]] = [hl[i], hl[p]]
      i = p
    }
  }
  const pop = (): [number, number, number] => {
    const top: [number, number, number] = [hd[0], hc[0], hl[0]]
    const d = hd.pop()!
    const c = hc.pop()!
    const l = hl.pop()!
    if (hd.length) {
      hd[0] = d
      hc[0] = c
      hl[0] = l
      let i = 0
      for (;;) {
        const a = 2 * i + 1
        const b = a + 1
        let m = i
        if (a < hd.length && hd[a] < hd[m]) m = a
        if (b < hd.length && hd[b] < hd[m]) m = b
        if (m === i) break
        ;[hd[m], hd[i]] = [hd[i], hd[m]]
        ;[hc[m], hc[i]] = [hc[i], hc[m]]
        ;[hl[m], hl[i]] = [hl[i], hl[m]]
        i = m
      }
    }
    return top
  }
  seedCell.forEach((c, l) => push(0, c, l))
  while (hd.length) {
    const [d, c, l] = pop()
    if (l1[c] === l || l2[c] === l) continue
    if (l1[c] < 0) {
      l1[c] = l
      d1[c] = d
    } else if (l2[c] < 0) {
      l2[c] = l
      d2[c] = d
    } else continue
    const j = Math.floor(c / nx)
    const i = c - j * nx
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue
        const ii = i + di
        const jj = j + dj
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
        const q = jj * nx + ii
        if (!road[q] || l2[q] >= 0 || l1[q] === l) continue
        const nd = d + (di && dj ? 1.414 : 1)
        if (nd <= maxD) push(nd, q, l)
      }
  }
  // 도로 칸의 고침: 두 표고점 사이를 거리 비율로(하나뿐이면 그 높이), 가까운 표고점에서 reach까지 줄임, 지형과 tol 안 다른 몫은 그대로
  const D = new Float32Array(N)
  const M = new Float32Array(N)
  for (let k = 0; k < N; k++) {
    if (l1[k] < 0 || !Number.isFinite(z[k])) continue
    const a = d1[k]
    const t = 1 - (a * cell) / ROAD_SPOT.reach
    if (t <= 0) continue
    const zr = l2[k] >= 0 ? (sz[l1[k]] * d2[k] + sz[l2[k]] * a) / (a + d2[k]) : sz[l1[k]]
    const diff = zr - z[k]
    const over = Math.sign(diff) * Math.max(0, Math.abs(diff) - ROAD_SPOT.tol)
    D[k] = t * t * (3 - 2 * t) * over
    M[k] = 1
  }
  // 도로 밖(무게가 있는 칸)은 둘레 20m 안 도로 칸 고침의 평균
  const rad = Math.ceil(HD_SIDE / cell)
  const sD = boxSum(D, nx, ny, rad)
  const sM = boxSum(M, nx, ny, rad)
  let fixed = 0
  const moved: number[] = []
  for (let k = 0; k < N; k++) {
    const f = wgt[k]
    if (f <= 0 || !Number.isFinite(z[k])) continue
    const v = M[k] ? D[k] : sM[k] > 0 ? sD[k] / sM[k] : 0
    if (v === 0) continue
    const d = f * v
    z[k] += d
    fixed++
    if ((k & 7) === 0) moved.push(Math.abs(d))
  }
  moved.sort((a, b) => a - b)
  return { spots: sz.length, share: fixed / N, med: moved[moved.length >> 1] ?? 0, p90: moved[Math.floor(moved.length * 0.9)] ?? 0 }
}

/** 정밀도로지도 노면 높이에 맞춤 (파일 머리 설명) — z를 바로 고침 */
function fitRoadHeights(z: Float32Array, g: Spec, hd: { x: number; y: number; z: number }[], wgt: Float32Array): typeof lastRoadFit {
  const { nx, ny, cell, x0, y0 } = g
  const N = nx * ny
  // 1) 차이 (노면 − 지형)
  const pts: { x: number; y: number; r: number }[] = []
  for (const p of hd) {
    const i = Math.floor((p.x - x0) / cell)
    const j = Math.floor((y0 - p.y) / cell)
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue
    const v = z[j * nx + i]
    if (Number.isFinite(v)) pts.push({ x: p.x, y: p.y, r: p.z - v })
  }
  if (pts.length < 20) return null
  const sorted = pts.map((p) => p.r).sort((a, b) => a - b)
  const offset = sorted[sorted.length >> 1]
  const absd = pts.map((p) => Math.abs(p.r - offset)).sort((a, b) => a - b)
  const use = pts.filter((p) => Math.abs(p.r - offset) <= HD_MAX)
  // 2) 보정 면 (4m 칸): 가까운 점 평균(12m 창), 점이 없는 칸은 넓은 창(68m) 평균, 가장 가까운 점에서 HD_REACH까지 줄임
  const C = HD_CELL
  const W = Math.ceil((nx * cell) / C) + 1
  const H = Math.ceil((ny * cell) / C) + 1
  const S = new Float32Array(W * H)
  const K = new Float32Array(W * H)
  for (const p of use) {
    const i = Math.floor((p.x - x0) / C)
    const j = Math.floor((y0 - p.y) / C)
    if (i < 0 || j < 0 || i >= W || j >= H) continue
    S[j * W + i] += p.r - offset
    K[j * W + i] += 1
  }
  const s1 = boxSum(S, W, H, 1)
  const k1 = boxSum(K, W, H, 1)
  const RB = Math.round(34 / C)
  const s2 = boxSum(S, W, H, RB)
  const k2 = boxSum(K, W, H, RB)
  const dist = distCells(K, W, H)
  const V = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const t = 1 - (dist[i] * C) / HD_REACH
    if (t <= 0) continue
    const fade = t * t * (3 - 2 * t)
    const a = Math.min(1, k1[i])
    const v1 = k1[i] > 0 ? s1[i] / k1[i] : 0
    const v2 = k2[i] > 0 ? s2[i] / k2[i] : 0
    V[i] = fade * (a * v1 + (1 - a) * v2)
  }
  // 4) 더하기 (보정 면은 겹선형으로 읽음)
  let fixed = 0
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      const f = wgt[k]
      if (f <= 0 || !Number.isFinite(z[k])) continue
      const fx = (((i + 0.5) * cell) / C) - 0.5
      const fy = (((j + 0.5) * cell) / C) - 0.5
      const ci = Math.max(0, Math.min(W - 2, Math.floor(fx)))
      const cj = Math.max(0, Math.min(H - 2, Math.floor(fy)))
      const u = Math.max(0, Math.min(1, fx - ci))
      const w = Math.max(0, Math.min(1, fy - cj))
      const v =
        (1 - w) * ((1 - u) * V[cj * W + ci] + u * V[cj * W + ci + 1]) + w * ((1 - u) * V[(cj + 1) * W + ci] + u * V[(cj + 1) * W + ci + 1])
      if (v === 0) continue
      z[k] += f * v
      fixed++
    }
  return { pts: use.length, offset, share: fixed / N, med: absd[absd.length >> 1], p90: absd[Math.floor(absd.length * 0.9)] }
}

/** 마지막 평평한 삼각형 보정 결과 (시험·확인용) */
export let lastFlatFix: { flat: number; added: number; domes: number; same: number } | null = null

/**
 * 곡면 보간 설정 (시험에서 바꿔 봄): on · 고침 한도(등고선 간격의 몇 배) · 옹벽 단절선에서 이 거리(m)까지 고침을 줄임 · 변이 이보다 긴 삼각형은 안 고침(m)
 * · flatW: 1:1,000 등고선 면에서는 평평한 삼각형일수록 다 쓰고, 세 꼭짓점 높이 차가 간격의 flatW배면 0 (1:5,000만 쓰는 면은 모두 다 씀)
 */
export const CURVE = { on: true, clamp: 0.3, wallFade: 8, maxEdge: 150, flatW: 1.5 }

/** 마지막 곡면 보간 결과 (시험·확인용) — 고친 칸 몫, 바뀐 높이 중앙값·위 10%(m) */
export let lastCurve: { share: number; med: number; p90: number; max: number; step: number } | null = null

/**
 * 곡면 보간(Clough–Tocher, SciPy CloughTocher2DInterpolator와 같은 식)과 선형 삼각망의 차이 — 칸마다 (곡면 − 평면), 등고선 간격 × CURVE.clamp로 묶음.
 * 꼭짓점 기울기는 2겹 이웃 점에 2차 곡면을 거리 무게로 맞춘 기울기. 평면 삼각형은 둥근 등성이를 깎고 골짜기를 메우는데(등고선 걸러 빼기 시험 — 능선 −1.07m, 골짜기 +1.24m),
 * 삼각형 안을 이웃 기울기에 맞는 3차 곡면으로 바꾸면 등성이는 볼록·골짜기는 오목하게 이어진다
 */
function curveDelta(xs: number[], zs: number[], del: Delaunator<ArrayLike<number>>, g: Spec, step: number, flatW = 0): Float32Array {
  const { x0, y0, nx, ny, cell } = g
  const out = new Float32Array(nx * ny)
  const tri = del.triangles
  const he = del.halfedges
  const nP = zs.length
  // 꼭짓점 이웃 (한 겹)
  const deg = new Int32Array(nP + 1)
  for (let e = 0; e < tri.length; e++) deg[tri[e] + 1]++
  for (let i = 0; i < nP; i++) deg[i + 1] += deg[i]
  const adj = new Int32Array(tri.length)
  const fill = deg.slice(0, nP)
  for (let e = 0; e < tri.length; e++) {
    const a = tri[e]
    const b = tri[e % 3 === 2 ? e - 2 : e + 1]
    adj[fill[a]++] = b
  }
  // 경계 변(반대편이 없는 변)은 거꾸로 이웃이 빠지므로 채움
  const extra = new Map<number, number[]>()
  for (let e = 0; e < tri.length; e++)
    if (he[e] < 0) {
      const a = tri[e]
      const b = tri[e % 3 === 2 ? e - 2 : e + 1]
      const l = extra.get(b)
      if (l) l.push(a)
      else extra.set(b, [a])
    }
  const nb1 = (i: number): number[] => {
    const r: number[] = []
    for (let k = deg[i]; k < deg[i + 1]; k++) r.push(adj[k])
    const ex = extra.get(i)
    if (ex) r.push(...ex)
    return r
  }
  const gx = new Float64Array(nP).fill(NaN)
  const gy = new Float64Array(nP).fill(NaN)
  const grad = (i: number) => {
    if (!Number.isNaN(gx[i])) return
    const set = new Set<number>()
    for (const a of nb1(i)) {
      set.add(a)
      for (const b of nb1(a)) set.add(b)
    }
    set.delete(i)
    const px = xs[2 * i]
    const py = xs[2 * i + 1]
    const pz = zs[i]
    // 가중 최소제곱: dz = b dx + c dy + d dx² + e dx dy + f dy² (5×5), 점이 모자라면 평면 (2×2)
    const quad = set.size >= 7
    const m = quad ? 5 : 2
    const A = new Float64Array(m * m)
    const B = new Float64Array(m)
    const v = new Float64Array(5)
    for (const j of set) {
      const dx = xs[2 * j] - px
      const dy = xs[2 * j + 1] - py
      const r2 = dx * dx + dy * dy
      if (r2 < 1e-6) continue
      const w = 1 / r2
      v[0] = dx
      v[1] = dy
      v[2] = dx * dx
      v[3] = dx * dy
      v[4] = dy * dy
      const dz = zs[j] - pz
      for (let a = 0; a < m; a++) {
        B[a] += w * v[a] * dz
        for (let b = 0; b < m; b++) A[a * m + b] += w * v[a] * v[b]
      }
    }
    // 가우스 소거
    const x = new Float64Array(m)
    let ok = true
    for (let c = 0; c < m && ok; c++) {
      let piv = c
      for (let r = c + 1; r < m; r++) if (Math.abs(A[r * m + c]) > Math.abs(A[piv * m + c])) piv = r
      if (Math.abs(A[piv * m + c]) < 1e-12) ok = false
      else {
        if (piv !== c) {
          for (let k = 0; k < m; k++) [A[c * m + k], A[piv * m + k]] = [A[piv * m + k], A[c * m + k]]
          ;[B[c], B[piv]] = [B[piv], B[c]]
        }
        for (let r = c + 1; r < m; r++) {
          const f = A[r * m + c] / A[c * m + c]
          for (let k = c; k < m; k++) A[r * m + k] -= f * A[c * m + k]
          B[r] -= f * B[c]
        }
      }
    }
    if (ok)
      for (let r = m - 1; r >= 0; r--) {
        let sum = B[r]
        for (let k = r + 1; k < m; k++) sum -= A[r * m + k] * x[k]
        x[r] = sum / A[r * m + r]
      }
    gx[i] = ok && Number.isFinite(x[0]) ? x[0] : 0
    gy[i] = ok && Number.isFinite(x[1]) ? x[1] : 0
  }
  const lim = CURVE.clamp * step
  const cen = (t: number): [number, number] => {
    const a = tri[t]
    const b = tri[t + 1]
    const c = tri[t + 2]
    return [(xs[2 * a] + xs[2 * b] + xs[2 * c]) / 3, (xs[2 * a + 1] + xs[2 * b + 1] + xs[2 * c + 1]) / 3]
  }
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]
    const b = tri[t + 1]
    const c = tri[t + 2]
    const ax = xs[2 * a]
    const ay = xs[2 * a + 1]
    const bx = xs[2 * b]
    const by = xs[2 * b + 1]
    const qx = xs[2 * c]
    const qy = xs[2 * c + 1]
    if (Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(qx - bx, qy - by), Math.hypot(ax - qx, ay - qy)) > CURVE.maxEdge) continue
    const det = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
    if (Math.abs(det) < 1e-9) continue
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - x0) / cell))
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, qx) - x0) / cell))
    const j0 = Math.max(0, Math.floor((y0 - Math.max(ay, by, qy)) / cell))
    const j1 = Math.min(ny - 1, Math.ceil((y0 - Math.min(ay, by, qy)) / cell))
    if (i0 > i1 || j0 > j1) continue
    const f1 = zs[a]
    const f2 = zs[b]
    const f3 = zs[c]
    // 평평한 삼각형(같은 높이 세 점)도 곡면으로 — 등성이·골짜기 끝이 판으로 남지 않게
    grad(a)
    grad(b)
    grad(c)
    const e12x = bx - ax
    const e12y = by - ay
    const e23x = qx - bx
    const e23y = qy - by
    const e31x = ax - qx
    const e31y = ay - qy
    const df12 = gx[a] * e12x + gy[a] * e12y
    const df21 = -(gx[b] * e12x + gy[b] * e12y)
    const df23 = gx[b] * e23x + gy[b] * e23y
    const df32 = -(gx[c] * e23x + gy[c] * e23y)
    const df31 = gx[c] * e31x + gy[c] * e31y
    const df13 = -(gx[a] * e31x + gy[a] * e31y)
    const c3000 = f1
    const c2100 = (df12 + 3 * c3000) / 3
    const c2010 = (df13 + 3 * c3000) / 3
    const c0300 = f2
    const c1200 = (df21 + 3 * c0300) / 3
    const c0210 = (df23 + 3 * c0300) / 3
    const c0030 = f3
    const c1020 = (df31 + 3 * c0030) / 3
    const c0120 = (df32 + 3 * c0030) / 3
    const c2001 = (c2100 + c2010 + c3000) / 3
    const c0201 = (c1200 + c0300 + c0210) / 3
    const c0021 = (c1020 + c0120 + c0030) / 3
    // 이웃 삼각형 무게중심으로 C1 조건 (꼭짓점 k 맞은편 변의 이웃)
    const gk = [-0.5, -0.5, -0.5]
    const opp = [t + 1, t + 2, t] // a 맞은편 = b→c, b 맞은편 = c→a, c 맞은편 = a→b
    for (let k = 0; k < 3; k++) {
      const h = he[opp[k]]
      if (h < 0) continue
      const [yx, yy] = cen(h - (h % 3))
      const l1 = ((by - qy) * (yx - qx) + (qx - bx) * (yy - qy)) / det
      const l2 = ((qy - ay) * (yx - qx) + (ax - qx) * (yy - qy)) / det
      const l3 = 1 - l1 - l2
      const cc = [l1, l2, l3]
      let v: number
      if (k === 0) v = (2 * cc[2] + cc[1] - 1) / (2 - 3 * cc[2] - 3 * cc[1])
      else if (k === 1) v = (2 * cc[0] + cc[2] - 1) / (2 - 3 * cc[0] - 3 * cc[2])
      else v = (2 * cc[1] + cc[0] - 1) / (2 - 3 * cc[1] - 3 * cc[0])
      if (Number.isFinite(v)) gk[k] = v
    }
    const c0111 = (gk[0] * (-c0300 + 3 * c0210 - 3 * c0120 + c0030) + (-c0300 + 2 * c0210 - c0120 + c0021 + c0201)) / 2
    const c1011 = (gk[1] * (-c0030 + 3 * c1020 - 3 * c2010 + c3000) + (-c0030 + 2 * c1020 - c2010 + c2001 + c0021)) / 2
    const c1101 = (gk[2] * (-c3000 + 3 * c2100 - 3 * c1200 + c0300) + (-c3000 + 2 * c2100 - c1200 + c2001 + c0201)) / 2
    const c1002 = (c1101 + c1011 + c2001) / 3
    const c0102 = (c1101 + c0111 + c0201) / 3
    const c0012 = (c1011 + c0111 + c0021) / 3
    const c0003 = (c1002 + c0102 + c0012) / 3
    // 평평한 삼각형일수록 다 씀: 세 꼭짓점 높이 차가 등고선 간격의 flatW배면 0 (flatW 0이면 모두 다 씀)
    const fw = flatW > 0 ? Math.max(0, 1 - (Math.max(f1, f2, f3) - Math.min(f1, f2, f3)) / (step * flatW)) : 1
    if (fw <= 0) continue
    for (let j = j0; j <= j1; j++) {
      const py = y0 - (j + 0.5) * cell
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * cell
        const l1 = ((by - qy) * (px - qx) + (qx - bx) * (py - qy)) / det
        const l2 = ((qy - ay) * (px - qx) + (ax - qx) * (py - qy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue
        const mn = Math.min(l1, l2, l3)
        const b1 = l1 - mn
        const b2 = l2 - mn
        const b3 = l3 - mn
        const b4 = 3 * mn
        const w =
          b1 ** 3 * c3000 + 3 * b1 ** 2 * b2 * c2100 + 3 * b1 ** 2 * b3 * c2010 + 3 * b1 ** 2 * b4 * c2001 + 3 * b1 * b2 ** 2 * c1200 +
          6 * b1 * b2 * b4 * c1101 + 3 * b1 * b3 ** 2 * c1020 + 6 * b1 * b3 * b4 * c1011 + 3 * b1 * b4 ** 2 * c1002 + b2 ** 3 * c0300 +
          3 * b2 ** 2 * b3 * c0210 + 3 * b2 * b3 ** 2 * c0120 + 3 * b2 ** 2 * b4 * c0201 + 6 * b2 * b3 * b4 * c0111 + 3 * b2 * b4 ** 2 * c0102 + b3 ** 3 * c0030 +
          3 * b3 ** 2 * b4 * c0021 + 3 * b3 * b4 ** 2 * c0012 + b4 ** 3 * c0003
        const lin = l1 * f1 + l2 * f2 + l3 * f3
        const d = (w - lin) * fw
        if (Number.isFinite(d)) out[j * nx + i] = Math.max(-lim, Math.min(lim, d))
      }
    }
  }
  return out
}

/** 대지 중심 ±half 범위의 2m 격자. 수치지도가 없거나 점이 모자라면 null */
export function fineTerrain(n: NgiiData, center: [number, number], half: number): TerrainGrid | null {
  const [cx, cy] = wgs84ToUtmk(center[0], center[1])
  const cell = FINE_CELL
  const x0 = Math.floor((cx - half) / cell) * cell
  const y0 = Math.ceil((cy + half) / cell) * cell
  const nx = Math.ceil((cx + half - x0) / cell)
  const ny = Math.ceil((y0 - (cy - half)) / cell)
  const spec: Spec = { x0, y0, nx, ny, cell }
  const lim = half + PAD
  const near = (x: number, y: number) => Math.abs(x - cx) <= lim && Math.abs(y - cy) <= lim

  // ── 점: 등고선 꼭짓점(긴 변은 10m마다 채움) + 표고점·기준점, 0.5m 안 겹친 점은 하나만
  const zones = structureZones(n, (p) => wgs84ToUtmk(p[0], p[1]))
  // 상판 옆 변을 따라 그린 등고선은 땅이 아니라 뺌 (deckContours.ts)
  const offDeck = deckContourCutter((n.bridges ?? []).flatMap((b) => polysXY(b.geom).filter((r) => drawsContours(b.deck, r))))
  const { xs, zs, nContour, lines: lines5179, spots } = gatherPoints(n.contours, n.spots, near, (x, y) => zones.nearRamp(x, y) || zones.onDeck(x, y), offDeck)
  if (zs.length < 10) return null

  // ── 골짜기·능선 잇기 (파일 머리 설명): 등고선 꺾임을 이은 선 위 점을 더함 (평평한 삼각형 보정 앞)
  const skAvoid = skeletonAvoid(n, near)
  {
    const sk = skeletonPoints(lines5179, near, skAvoid)
    lastSkel = { bends: sk.bends, valleys: sk.valleys, ridges: sk.ridges, added: sk.zs.length }
    xs.push(...sk.xs)
    zs.push(...sk.zs)
  }

  // 올린 도엽 안인지 (경위도 사각형 → 5179에서 1차식으로 충분)
  const lonAt = (() => {
    const p0 = wgs84ToUtmk(center[0], center[1])
    const px = wgs84ToUtmk(center[0] + 0.01, center[1])
    const py = wgs84ToUtmk(center[0], center[1] + 0.01)
    const a = (px[0] - p0[0]) / 0.01
    const b = (py[0] - p0[0]) / 0.01
    const c = (px[1] - p0[1]) / 0.01
    const d = (py[1] - p0[1]) / 0.01
    const det = a * d - b * c
    return (x: number, y: number): P => {
      const dx = x - p0[0]
      const dy = y - p0[1]
      return [center[0] + (d * dx - b * dy) / det, center[1] + (-c * dx + a * dy) / det]
    }
  })()
  const inSheets = (x: number, y: number) => {
    const [lo, la] = lonAt(x, y)
    return n.sheets.some(({ bounds: b }) => lo >= b[0] && lo <= b[2] && la >= b[1] && la <= b[3])
  }

  // ── 평평한 삼각형 보정: 거리 비율 높이 면의 점을 더해 삼각망을 다시
  {
    const del0 = new Delaunator(Float64Array.from(xs))
    const add2 = flatFixPoints(xs, zs, nContour, del0, lines5179, spots, spec, inSheets)
    lastFlatFix = { flat: add2.flat, added: add2.zs.length, domes: add2.domes, same: add2.same }
    for (let i = 0; i < add2.zs.length; i++) {
      xs.push(add2.xs[2 * i], add2.xs[2 * i + 1])
      zs.push(add2.zs[i])
    }
  }

  // ── 1차 삼각망 (옹벽 없이)
  const del1 = new Delaunator(Float64Array.from(xs))
  const z1 = tinGrid(xs, zs, spec, del1)
  // ── 곡면 보간 (파일 머리 설명): 평면 삼각형과의 차이 — 옹벽 높이는 평면에서 읽고, 차이는 옹벽 단절선을 넣은 뒤 더함
  lastCurve = null
  // 1:1,000 등고선은 옹벽·축대·깎은 비탈까지 그려 매끈한 땅이라는 가정이 덜 맞음 — 평평한 삼각형(등성이·골짜기 끝)에만 (파일 머리 설명)
  const detailed = n.pick?.contour !== '5000' && n.sheets.some((s) => s.scale === 1000)
  const step1 = contourStep(lines5179.map((l) => l.z))
  const curve = CURVE.on ? curveDelta(xs, zs, del1, spec, step1, detailed ? CURVE.flatW : 0) : null
  const g1: TerrainGrid = { ...spec, z: z1, source: 'map', version: n.terrainYear ?? n.year }

  // ── 옹벽·석축·제방을 단절선으로: 양옆 0.3m에 h만큼 벌어진 점
  const bx: number[] = [...xs]
  const bz: number[] = [...zs]
  let walls = 0
  for (const w of n.walls) {
    const h = w.h ?? 0
    if (!w.top || h < 0.2) continue
    for (const line of linesOf(w.geom)) {
      const pts = line.map(([lo, la]) => wgs84ToUtmk(lo, la)) as P[]
      if (pts.length < 2 || !pts.some(([x, y]) => near(x, y))) continue
      // 지하주차장 경사로·지하차도 옹벽 (꼭짓점 절반 넘게 둘레 안)은 단절선으로 쓰지 않음
      if (pts.filter(([x, y]) => zones.nearRamp(x, y)).length * 2 > pts.length) continue
      // 낮은 쪽: 기본은 오른쪽, 1차 삼각망이 반대로 0.5m 넘게 기울면 왼쪽
      let lowRight = true
      {
        let best = 0
        let bi = 0
        for (let i = 0; i + 1 < pts.length; i++) {
          const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
          if (L > best) {
            best = L
            bi = i
          }
        }
        if (best > 0) {
          const [ax, ay] = pts[bi]
          const [qx, qy] = pts[bi + 1]
          const mx = (ax + qx) / 2
          const my = (ay + qy) / 2
          const lx = -(qy - ay) / best
          const ly = (qx - ax) / best
          const zl = sampleAt(g1, z1, mx + lx * 5, my + ly * 5)
          const zr = sampleAt(g1, z1, mx - lx * 5, my - ly * 5)
          if (Number.isFinite(zl) && Number.isFinite(zr) && zl < zr - 0.5) lowRight = false
        }
      }
      const isLow = (side: number) => (lowRight ? side < 0 : side > 0)
      // 표고점으로 높이 맞추기: 30m 안 낮은 쪽(또는 높은 쪽) 표고점과 1차 삼각망 + h/2의 차이 평균
      let bias = 0
      {
        const diffs: number[] = []
        for (const s of spots) {
          const r = nearestOnLine(pts, s.x, s.y)
          if (r.d > 30 || r.side === 0) continue
          // 선 위(가장 가까운 점)의 1차 삼각망 높이를 가운데로 보고, 표고점이 있는 쪽 높이와 맞춘다 (표고점과 벽 사이는 평평하다고 봄)
          const zLine = sampleAt(g1, z1, r.x, r.y)
          if (!Number.isFinite(zLine)) continue
          diffs.push(isLow(r.side) ? s.z - (zLine - h / 2) : s.z - (zLine + h / 2))
        }
        if (diffs.length) bias = Math.max(-h / 2, Math.min(h / 2, diffs.reduce((a, b) => a + b, 0) / diffs.length))
      }
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i]
        const [qx, qy] = pts[i + 1]
        const L = Math.hypot(qx - ax, qy - ay)
        if (L < 1e-6) continue
        const lx = -(qy - ay) / L
        const ly = (qx - ax) / L
        const k = Math.max(1, Math.ceil(L / BREAK_STEP))
        for (let j = 0; j <= k; j++) {
          if (j === k && i + 2 < pts.length) continue // 다음 변이 넣음
          const px = ax + ((qx - ax) * j) / k
          const py = ay + ((qy - ay) * j) / k
          if (!near(px, py)) continue
          const zm = sampleAt(g1, z1, px, py)
          if (!Number.isFinite(zm)) continue
          const zTop = zm + h / 2 + bias
          const zBot = zm - h / 2 + bias
          // 왼쪽 점, 오른쪽 점
          const leftHigh = lowRight
          bx.push(px + lx * BREAK_OFFSET, py + ly * BREAK_OFFSET, px - lx * BREAK_OFFSET, py - ly * BREAK_OFFSET)
          bz.push(leftHigh ? zTop : zBot, leftHigh ? zBot : zTop)
        }
      }
      walls++
    }
  }
  const z = walls ? tinGrid(bx, bz, spec) : z1
  if (curve) {
    // 옹벽이 있으면 단절선 삼각망에 같은 곡면 차이를 더하되, 옹벽 점에서 CURVE.wallFade m까지는 0에서 서서히
    const seed = new Uint8Array(nx * ny)
    for (let p = xs.length; p < bx.length; p += 2) {
      const i = Math.floor((bx[p] - x0) / cell)
      const j = Math.floor((y0 - bx[p + 1]) / cell)
      if (i >= 0 && j >= 0 && i < nx && j < ny) seed[j * nx + i] = 1
    }
    const dw = walls ? distCells(seed, nx, ny) : null
    let fixed = 0
    let maxMove = 0
    const moved: number[] = []
    for (let k = 0; k < z.length; k++) {
      let d = curve[k]
      if (!d) continue
      const f = dw ? Math.min(1, (dw[k] * cell) / CURVE.wallFade) : 1
      d *= f
      z[k] += d
      if (walls) z1[k] += d // 1차 면(옹벽 없는, 1:5,000 섞기에서 견줌)도 같은 몫
      if (Math.abs(d) > 0.01) {
        fixed++
        maxMove = Math.max(maxMove, Math.abs(d))
        if ((k & 7) === 0) moved.push(Math.abs(d))
      }
    }
    moved.sort((p, q) => p - q)
    lastCurve = { share: fixed / z.length, med: moved[moved.length >> 1] ?? 0, p90: moved[Math.floor(moved.length * 0.9)] ?? 0, max: maxMove, step: step1 }
  }

  // ── 성긴 곳 부드럽게 (자료 점에서 먼 칸만)
  const sm = smoothSparse(z, spec, bx, bz, zs.length)
  lastSmooth = sm

  // ── 1:5,000 반 섞기 (파일 머리 설명)
  lastAlt = null
  const alt = n.alt5000
  const sheets5 = n.sheets.filter((s) => s.scale === 5000)
  if (alt && sheets5.length && alt.contours.length + alt.spots.length >= 10) {
    const in5 = (x: number, y: number) => {
      const [lo, la] = lonAt(x, y)
      return sheets5.some(({ bounds: b }) => lo >= b[0] && lo <= b[2] && la >= b[1] && la <= b[3])
    }
    const A = gatherPoints(alt.contours, alt.spots, near, (x, y) => zones.nearRamp(x, y) || zones.onDeck(x, y), offDeck)
    if (A.zs.length >= 10) {
      const skA = skeletonPoints(A.lines, near, skAvoid)
      A.xs.push(...skA.xs)
      A.zs.push(...skA.zs)
      const delA = new Delaunator(Float64Array.from(A.xs))
      const fixA = flatFixPoints(A.xs, A.zs, A.nContour, delA, A.lines, A.spots, spec, in5)
      for (let i = 0; i < fixA.zs.length; i++) {
        A.xs.push(fixA.xs[2 * i], fixA.xs[2 * i + 1])
        A.zs.push(fixA.zs[i])
      }
      const delA2 = new Delaunator(Float64Array.from(A.xs))
      const z5 = tinGrid(A.xs, A.zs, spec, delA2)
      if (CURVE.on) {
        const c5 = curveDelta(A.xs, A.zs, delA2, spec, contourStep(A.lines.map((l) => l.z)))
        for (let k = 0; k < z5.length; k++) z5[k] += c5[k]
      }
      smoothSparse(z5, spec, A.xs, A.zs, A.zs.length)
      // 견줄 1:1,000 면: 옹벽 없이, 같은 부드럽게
      let z1s = z
      if (walls) {
        z1s = Float32Array.from(z1)
        smoothSparse(z1s, spec, xs, zs, zs.length)
      }
      const N = nx * ny
      const d = new Float32Array(N)
      const ok = new Uint8Array(N)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          if (Number.isFinite(z5[k]) && Number.isFinite(z1s[k]) && in5(x0 + (i + 0.5) * cell, y0 - (j + 0.5) * cell)) {
            d[k] = z5[k] - z1s[k]
            ok[k] = 1
          }
        }
      // 가장자리 서서히: ALT_FADE 반경 상자 안 '섞는 칸' 비율 r → 2r − 1 (곧은 가장자리 0, 30m 안쪽 1)
      const R = Math.max(1, Math.round(ALT_FADE / cell))
      const S = new Float64Array((nx + 1) * (ny + 1))
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = (j + 1) * (nx + 1) + i + 1
          S[a] = ok[j * nx + i] + S[a - 1] + S[a - nx - 1] - S[a - nx - 2]
        }
      const diffs: number[] = []
      let mixed = 0
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const k = j * nx + i
          if (!ok[k] || !Number.isFinite(z[k])) continue
          const i0 = Math.max(0, i - R)
          const j0 = Math.max(0, j - R)
          const i1 = Math.min(nx, i + R + 1)
          const j1 = Math.min(ny, j + R + 1)
          const box = (i1 - i0) * (j1 - j0)
          const r = (S[j1 * (nx + 1) + i1] - S[j0 * (nx + 1) + i1] - S[j1 * (nx + 1) + i0] + S[j0 * (nx + 1) + i0]) / box
          const f = Math.max(0, Math.min(1, 2 * r - 1))
          if (f <= 0) continue
          z[k] += ALT_W * f * d[k]
          mixed++
          if ((k & 7) === 0) diffs.push(Math.abs(d[k]))
        }
      diffs.sort((a, b) => a - b)
      lastAlt = { share: mixed / N, medDiff: diffs[diffs.length >> 1] ?? 0, p90Diff: diffs[Math.floor(diffs.length * 0.9)] ?? 0 }
    }
  }

  // ── 도로 고침 무게 (도로 위 표고점 잇기·정밀도로지도 맞춤이 같이 씀)
  lastRoadSpots = null
  lastRoadFit = null
  const rw = n.roads.length
    ? roadWeights(
        spec,
        n.roads.map(ringsXY),
        // (터널 속 도로도 산의 땅을 고치지 않음)
        [...(n.bridges ?? []).filter((b) => b.deck !== 'underpass'), ...(n.tunnels ?? [])].map((b) => ringsXY(b.geom)),
        n.walls.filter((w) => w.top && (w.h ?? 0) >= 0.2).flatMap((w) => linesOf(w.geom).map((l) => l.map(([lo, la]) => wgs84ToUtmk(lo, la) as P))),
      )
    : null

  // ── 도로 위 표고점 잇기 (파일 머리 설명): 고른 표고점 + (1:1,000을 골랐으면) 반 섞는 1:5,000 표고점 중 도로 면 위의 것
  if (rw) {
    const rs = [...n.spots, ...(n.alt5000?.spots ?? [])]
      .map((q) => {
        const [x, y] = wgs84ToUtmk(q.lon, q.lat)
        return { x, y, z: q.z }
      })
      .filter((q) => near(q.x, q.y) && !zones.nearRamp(q.x, q.y) && !zones.onDeck(q.x, q.y))
    lastRoadSpots = fillFromRoadSpots(z, spec, rs, rw.wgt, rw.road)
  }

  // ── 정밀도로지도 노면 높이에 맞춤 (파일 머리 설명)
  if (rw && n.hdGround?.length) {
    const hdPts = n.hdGround
      .map((q) => {
        const [x, y] = wgs84ToUtmk(q.lon, q.lat)
        return { x, y, z: q.z }
      })
      .filter((q) => near(q.x, q.y) && !zones.nearRamp(q.x, q.y) && !zones.onDeck(q.x, q.y))
    lastRoadFit = fitRoadHeights(z, spec, hdPts, rw.wgt)
  }

  // ── 올린 도엽 밖은 비움
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (Number.isNaN(z[k])) continue
      if (!inSheets(x0 + (i + 0.5) * cell, y0 - (j + 0.5) * cell)) z[k] = NaN
    }
  return { ...spec, z, source: 'map', version: n.terrainYear ?? n.year, smoothShare: sm.share, altShare: lastAlt?.share ?? 0, roadFitShare: lastRoadFit?.share ?? 0, roadSpotShare: lastRoadSpots?.share ?? 0 }
}

const cache = new Map<string, TerrainGrid | null>()

/** 같은 수치지도·범위인지 가리는 열쇠 */
export function fineKey(n: NgiiData, center: [number, number], half: number): string {
  return `${n.sheets.map((s) => s.code).join(',')}|${n.pickSig}|${n.contours.length}|${n.spots.length}|${n.alt5000 ? n.alt5000.contours.length + '+' + n.alt5000.spots.length : '-'}|${n.walls.length}|${n.hdGround?.length ?? 0}|${n.garages?.length ?? 0},${n.bridges?.length ?? 0},${n.tunnels?.length ?? 0}|${center[0].toFixed(6)},${center[1].toFixed(6)}|${half}`
}

/** 이미 만든 격자 (없으면 undefined) — 일꾼이 만든 것도 여기 */
export function fineCacheGet(key: string): TerrainGrid | null | undefined {
  return cache.get(key)
}

export function fineCachePut(key: string, grid: TerrainGrid | null): void {
  if (cache.has(key)) return
  if (cache.size > 6) cache.clear()
  cache.set(key, grid)
}

/** 같은 수치지도·범위면 다시 만들지 않는다 (화면을 멈추지 않으려면 lib/terrainFineAsync의 fineTerrainAsync를 먼저) */
export function fineTerrainCached(n: NgiiData | null, center: [number, number], half: number): TerrainGrid | null {
  if (!n) return null
  const key = fineKey(n, center, half)
  if (!cache.has(key)) fineCachePut(key, fineTerrain(n, center, half))
  return cache.get(key)!
}

/** 세밀 지형이 수집 반경보다 넓게 덮는 폭(m) — 지형 분석 격자(반경 + 150m)까지 수치지도로 채우게 (2026-12-03) */
export const FINE_EXTRA = 160

/** 대지 주변 2m 지형의 범위(반쪽 길이): 수집 반경 + 160m, 최대 1,000m (2026-12-03 600m에서 넓힘 — 바깥 공개 지형과의 턱이 분석 범위 안에 생기지 않게) */
export function fineHalfFor(R: number): number {
  return Math.min(1000, R + FINE_EXTRA)
}

/** 바탕 지형(10m·공개 지형)이 세밀 지형보다 얼마나 높은지의 반대: 세밀 − 바탕의 중앙값 (겹치는 곳이 적으면 0) */
export function baseOffset(base: TerrainGrid, fine: TerrainGrid): number {
  const d: number[] = []
  /** 잰 높이에 맞추기 전 */
  const mapZ = fine.survey?.raw ?? fine.z
  const stride = Math.max(1, Math.floor(Math.sqrt((fine.nx * fine.ny) / 40000)))
  for (let j = 0; j < fine.ny; j += stride)
    for (let i = 0; i < fine.nx; i += stride) {
      const f = mapZ[j * fine.nx + i]
      if (!Number.isFinite(f)) continue
      const b = sampleAt(base, base.z, fine.x0 + (i + 0.5) * fine.cell, fine.y0 - (j + 0.5) * fine.cell)
      if (Number.isFinite(b)) d.push(f - b)
    }
  if (d.length < 50) return 0
  d.sort((a, b) => a - b)
  return d[d.length >> 1]
}

/** 세밀 지형 가장자리에서 바탕 지형으로 넘어가는 폭(m) */
const BLEND_W = 120

/**
 * 세밀 지형(있으면)과 10m 지형을 섞어 원하는 칸 크기의 격자로 (해발 높이).
 * 잰 높이가 있으면 맞추기 전 지도 높이로 섞고 surveyIn을 붙여 돌려줌 — 쓰는 쪽이 그 칸 크기에서 withSurvey로 맞춤
 */
export function compositeGrid(base: TerrainGrid | null, fine: TerrainGrid | null, center: [number, number], half: number, cell: number): TerrainGrid | null {
  if (!fine) return base
  const [cx, cy] = wgs84ToUtmk(center[0], center[1])
  const x0 = Math.floor((cx - half) / cell) * cell
  const y0 = Math.ceil((cy + half) / cell) * cell
  const nx = Math.ceil((cx + half - x0) / cell)
  const ny = Math.ceil((y0 - (cy - half)) / cell)
  const N = nx * ny
  const mapZ = fine.survey?.raw ?? fine.z
  const surveyIn = fine.survey?.inp ?? fine.surveyIn
  const z = new Float32Array(N).fill(NaN)
  const fz = new Float32Array(N)
  const bz = new Float32Array(N)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const X = x0 + (i + 0.5) * cell
      const Y = y0 - (j + 0.5) * cell
      fz[j * nx + i] = sampleAt(fine, mapZ, X, Y)
      bz[j * nx + i] = base ? sampleAt(base, base.z, X, Y) : NaN
    }
  // 2026-12-03 가장자리 턱 없애기: (1) 바탕 지형 전체를 세밀 지형 높이에 맞춤(중앙값 차이 — 공개 지형은 건물·나무가 섞여 평균 3m 높았음)
  // (2) 세밀 지형 가장자리에 남는 차이(30m 평균)를 바깥으로 이어 120m에 걸쳐 0으로 줄임
  const off = base ? baseOffset(base, fine) : 0
  const res = new Float32Array(N).fill(NaN)
  for (let k = 0; k < N; k++) if (Number.isFinite(fz[k]) && Number.isFinite(bz[k])) res[k] = fz[k] - (bz[k] + off)
  // 30m 상자 평균 (세밀·바탕이 다 있는 칸만) — 건물 하나 때문에 튀지 않게
  const r = Math.max(1, Math.round(15 / cell))
  const S = new Float64Array((nx + 1) * (ny + 1))
  const C = new Float64Array((nx + 1) * (ny + 1))
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const v = res[j * nx + i]
      const ok = Number.isFinite(v)
      const a = (j + 1) * (nx + 1) + i + 1
      S[a] = (ok ? v : 0) + S[a - 1] + S[a - nx - 1] - S[a - nx - 2]
      C[a] = (ok ? 1 : 0) + C[a - 1] + C[a - nx - 1] - C[a - nx - 2]
    }
  const boxAt = (i: number, j: number) => {
    const i0 = Math.max(0, i - r)
    const j0 = Math.max(0, j - r)
    const i1 = Math.min(nx, i + r + 1)
    const j1 = Math.min(ny, j + r + 1)
    const at = (A: Float64Array) => A[j1 * (nx + 1) + i1] - A[j0 * (nx + 1) + i1] - A[j1 * (nx + 1) + i0] + A[j0 * (nx + 1) + i0]
    const c = at(C)
    return c ? at(S) / c : 0
  }
  // 가까운 세밀 칸의 차이를 거리와 함께 퍼뜨림 (2번 훑는 거리 변환)
  const dist = new Float32Array(N).fill(Infinity)
  const val = new Float32Array(N)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (!Number.isFinite(fz[k])) continue
      dist[k] = 0
      // 가장자리 칸만 상자 평균이 쓰임 — 안쪽은 바깥으로 퍼지지 않으니 계산을 아낌
      const inner = i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && Number.isFinite(fz[k - 1]) && Number.isFinite(fz[k + 1]) && Number.isFinite(fz[k - nx]) && Number.isFinite(fz[k + nx])
      val[k] = inner ? 0 : boxAt(i, j)
    }
  const D2 = Math.SQRT2
  const relax = (k: number, m: number, w: number) => {
    if (dist[m] + w < dist[k]) {
      dist[k] = dist[m] + w
      val[k] = val[m]
    }
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i
      if (i > 0) relax(k, k - 1, 1)
      if (j > 0) {
        relax(k, k - nx, 1)
        if (i > 0) relax(k, k - nx - 1, D2)
        if (i + 1 < nx) relax(k, k - nx + 1, D2)
      }
    }
  for (let j = ny - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i
      if (i + 1 < nx) relax(k, k + 1, 1)
      if (j + 1 < ny) {
        relax(k, k + nx, 1)
        if (i + 1 < nx) relax(k, k + nx + 1, D2)
        if (i > 0) relax(k, k + nx - 1, D2)
      }
    }
  for (let k = 0; k < N; k++) {
    if (Number.isFinite(fz[k])) z[k] = fz[k]
    else if (Number.isFinite(bz[k])) {
      const t = Math.max(0, 1 - (dist[k] * cell) / BLEND_W)
      z[k] = bz[k] + off + (Number.isFinite(dist[k]) ? val[k] * t * t * (3 - 2 * t) : 0)
    }
  }
  const g: TerrainGrid = { x0, y0, cell, nx, ny, z, source: fine.source, version: fine.version, ...(fine.bare ? { bare: true } : {}), smoothShare: fine.smoothShare, altShare: fine.altShare, roadFitShare: fine.roadFitShare, roadSpotShare: fine.roadSpotShare }
  return surveyIn ? { ...g, surveyIn } : g
}
