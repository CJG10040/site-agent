// 프로젝트 데이터 구조.
// 요청서 5장(정보 유형), 6.1·6.2(시작 입력), 8.4(출처 기록), 8.5(해석 데이터)를 따른다.

import type { Geometry, Polygon, MultiPolygon } from 'geojson'

export const SCHEMA_VERSION = 1

export type StepId = 'brief' | 'question' | 'site' | 'data' | 'facts' | 'diagrams' | 'observe' | 'interpret' | 'report' | 'model' | 'law'

/** F-02 과제 맥락 + 6.1 시작 입력 */
export interface Brief {
  projectName: string
  program: string // 건축 프로그램
  theme: string // 과제명 또는 공모전 주제
  scale: string // 예상 규모·연면적
  targetUsers: string // 사용자·대상자
  nature: string // 설계 대상의 성격 (신축, 리노베이션 …)
  visit: '' | 'done' | 'planned' | 'none' // 현장답사 여부
  deliverables: string // 제출 결과물 형태
  materials: string // 이미 가진 사진·도면·메모
}

/** 6.2 첫 질문 + 4.2 개인의 관점 */
export interface FirstQuestion {
  curiosity: string // 이 대지를 통해 가장 궁금한 것
  lenses: string[] // 관심 관점
  lensOther: string
  avoid: string // 피하고 싶은 일반적인 해석
  personal: string // 이 대지를 고른 이유, 기억, 불편했던 점
}

export interface ParcelRef {
  pnu: string
  addr: string
  jibun: string // 예: "3-4대"
  jimok: string // 예: "대"
  jiga: number | null // 개별공시지가 (원/㎡)
  gosiYM: string | null // 기준 연월 "2025-01"
  areaM2: number // 지적 도형으로 계산한 면적
  geometry: Polygon | MultiPolygon
}

export interface Site {
  parcels: ParcelRef[]
  drawn: Polygon | null
  boundaryMode: 'parcels' | 'drawn'
  radiusM: number
  address: { road?: string; parcel?: string } | null
}

/** 8.4 권장 데이터 구조 */
export interface SourceRecord {
  source_id: string // 예: "S-03"
  source_name: string // 예: "브이월드 (국토교통부 공간정보 오픈플랫폼)"
  dataset_name: string // 예: "GIS건물통합정보"
  dataset_id: string // 예: "LT_C_BLDGINFO"
  retrieved_at: string // ISO 시각
  update_date: string | null // 데이터 갱신일 (제공되지 않으면 null)
  geometry: string // 조회 범위 설명
  coordinate_system: string
  spatial_scale: string // 예: "대지 경계", "반경 500m"
  time_range: string | null
  raw_ref: string | null // collected 안의 원본 키
  normalized_value: unknown
  unit: string | null
  license: string
  limitations: string
  original_url: string // 인증키는 제거하고 저장
  reliability: 'official' | 'computed' | 'user' | 'secondary' | 'web' // secondary = 민간 지도 서비스(카카오 등), web = 챗봇 웹 조사(학생 확인 전 · 2026-11-18)
  feature_count: number | null
  status: 'ok' | 'empty' | 'error'
  error: string | null
}

export type CardType =
  | 'FACT'
  | 'OBSERVATION'
  | 'INTERPRETATION'
  | 'TENSION'
  | 'OPPORTUNITY'
  | 'QUESTION'
  | 'HYPOTHESIS'
  | 'UNKNOWN'

export type CardStatus = 'draft' | 'confirmed' | 'rejected'

/** 현장 관찰(F-05, 화면 4)의 세부 정보 — OBSERVATION 카드에 붙는다 */
export interface ObservationDetail {
  photoIds: string[]
  location: { lon: number; lat: number; source: 'exif' | 'gps' | 'map' } | null
  /** 대지 중심에서 본 위치 (예: "대지 북동쪽 120m") — 저장 시 계산 */
  relative: string | null
  /** 관찰 시각 (현지 시각, "YYYY-MM-DDTHH:mm") */
  observedAt: string | null
  timeSource: 'exif' | 'now' | 'manual' | null
  senses: string[]
  actors: string[]
  actions: string[]
  feeling: string
  weather: string
  /** 자료(지도·공공데이터)에 없던 새로운 발견인지 */
  discovery: boolean
  /** 관련 사실 카드와의 관계 */
  links: { cardId: string; relation: 'match' | 'differ' }[]
}

