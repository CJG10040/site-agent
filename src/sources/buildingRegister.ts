// 공공데이터포털 — 국토교통부 건축HUB 건축물대장정보 서비스.
// 2026-11-09 실제 키로 확인: CORS 허용(fetch 가능), 행정통합 이후의 새 시군구 코드(예: 12210)로 조회됨.
// 응답의 item은 1건이면 객체, 여러 건이면 배열, 없으면 빈 문자열/배열로 온다.

import { normalizeDataGoKrKey, type ApiKeys } from './keys'
import { createPacer, sleep } from './pacer'
import { portalError, type PortalError } from './portalError'

const BASE = 'https://apis.data.go.kr/1613000/BldRgstHubService'

export class HubError extends Error {
  readonly code: string
  /** 다시 물어볼 만한 오류인지 (portalError) */
  readonly retry: PortalError['retry']
  constructor(code: string, message: string, retry: PortalError['retry'] = null) {
    super(message)
    this.name = 'HubError'
    this.code = code
    this.retry = retry
  }
}

// 2026-12-23 실제 키로 잼: 1초에 30번쯤 넘으면 429(23번)로 바로 거절하고, 형편이 나쁠 때는 속도와 상관없이 셋에 하나꼴로 5초 뒤 503(05번).
// → 1초에 14번쯤으로 고르게 묻고(④ 수집과 ⑩ 지붕 조회가 같은 줄), 거절되면 모두 쉬고, 503은 조금 뒤 다시 묻는다.
const hubPacer = createPacer(70)
const RATE_REST_MS = 1500
/** 잇달아 이만큼 실패하면 서버가 아예 답하지 않는 것으로 봄 */
const DOWN_AFTER = 12

/** 여러 필지를 이어 묻는 일 하나 (④ 맞닿은 필지, ⑩ 지붕 조회) — 서버가 멎었는지를 필지끼리 같이 앎 */
export interface HubRun {
  /** 요청 하나를 몇 번까지 물을지 */
  tries: number
  /** 잇달아 실패한 수 (하나라도 답이 오면 0) */
  fails: number
  cancelled: () => boolean
}

export function hubRun(cancelled: () => boolean = () => false): HubRun {
  return { tries: 4, fails: 0, cancelled }
}

export const hubDown = (run: HubRun) => run.fails >= DOWN_AFTER

export interface ParcelAddressParams {
  sigunguCd: string
  bjdongCd: string
  platGbCd: string
  bun: string
  ji: string
}

/** PNU(19자리) → 건축물대장 조회 조건. PNU 11번째 자리: 1 일반, 2 산 */
export function pnuToParams(pnu: string): ParcelAddressParams {
  return {
    sigunguCd: pnu.slice(0, 5),
    bjdongCd: pnu.slice(5, 10),
    platGbCd: pnu.charAt(10) === '2' ? '1' : '0',
    bun: pnu.slice(11, 15),
    ji: pnu.slice(15, 19),
  }
}

/** 간격을 두고 묻고, 서버가 바쁘면 조금 뒤 다시 물음 */
async function hubGet(keys: ApiKeys, op: string, params: ParcelAddressParams, run: HubRun): Promise<Record<string, unknown>[]> {
  for (let n = 1; ; n++) {
    await hubPacer.turn()
    try {
      const items = await hubGetOnce(keys, op, params)
      run.fails = 0
      return items
    } catch (e) {
      const retry = e instanceof HubError ? e.retry : null
      if (retry === 'rate') hubPacer.hold(RATE_REST_MS)
      else if (retry === 'busy') run.fails++
      if (!retry || n >= run.tries || hubDown(run) || run.cancelled()) throw e
      if (retry === 'busy') await sleep(1000 * n)
      if (run.cancelled()) throw e
    }
  }
}

async function hubGetOnce(keys: ApiKeys, op: string, params: ParcelAddressParams): Promise<Record<string, unknown>[]> {
  const key = normalizeDataGoKrKey(keys.dataGoKr)
  if (!key) throw new HubError('NO_KEY', '공공데이터포털 인증키가 입력되지 않았습니다. 설정에서 입력하세요.')
  const url = `${BASE}/${op}?${new URLSearchParams({ serviceKey: key, _type: 'json', numOfRows: '100', pageNo: '1', ...params })}`
  let res: Response
  try {
    res = await fetch(url)
  } catch {
    throw new HubError('NETWORK', '공공데이터포털 서버에 연결하지 못했습니다 — 조금 뒤 다시 받으세요', 'busy')
  }
  const text = await res.text()
  if (!res.ok || text.trim().startsWith('<') || text.includes('OpenAPI_ServiceResponse')) {
    const p = portalError(text, res.status)
    const hint = /SERVICE_KEY|등록되지|not registered/i.test(p.raw)
      ? ' — 인증키가 맞는지, 건축물대장 서비스 활용신청이 승인됐는지 확인하세요.'
      : ''
    throw new HubError(p.code, `${p.text}${hint}`, p.retry)
  }
  let data: { response?: { header?: { resultCode?: string; resultMsg?: string }; body?: { items?: { item?: unknown } | string } } }
  try {
    data = JSON.parse(text)
  } catch {
    throw new HubError('PARSE', '응답을 해석하지 못했습니다.')
  }
  const code = data.response?.header?.resultCode
  if (code && code !== '00') throw new HubError(code, data.response?.header?.resultMsg ?? '오류')
  const items = data.response?.body?.items
  const item = typeof items === 'object' && items ? items.item : undefined
  if (Array.isArray(item)) return item as Record<string, unknown>[]
  if (item && typeof item === 'object') return [item as Record<string, unknown>]
  return []
}