/** 8.5 해석 데이터 구조를 카드 단위로 표현 */
export interface Card {
  id: string // 예: "F-01"
  /** 기기 사이에 관찰을 합칠 때 쓰는 고유값 (번호와 달리 바뀌지 않음) */
  uid?: string
  observation?: ObservationDetail
  type: CardType
  topic: string // 예: "규제", "주변 건물"
  text: string
  related_source_ids: string[]
  related_card_ids: string[]
  origin: 'data' | 'user' | 'chatbot'
  confidence: 'high' | 'medium' | 'low'
  human_validation_required: boolean
  status: CardStatus
  user_note: string
  /** 자동 생성 카드를 다시 만들 때 같은 항목을 찾기 위한 키 */
  auto_key: string | null
  /** 사용자가 문장을 고쳤는지 (고친 카드는 재생성 시 덮어쓰지 않음) */
  edited: boolean
  created_at: string
  updated_at: string
  history: { at: string; text: string }[]
  /** 챗봇 답변의 구조화된 항목 (예: 관점, 관계 유형, 공간적 행동, 장점, 위험 …) */
  fields?: Record<string, string>
  /** 이 카드를 만든 챗봇 왕복 단계 */
  round?: RoundId
  /** 요청서 F-12 사용자 반응 */
  reaction?: Reaction | null
}

/** 챗봇 왕복 단계: ① 관계·긴장·기회 ② 복수 해석·설계 질문 ③ 설계 가설 ④ 심화 ⑤ 추가 조사·요약 */
export type RoundId = 'R1' | 'R2' | 'R3' | 'R4' | 'R5'

/** 요청서 F-12: 동의 · 부분 동의 · 현장과 다름 · 중요하지 않음 · 더 조사하기 · 반대 해석 만들기 · 발전시키기 (직접 수정은 편집으로) */
export type Reaction = 'agree' | 'partial' | 'differs' | 'unimportant' | 'investigate' | 'counter' | 'develop'

/** 계획서 3.6 챗봇 세션: 보낸 프롬프트와 붙여넣은 답변 원문을 남긴다 */
export interface ChatSession {
  id: string
  round: RoundId
  createdAt: string
  prompt: string
  answer: string | null
  answeredAt: string | null
  chatbot: string
  importedCardIds: string[]
}

export interface CollectedLayer {
  dataset_id: string
  retrieved_at: string
  features: { type: 'Feature'; geometry: Geometry | null; properties: Record<string, unknown> }[]
}

/** 15-C 렌더링 모델 디테일 단계 */
/** 15-E 나무 규칙 (⑩ 3D 모형 '나무') */
export interface TreeSettings {
  /** 넓은 길(폭 minWidth m 이상)에 1:1,000 가로수가 없으면 양쪽 보도를 따라 spacing m마다 */
  street: boolean
  minWidth: number
  spacing: number
  /** 공원·녹지 안 parkSpacing m 격자 */
  park: boolean
  parkSpacing: number
}

/** 15-E 학생이 ⑩ 항공사진 지도에서 찍은 것 (경위도). sp = 고른 수종 (없으면 자치구 비율로) */
export interface TreeEdits {
  add: { lon: number; lat: number; sp?: string }[]
  /** 이 점 2.5m 안 나무를 뺌 (규칙이 바뀌어도 같은 자리면 계속 빠짐) */
  remove: { lon: number; lat: number }[]
  /** 선을 따라 spacing m마다 */
  rows: { line: [number, number][]; spacing: number; sp?: string }[]
}

/** ④ 항목별 자료: 1:1,000 수치지도 · 1:5,000 수치지도 · 정밀도로지도 · 브이월드(건물) · 안 씀 */
export type SourceId = '1000' | '5000' | 'hd' | 'vworld' | 'off'

export type RenderLevel = 'light' | 'normal' | 'detail'

/** 면을 얼마나 곱게 나눌지 (export/modelQuality.ts) */
export type MeshQuality = 'normal' | 'high' | 'max'
export type QualityPart = 'ground' | 'road' | 'tree'

/** 15-C 렌더링 모델 설정: 단계 + 켠 항목 (단계를 고르면 그 단계의 항목으로 바뀜) */
export interface RenderModelSettings {
  level: RenderLevel
  items: string[]
  /** 항목 목록의 판 (2 = 하천이 물·둔치 잔디·산책로로 나뉨 — modelItems.upgradeItems) */
  itemsVer?: number
  /** 렌더 재질 (2026-11-16): 사실적 + 무늬 / 사실적 단색 / 흰 모형 / 없음 — 없으면 'tex' */
  material?: 'tex' | 'flat' | 'white' | 'none'
  /** 지형 면에 브이월드 항공사진 입히기 */
  aerial?: boolean
  /** 내 대지를 주변 땅과 맞닿은 경계에서 가장 낮은 높이로 평평하게 (2026-12-23, 처음 꺼짐 — 바닥이 높이 0) */
  siteFlat?: boolean
  /** 면 품질 단계 (2026-12-23) — 없으면 보통 */
  quality?: MeshQuality
  /** 단계와 다르게 따로 고른 부분 (단계를 바꾸면 비움) */
  qualityBy?: Partial<Record<QualityPart, MeshQuality>>
}

/** 15-B 콘타 모형 도로 처리: 새김선 / 따로 자른 조각(얇은 재료) / 파내기(한 판 내려앉힘) */
export type ContourRoadMode = 'engrave' | 'pieces' | 'cutout'

/** 15-B 콘타 모형 설정 (2026-11-12 인터뷰: 기본 1:500, 우드락·폼보드 1~5mm, 재료 판 600×900) */
export interface ContourSettings {
  /** 축척 분모 (1:500 → 500) */
  scale: number
  /** 판 두께 (mm) — 등고 간격 = 두께 × 축척 */
  thickness: number
  /** 재료 판 가로·세로 (mm) */
  sheetW: number
  sheetH: number
  /** 모형 가로·세로 (mm, 정사각). 0 = 재료 판에 들어가는 가장 큰 것 */
  sizeMm: number
  roads: ContourRoadMode
}

export interface Project {
  schema: number
  id: string
  createdAt: string
  updatedAt: string
  lastExportedAt: string | null
  brief: Brief
  question: FirstQuestion
  site: Site
  collectedAt: string | null
  collectedRadiusM: number | null
  /**
   * 수집 범위 모양 (2026-12-19부터 'square' = 반경을 감싼 정사각형). 없으면 예전처럼 원으로 받은 자료 —
   * 사각·직사각·칸 채움 틀 도판의 모서리가 비어 있어 ⑥에서 다시 수집하라고 알림
   */
  collectedShape?: 'square'
  /** 수집할 때의 대지 경계 식별값 (대지가 바뀌었는지 알기 위함) */
  collectedSiteKey?: string | null
  /** 수집할 자료 묶음 (데이터 선택 화면). 없으면 전부 */
  dataSelection?: string[]
  /** 마지막 수집의 항목별 결과 (새로고침 후에도 보여 주기 위함) */
  collectLog?: { id: string; label: string; group: string; state: 'pending' | 'running' | 'ok' | 'empty' | 'error'; count?: number; message?: string; kept?: string }[]
  collected: Record<string, CollectedLayer>
  sources: SourceRecord[]
  cards: Card[]
  counters: Record<string, number>
  /** 챗봇 왕복 기록 */
  chatLog?: ChatSession[]
  /** 패널용 대지해석 요약문 (⑤ 단계 답변) */
  panelSummary?: string
  /** 리포트를 마지막으로 인쇄(PDF 저장)한 시각 */
  reportPrintedAt?: string
  /** ⑩ 3D 모형에서 .3dm·DXF를 마지막으로 내려받은 때 */
  modelExportedAt?: string
  /** 15-B 콘타 모형 설정 (축척·판 두께·재료 판·크기·도로 처리) */
  contour?: ContourSettings
  /** 15-C 렌더링 모델 단계·항목 */
  renderModel?: RenderModelSettings
  /** 15-D 지붕 구조를 건축물대장에서 조회할 반경 (m, 학생이 정함) */
  roofRadiusM?: number
  /** 15-E 나무 규칙 (없으면 기본: 넓은 길 15m·8m 간격, 공원·녹지 10m 격자) */
  trees?: TreeSettings
  /** 15-E 학생이 찍은 나무·지운 자리·줄로 심은 선 */
  treeEdits?: TreeEdits
  /** ④ 항목별로 쓸 자료 (학생이 기본에서 바꾼 것만, 키 = 수치지도 항목) — model/sourcePick.ts */
  sourcePick?: Partial<Record<string, SourceId>>
  /** 새 1:5,000에서 바뀐 곳은 옛 1:1,000 대신 1:5,000으로 (기본 켬, false면 끔) */
  sourceAuto?: boolean
  /** Phase 7 도판: 그리기 설정과 도판별 결론 */
  diagrams?: DiagramState
  /** Phase 12 종합 다이어그램 (⑧ 해석·가설에서 그림) */
  synth?: SynthState
  /** Phase 12 교수·조교·동료 피드백과 반영 */
  feedback?: Feedback[]
  /** 도판에서 학생이 고친 것 (2026-11-12): 잘못된 자료 빼기, 도판 위 표기 옮기기·숨기기 */
  edits?: ProjectEdits
  /** (예전) ⑩ 3D 모형 하천 깊이 강조 막대 (2026-11-17, 0~1.5) — 2026-11-18부터 어림 치수 modelDims.riverDepth(%)로. 읽기만(projectDims) */
  riverDepth?: number
  /** ⑩ 3D 모형 어림 치수 (2026-11-17): 기본값과 다르게 고친 것만 (키는 export/modelDims.ts DIM_DEFS) — 3D 모형에만 씀 */
  modelDims?: Partial<Record<string, number>>
  /** 설계안 (2026-11-21 묶음 C): 라이노 .3dm에서 올린 내 매스 — 여러 안을 저장해 골라 봄 */
  designs?: DesignScheme[]
  /** ⑪ 법규 검토 (2026-11-21 묶음 E3) */
  law?: LawState
  /** 보는 안: 설계안 id. 없으면 현황(대지 안 건물을 비운 빈 대지) */
  scenario?: string | null
  /** 직접 잰 높이 (2026-12-23 실측 높이) — 지형·도판·단면·모형이 지도 높이보다 먼저 따름 */
  survey?: SurveyState
}