export function publicHubUrl(op: string, params: ParcelAddressParams): string {
  return `${BASE}/${op}?${new URLSearchParams({ _type: 'json', ...params })}`
}

export interface RegisterParcel {
  pnu: string
  addr: string
  role: 'site' | 'adjacent'
  titles: Record<string, unknown>[] // 표제부
  floors: Record<string, unknown>[] // 층별개요
  error: string | null
}

const TITLE_FIELDS = [
  'mgmBldrgstPk',
  'platPlc',
  'newPlatPlc',
  'bldNm',
  'dongNm',
  'mainAtchGbCdNm',
  'regstrKindCdNm',
  'mainPurpsCdNm',
  'etcPurps',
  'strctCdNm',
  'roofCdNm',
  'grndFlrCnt',
  'ugrndFlrCnt',
  'heit',
  'platArea',
  'archArea',
  'totArea',
  'bcRat',
  'vlRat',
  'hhldCnt',
  'fmlyCnt',
  'hoCnt',
  'useAprDay',
  'pmsDay',
  'stcnsDay',
]

const FLOOR_FIELDS = ['mgmBldrgstPk', 'dongNm', 'flrGbCdNm', 'flrNo', 'flrNoNm', 'mainPurpsCdNm', 'etcPurps', 'strctCdNm', 'area']

function pick(item: Record<string, unknown>, fields: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of fields) if (item[f] !== undefined) out[f] = typeof item[f] === 'string' ? (item[f] as string).trim() : item[f]
  return out
}

export async function registerForParcel(keys: ApiKeys, pnu: string, addr: string, role: RegisterParcel['role'], run: HubRun = { ...hubRun(), tries: 2 }): Promise<RegisterParcel> {
  const params = pnuToParams(pnu)
  try {
    const [titles, floors] = await Promise.all([hubGet(keys, 'getBrTitleInfo', params, run), hubGet(keys, 'getBrFlrOulnInfo', params, run)])
    return {
      pnu,
      addr,
      role,
      titles: titles.map((t) => pick(t, TITLE_FIELDS)),
      floors: floors.map((f) => pick(f, FLOOR_FIELDS)),
      error: null,
    }
  } catch (e) {
    return { pnu, addr, role, titles: [], floors: [], error: e instanceof Error ? e.message : String(e) }
  }
}

// ───────────────────────── 15-D 지붕 구조 (2026-11-13) ─────────────────────────

/** 표제부에서 지붕 모양에 쓰는 것만 */
export interface RoofTitle {
  dongNm: string
  /** 주건축물이면 true (부속건축물 false) */
  main: boolean
  /** 지붕 구조 (roofCdNm, 예: '(철근)콘크리트', '기와', '슬레이트', '기타지붕') */
  roof: string
  /** 건물 구조 (strctCdNm) */
  strct: string
  purpose: string
  floors: number | null
  heit: number | null
  archArea: number | null
}

const numOrNull = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 필지 하나의 표제부 → 지붕 구조 (표제부만 조회) */
export async function roofTitlesForParcel(keys: ApiKeys, pnu: string, run: HubRun): Promise<{ pnu: string; titles: RoofTitle[]; error: string | null }> {
  try {
    const items = await hubGet(keys, 'getBrTitleInfo', pnuToParams(pnu), run)
    return {
      pnu,
      titles: items.map((t) => ({
        dongNm: String(t.dongNm ?? '').trim(),
        main: !/부속/.test(String(t.mainAtchGbCdNm ?? '')),
        roof: String(t.roofCdNm ?? '').trim(),
        strct: String(t.strctCdNm ?? '').trim(),
        purpose: String(t.mainPurpsCdNm ?? '').trim(),
        floors: numOrNull(t.grndFlrCnt),
        heit: numOrNull(t.heit),
        archArea: numOrNull(t.archArea),
      })),
      error: null,
    }
  } catch (e) {
    return { pnu, titles: [], error: e instanceof Error ? e.message : String(e) }
  }
}