// ───────────────────────── 실측 높이 (2026-12-23) ─────────────────────────
// 사용자 결정: 재는 방식은 둘 다(기준점과의 높이 차 / 해발), 자리는 경계 모서리 + 지도 아무 곳이나, 단이 있는 점만 바깥 높이를 더 적음,
// 안 잰 곳은 지도 그대로. 계산은 lib/surveyFit.ts, 고르고 고치는 규칙은 model/survey.ts.

export interface SurveyPoint {
  id: string
  /** 번호가 아니라 좌표로 — 경계를 바꿔도 남음 */
  lon: number
  lat: number
  /** 잰 값 (m): 방식에 따라 기준점과의 차이 / 해발. 아직 안 적었으면 null */
  v: number | null
  /** 경계의 단: 바깥(이웃·길 쪽) 높이. 칸을 열지 않았으면 없음 */
  out?: number | null
}

export interface SurveyState {
  mode: 'diff' | 'abs'
  /** 높이 차 방식의 기준점 (잰 점 하나의 id) — 그 점이 0 */
  base: string | null
  /** 기준점의 해발을 알면 그 값, 모르면 null(기준점의 지도 높이에 맞춤) */
  baseElev: number | null
  points: SurveyPoint[]
}

// ───────────────────────── 설계안 (2026-11-21 묶음 C) ─────────────────────────

export interface DesignScheme {
  id: string
  /** 'A안' 등 */
  name: string
  fileName: string
  /** 매스로 읽은 레이어 */
  layers: string[]
  createdAt: string
  /** 삼각형: 파일 좌표를 미터로 바꾼 것 (위치 맞춤 전). 꼭짓점 xyz + 세 개씩 번호 */
  mesh: { positions: number[]; indices: number[] }
  /** 위치 맞춤: 파일 좌표 → 대지 좌표(대지 중심 원점, x 동·y 북, m). 원점을 돌린 뒤(rot°, 반시계) 옮김. 앱이 내보낸 .3dm 위에 그렸으면 모두 0 */
  place: { dx: number; dy: number; dz: number; rot: number }
  /** 파일의 지구 기준점 (있으면 '기준점대로' 위치 맞춤에 씀) */
  anchor?: { lat: number; lon: number } | null
}

// ───────────────────────── 학생이 고친 것 (2026-11-12) ─────────────────────────
// 사용자 결정: ⑥ 도판 그림에서 눌러 '잘못된 점·도형 빼기'와 '표기 옮기기' / 모든 도판·분석에 반영 + 기록 / 다시 수집해도 유지.

/** 뺄 수 있는 자료 갈래 */
export type HideLayer = 'building' | 'stop' | 'station' | 'store' | 'poi' | 'park' | 'facility'

/** 자료 빼기: 수집 자료가 바뀌어도 같은 것을 다시 찾도록 위치(점·도형 가운데)와 이름으로 기억 */
export interface HideEdit {
  id: string
  layer: HideLayer
  lon: number
  lat: number
  name: string
  /** 목록에 보일 설명 (예: '건물 · 대광아파트 경비실 · 5층') */
  desc: string
  reason: string
  createdAt: string
}

/** 표기 옮기기·숨기기: 도판 하나의 글자 (같은 글이 여럿이면 몇 번째인지까지) */
export interface LabelEdit {
  id: string
  panelId: string
  /** 글 + '#' + 같은 글 중 순서 */
  key: string
  text: string
  dx: number
  dy: number
  hidden: boolean
  createdAt: string
}

export interface ProjectEdits {
  hides: HideEdit[]
  labels: LabelEdit[]
  /** 학생이 더한 건물 (2026-11-21 묶음 C5): 자료에 아직 없는 새 건물 — 지도에서 그리거나 라이노 '주변 변경' 레이어에서 */
  adds?: AddEdit[]
}

/** 더한 건물 하나 (다시 수집해도 유지) */
export interface AddEdit {
  id: string
  /** 외곽선 (경위도, 닫힌 고리) */
  ring: [number, number][]
  floors: number | null
  /** 높이(m) — 라이노에서 온 것 (없으면 층수 × 용도별 층고) */
  heightM?: number | null
  /** 건축물대장 주용도 코드 ('01000' 단독주택 등), 모르면 '' */
  use: string
  name: string
  reason: string
  source: 'map' | 'rhino'
  /** 필지 바닥 파일(2026-12-19)의 주변 필지 레이어에서 온 건물: 그 필지 번호 — 같은 필지를 다시 올리면 바꿈 */
  pnu?: string
  createdAt: string
}

// ───────────────────────── Phase 7 도판 ─────────────────────────

/** circle 원형 / square 사각형 / fill 칸 채움 + 분석 범위 점선·바깥 흐림 (2026-12-03 사용자 결정 — 고라니 도판처럼) */
export type FrameShape = 'circle' | 'square' | 'fill'
export type PaletteId = 'oneCobalt' | 'oneRed' | 'oneTerra' | 'oneForest' | 'oneOchre' | 'oneSepia' | 'oneFog' | 'oneBlack' | 'oneBlueprint' | 'std' | 'vivid' | 'cream' | 'dark' | 'default' | 'cvd' | 'mono' | 'paperSage' | 'paperNavy' | 'pastelBloom' | 'pastelSky' | 'pastelMint' | 'concrete' | 'brick' | 'wood' | 'metal' | 'night' | 'navy' | 'vividRed' | 'vividTeal' | 'theme'
/** 단계색 따로 고르기 (2026-12-03 사용자 결정 — 고라니처럼 묶음과 따로). auto = 묶음에 딸린 단계색 */
export type RampId = 'auto' | 'warm' | 'cool' | 'green' | 'plum' | 'mono'
export type SiteMark = 'outline' | 'fill' | 'dot'

/** 학생이 고친 색 (빈 칸 = 묶음 색 그대로). 줄 색은 자리별, 빈 문자열 = 그대로 */
export interface PaletteEdit {
  paper?: string
  ink?: string
  subtle?: string
  base?: string
  unknown?: string
  water?: string
  green?: string
  accent?: string
  seq?: string[]
  cat?: string[]
  div?: string[]
}

/** 도판 하나만 다른 색 (2026-11-12 사용자 결정: 보드 전체 + 도판별 덮어쓰기) */
/** 14-D 두 주제 겹쳐 보기 한 칸 */
export interface OverlaySpec {
  /** 아래 도판 id */
  base: string
  /** 위 도판 id */
  top: string
  /** 위 도판 진하기 0.15~1 */
  opacity: number
  /** fill 그대로 / lines 면을 테두리로 */
  mode: 'fill' | 'lines'
}

/** 테마색 하나로 만드는 색 조합 (2026-11-12 사용자 요청) */
export interface ThemeSpec {
  /** 테마색 #rrggbb */
  color: string
  /** 포인트색 #rrggbb (2026-11-20 '테마색 + 포인트색'). 있으면 새 방식, 없으면 예전 방식(조합·다른 조합)으로 짬 */
  point?: string
  /** 색 조합 (2026-12-31, diagrams/colorMix.ts): true 한 색 — 모든 도판을 주색의 농담과 회색으로 / false 여러 색. 없으면 예전에 저장된 테마색(예전 계산 그대로) */
  one?: boolean
  /** 범주색을 고르는 방식: 유사색 · 보색 · 세 색 */
  harmony: 'analog' | 'complement' | 'triad'
  /** 바탕: 흰색 · 미색 · 옅은 색 · 어둡게 */
  tone: 'light' | 'paper' | 'pastel' | 'dark'
  /** '다른 조합'을 누른 횟수 (범주색 순서·강조색을 바꿈) */
  variant: number
}

export interface PanelStyle {
  /** 다른 묶음 (없으면 보드 전체 묶음 + 전체 고친 색 위에 colors) */
  palette?: PaletteId
  /** 테마색으로 만든 조합 (palette보다 먼저) */
  theme?: ThemeSpec
  colors?: PaletteEdit
  /** 예전 단계색을 물려받던 도판: 보드 전체에서 그 단계색을 지운 뒤에도 그림이 그대로이게 남긴 것 */
  ramp?: RampId
}

export interface DiagramSettings {
  frame: FrameShape
  palette: PaletteId
  /** 보드 전체를 테마색 조합으로 (있으면 palette 대신) */
  theme?: ThemeSpec
  /** 단계색 (없거나 auto = 묶음에 딸린 것). 묶음·테마색 다음, 학생이 고친 색 전에 덮음 */
  ramp?: RampId
  /** 보드 전체 묶음에서 학생이 고친 색 */
  colors?: PaletteEdit
  /** 도판별 덮어쓰기 (도판 id → 묶음·색) */
  panelStyles?: Record<string, PanelStyle>
  /** white = 묶음의 종이색으로 칠함 / none = 투명 */
  background: 'white' | 'none'
  siteMark: SiteMark
  /** 고층 도판: 이 층수 이상 */
  highFloors: number
  /** 저층 도판: 이 층수 이하 */
  lowFloors: number
  sunDay: 'summer' | 'equinox' | 'winter'
  /** 그림자 시각 (한국 표준시, 시) */
  sunHour: number
  /** PNG 가로 픽셀 */
  pngWidth: number
  /** 바람장미 계절 (0 연중, 1 봄, 2 여름, 3 가을, 4 겨울) */
  windSeason: number
  /** 실시간 도로 속도 장면 번호 (-1 = 가장 최근) */
  speedSnap: number
  /** 가시권에서 강조할 계획 층수 */
  planFloors: number
  /** 단면 방향 회전(°, 시계방향): 0이면 남북·동서 */
  sectionAngle: number
  /** 단면 높이 과장 배율 (1 = 실제 비율, 2026-11-12 사용자 결정: 기본 1:1 + 과장 고르기) */
  sectionVex: number
  /** 단면 범위: site 대지와 주변(기본, 2026-11-12) / radius 수집 반경 전체 */
  sectionRange: 'site' | 'radius'
  /** 계산 결과(일조·가시권·바람·더위)·지형 칠하기: smooth 매끄럽게(기본, 14-B) / cells 칸 그대로 */
  fieldStyle: 'smooth' | 'cells'
  /** 바람 흐름 실험 표현: lines 흐름선(기본) / arrows 들어오는 방향 화살표만 */
  windStyle: 'lines' | 'arrows'
  /** 지형 도판 음영 기복 */
  terrainShade: boolean
  /** 두 주제 겹쳐 보기 칸 (14-D, 비면 null) */
  overlays?: (OverlaySpec | null)[]
  /** 분해 다이어그램 (14-F): 층(아래 → 위, 도판 id 또는 'site'), 보는 방향 */
  exploded?: { layers?: string[]; az?: number }
  /** 3D로 볼 도판 id (14-E, 도판마다 평면/3D) */
  view3d?: string[]
  /** 3D 보는 방향(°, 보는 사람이 선 방위)·내려다보는 각(°)·높이 과장 */
  cam3d?: { az?: number; tilt?: number; vex?: number }
  /** 설계안 비교 도판에 넣을 안 (2026-11-21): 설계안 id, '' = 현황. 2~3개 */
  compare?: string[]
  /** ⑥ 보기: 패널 모드 (2026-11-21 묶음 D2) — 제목·출처 없이 다이어그램만, 규칙대로. ⑥ 화면에만 (보드·리포트는 늘 보통 도판) */
  panelView?: boolean
  /** 판형 (2026-12-03 사용자 결정: 고를 수 있게, 기본 A3 가로) — side A3 가로(왼쪽 지도 + 오른쪽 정보 열) / bottom 세로(지도 아래 제목·범례) */
  sheetLayout?: 'side' | 'bottom'
  /** 제목 아래 영문 부제 (처음엔 켬) */
  subtitleEn?: boolean
  /** 바탕도(가구·도로·물·녹지) 도판마다 켜고 끄기 (2026-12-03 사용자 결정) — 도판 id → 켬/끔, 없으면 도판 기본값(diagrams/basemap) */
  baseMap?: Record<string, boolean>
  /** 패널 규칙 (프로젝트에 하나, 비운 칸은 처음 값) */
  panelRules?: PanelRulesEdit
  /** 도판 하나만 따로 (도판 id → 바꾼 칸만) */
  panelOver?: Record<string, PanelRulesEdit>
}

// ───────────────────────── 패널 규칙 (2026-11-21 묶음 D) ─────────────────────────
// 사용자 결정: 판 크기 = 지도 지름 mm(범례는 필요한 만큼 붙음) / 범례·방위표·축척 각각 켜고 끄기(처음엔 켬) /
// 규칙은 패널 모드에만(보통 도판은 그대로) / 글자 pt·선 mm.

/** 글자 단계: 범례 · 지도 위 이름 · 작은 글자(숫자·주석) · 방위표·축척 */
export type TextStep = 'legend' | 'label' | 'note' | 'mark'
/** 선 단계: 대지 경계 · 지도 틀 · 굵은·보통·가는 선(지금 굵기 2.5 이상 · 1~2.5 · 1 미만) */
export type LineStep = 'site' | 'frame' | 'bold' | 'line' | 'fine'
/** 기호 단계 (2026-11-22 사용자 결정: 아이콘 / 작은 점 두 칸) */
export type SymStep = 'icon' | 'dot'

export interface PanelRules {
  /** 지도 지름(정사각이면 한 변, 직사각이면 가로) mm */
  mapMM: number
  /** 직사각 지도 틀 (2026-11-22 사용자 결정: 패널 모드에만) — 켜면 mapMM × mapH, 끄면 ⑥ 설정의 원·정사각 */
  rect: boolean
  /** 직사각일 때 세로 mm */
  mapH: number
  /** 범례 자리 */
  legend: 'below' | 'right' | 'none'
  north: boolean
  scale: boolean
  /** 글자 크기 pt */
  text: Record<TextStep, number>
  /** 선 굵기 mm */
  line: Record<LineStep, number>
  /** 기호 지름 mm — 아이콘(생활 시설·역) / 작은 점(상가·정류소 등) */
  sym: Record<SymStep, number>
  /** 글꼴 이름 (비우면 기본 Pretendard) */
  font: string
  /** PNG 해상도 */
  dpi: number
}

/** 바꾼 칸만 (글자·선은 단계별로) */
export type PanelRulesEdit = Partial<Omit<PanelRules, 'text' | 'line' | 'sym'>> & {
  text?: Partial<Record<TextStep, number>>
  line?: Partial<Record<LineStep, number>>
  sym?: Partial<Record<SymStep, number>>
}

/** 도판 하나의 결론 */
export interface PanelNote {
  conclusion: string
  /** 챗봇이 제안한 결론 후보 */
  suggestions: string[]
  /** 리포트에 넣을지 */
  include: boolean
  /** 지금 결론이 어디서 왔는지 */
  source: 'user' | 'chatbot' | null
  updatedAt: string
}

export interface DiagramChat {
  at: string
  chatbot: string
  prompt: string
  answer: string
  matched: number
}

export interface DiagramState {
  settings: DiagramSettings
  panels: Record<string, PanelNote>
  chatLog?: DiagramChat[]
  /** ⑨ 리포트의 보드 조판 설정 */
  board?: BoardSettings
}

// ───────────────────────── Phase 12 교수 피드백 ─────────────────────────

/** 아직 안 정함 · 반영함 · 보류 · 다르게 판단 */
export type FeedbackStatus = 'open' | 'applied' | 'hold' | 'disagree'

export interface Feedback {
  /** 예: "FB-01" */
  id: string
  /** 받은 날 (YYYY-MM-DD) */
  date: string
  /** 누가: 교수·조교·동료·외부 전문가 … */
  who: string
  /** 어느 자리에서: 중간 크리틱·개별 지도 … */
  occasion: string
  text: string
  cardIds: string[]
  panelIds: string[]
  status: FeedbackStatus
  /** 어떻게 반영했는지, 또는 왜 보류·다르게 판단했는지 */
  response: string
  /** 받은 시점에 저장한 조사 버전 (받은 뒤 바뀐 것을 보여 줌) */
  versionId: string | null
  createdAt: string
  updatedAt: string
}

// ───────────────────────── Phase 12 종합 다이어그램 ─────────────────────────

/** 색 = 방향 (긴장·기회 카드의 '방향'과 같은 네 가지) + neutral = 조건(방향 없음, 먹색) */
export type SynthTone = 'keep' | 'reveal' | 'avoid' | 'transform' | 'neutral'
/**
 * 모양(점을 어떻게 찍는가): arrow 방향 있는 꺾은선, line 방향 없는 꺾은선(2판), vector 기준점→방향 두 점(2판),
 * area 다각형, point 한 점, note 글상자(+지시선 끝), card 카드 배지
 */
export type SynthKind = 'arrow' | 'line' | 'vector' | 'area' | 'point' | 'note' | 'card'

/**
 * 기호(뜻) — 2판(2026-11-11). 1판 그림에는 없고, 없으면 모양에서 정함 (symOf).
 * 흐름: arrow·car·walk·wind / 두 점: noise·view·entry / 선: edge·frontage·axis·buffer·line /
 * 점: dot·star·bolt·landmark·node / 면: zone·bubble·keepout / note·card
 */
export type SynthSym =
  | 'arrow'
  | 'car'
  | 'walk'
  | 'wind'
  | 'noise'
  | 'view'
  | 'entry'
  | 'edge'
  | 'frontage'
  | 'axis'
  | 'buffer'
  | 'line'
  | 'dot'
  | 'star'
  | 'bolt'
  | 'landmark'
  | 'node'
  | 'zone'
  | 'bubble'
  | 'keepout'
  | 'note'
  | 'card'
  /** 해 궤적 (2026-12-12): 분석 후보에서만 들어옴 — 점선 호 + 일출·일몰 해 */
  | 'sun'

export interface SynthItem {
  id: string
  kind: SynthKind
  /** 경위도 점: 꺾은선 2개 이상, 두 점 기호 2개, 영역 3개 이상, 포인트·카드 1개, 글상자 1개(+ 지시선 끝 1개) */
  pts: [number, number][]
  tone: SynthTone
  /** 글 (카드는 비우면 카드 제목) */
  label: string
  cardId?: string
  /** 화살표 양쪽 */
  both?: boolean
  /** 1판 포인트 모양 (2판은 sym) */
  mark?: 'dot' | 'star' | 'bolt'
  /** 기호 (없으면 1판 — 모양에서 정함) */
  sym?: SynthSym
  /** 굵기: 3 주 · 2 부(기본) · 1 작은 것 */
  weight?: 1 | 2 | 3
  /** 일반 화살표·선의 선 모양 */
  dash?: 'solid' | 'dash' | 'dot'
  /** 시선 부채꼴 폭(°) 또는 완충대 폭(m) */
  spread?: number
  /** 경계 톱니를 반대쪽에 */
  flip?: boolean
  /** 근거 (2판 12-B): 카드 번호와 도판 id. 카드 배지는 그 카드와 카드의 근거를 따로 적지 않아도 따라감 */
  evidence?: { cards: string[]; panels: string[] }
  /** 분석 후보에서 넣은 기호 (2026-12-12): 후보 열쇠 — 같은 후보를 두 번 넣지 않게 */
  from?: string
  /** 분석 후보의 수치 근거 한 줄 (예: '겨울 북서풍 31% · 광주 관측소 6.2km, 2021~2025년') */
  basis?: string
  /** 스케일 (2026-12-13): 'site' = 작은 스케일(대지 주변, 도판 57). 없으면 큰 스케일(도판 56) — 예전 그림은 모두 큰 스케일 */
  scale?: 'site'
}

/** 핵심 발견 (2026-12-12): 근거 → 결과 → 대응 */
export interface SynthFinding {
  id: string
  /** 근거 번호 (예: 'F-03, O-02, 도판 35') */
  evidence: string
  /** 대지에 무엇이 일어나는지 */
  result: string
  /** 설계가 할 수 있는 것 */
  response: string
  /** 이 발견과 이은 기호 id — 지도에 발견 번호 ①② */
  items?: string[]
  /** 챗봇 초안 그대로 (학생이 고치면 지움) */
  draft?: boolean
}

export interface SynthState {
  items: SynthItem[]
  /** 바탕: 'plain'(회색 건물·도로) 또는 도판 id */
  base: string
  /** 도판 반경(m), null이면 수집 반경 */
  radius: number | null
  updatedAt: string
  /** 주장 한 문장 (2026-12-12) */
  claim?: string
  /** 주장이 챗봇 초안 그대로인지 */
  claimDraft?: boolean
  /** 핵심 발견 3~5개 (2026-12-12) */
  findings?: SynthFinding[]
  /** 손그림 느낌 (2026-12-12): 기호 선만 살짝 흔들림 — 기호 id로 고정한 난수라 늘 같은 모양 */
  sketch?: boolean
  /** 작은 스케일 도판 반경(m) (2026-12-13), 없으면 대지 크기에 맞춰 자동 */
  siteRadius?: number | null
}

// ───────────────────────── Phase 11 보드 조판 ─────────────────────────

export type BoardPaper = 'A4' | 'A3' | 'A2' | 'A1'

export interface BoardSettings {
  paper: BoardPaper
  landscape: boolean
  /** 열 수 (2~6) */
  cols: number
  /** 비우면 프로젝트 이름 */
  title: string
  /** 도판 순서 (도판 id). 여기 없는 도판은 기본 순서로 뒤에 */
  order: string[]
  /** 제목 아래 대지 개요 한 줄 */
  overview: boolean
  /** 도판 아래 결론 문장 */
  conclusions: boolean
}

// ───────────────────────── ⑪ 법규 검토 (2026-11-21 묶음 E3) ─────────────────────────
// 사용자 결정: 새 단계 ⑪ / 주용도 = 건축법 시행령 별표 1 큰 분류 + 자주 쓰는 세부 / 참고용(판정 아님).

export interface LawCheckState {
  status: 'todo' | 'ok' | 'na'
  memo?: string
  at: string
}

export interface LawState {
  /** 주용도: 별표 1 호 번호 + 세부 */
  use?: { no: string; sub?: string }
  floors?: number
  basement?: number
  /** 연면적(㎡) */
  gfa?: number
  /** 세대수 (공동주택·다가구·오피스텔, 2026-11-21 묶음 F1 — 주차 대수) */
  units?: number
  /** 항목 id → 내 확인 상태 */
  checks?: Record<string, LawCheckState>
  /** 건축 가능 영역 (2026-11-21 묶음 E5) */
  envelope?: EnvelopeState
}

/** 건축 가능 영역 입력 — 사용자 결정: 띄울 거리·최고 높이는 직접, 도로변은 앱이 찾고 눌러 고침, 계단은 층고/1m */
export interface EnvelopeState {
  /** 건축선(도로에 접한 변)에서 띄울 거리 m — 비우면 조례 별표에서 고른 값 (묶음 F1) */
  setbackRoad?: number
  /** 인접 대지경계선에서 띄울 거리 m — 비우면 조례 별표에서 고른 값 */
  setbackSide?: number
  /** 아는 최고 높이 m (지구·가로구역·지구단위계획) */
  maxHeight?: number
  step?: 'floor' | 'meter'
  /** 층고 m (계단이 층고 단위일 때) */
  floorH?: number
  /** 변 종류 고침 (`고리:변` → 도로/인접 대지) — 대지가 바뀌면 지움 */
  edges?: Record<string, 'road' | 'side'>
  /** edges를 고친 때의 대지 */
  siteKey?: string
}
