// 건축물대장 조회 (2026-12-23): 실제 서버에서 본 두 가지 — 1초 한도를 넘으면 바로 거절(429), 가끔 5초 뒤 실패(503) — 를 흉내 내어
// 필지가 빠지지 않는지, 서버가 아예 멎으면 일찍 그만두는지, 오류 글이 쉬운 말인지. (예전: 반경 200m 250필지 중 215개가 빠졌음)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fetchRoofs, roofMessage } from '../src/model/applyRoofs'
import { hubRun, registerForParcel } from '../src/sources/buildingRegister'
import { dataGoKrGet } from '../src/sources/dataGoKr'
import type { ApiKeys } from '../src/sources/keys'
import { portalError } from '../src/sources/portalError'

const KEYS = { dataGoKr: 'test-key' } as ApiKeys
const pnus = (n: number) => Array.from({ length: n }, (_, i) => `12210107001${String(i + 1).padStart(4, '0')}0000`)
const fail = (errMsg: string, ko: string, code: string) => JSON.stringify({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg, returnAuthMsg: ko, returnReasonCode: code } } })
const RATE = fail('LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND_EXCEEDS_ERROR', '초당 서비스 요청제한 횟수 초과 에러', '23')
const BUSY = fail('SERVICETIMEOUT_ERROR', '서비스 연결실패 에러', '05')
const DAILY = fail('LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR', '서비스 요청제한 횟수 초과 에러', '22')
const good = () => JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: { roofCdNm: '기와', mainAtchGbCdNm: '주건축물', grndFlrCnt: 1 } } } } })

let calls: { t: number; id: string }[] = []

/** 가짜 서버: 1초에 limit번 넘으면 바로 429, trouble이 true면 5초 뒤 503, 아니면 50ms 뒤 답 */
function server(trouble: (id: string, nth: number) => boolean, limit = 30) {
  const nth = new Map<string, number>()
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url).searchParams
    const id = `${q.get('bun')}-${q.get('ji')}`
    const t = Date.now()
    calls.push({ t, id })
    if (calls.filter((c) => c.t > t - 1000).length > limit) return new Response(RATE, { status: 429 })
    const n = (nth.get(id) ?? 0) + 1
    nth.set(id, n)
    const bad = trouble(id, n)
    await new Promise((r) => setTimeout(r, bad ? 5000 : 50))
    return bad ? new Response(BUSY, { status: 503 }) : new Response(good(), { status: 200 })
  })
}

async function finish<T>(p: Promise<T>): Promise<T> {
  let done = false
  void p.finally(() => (done = true))
  while (!done) await vi.advanceTimersByTimeAsync(500)
  return p
}

// 요청 간격은 시험끼리 이어지므로(한 줄) 가짜 시계를 시험마다 더 뒤에서 시작
let round = 0
beforeEach(() => {
  calls = []
  vi.useFakeTimers()
  vi.advanceTimersByTime(++round * 600_000)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('지붕 조회', () => {
  test('250필지: 1초 한도에 걸리지 않고 모두 받음', async () => {
    server(() => false)
    const res = await finish(fetchRoofs(KEYS, pnus(250), () => {}))
    expect(res.filter((r) => !r.error)).toHaveLength(250)
    expect(calls).toHaveLength(250)
  })

  test('한도가 더 낮아 거절당해도 쉬었다가 모두 받음', async () => {
    server(() => false, 8)
    const res = await finish(fetchRoofs(KEYS, pnus(60), () => {}))
    expect(res.filter((r) => r.error)).toEqual([])
    expect(new Set(res.map((r) => r.pnu)).size).toBe(60)
  })

  test('셋에 하나가 한 번씩 멈칫해도 모두 받음', async () => {
    server((id, n) => n === 1 && Number(id.slice(0, 4)) % 3 === 0)
    const res = await finish(fetchRoofs(KEYS, pnus(30), () => {}))
    expect(res.filter((r) => r.error)).toEqual([])
    expect(calls).toHaveLength(40)
  })

  test('서버가 아예 멎으면 일찍 그만두고 쉬운 말로 알림', async () => {
    server(() => true)
    const t0 = Date.now()
    const res = await finish(fetchRoofs(KEYS, pnus(250), () => {}))
    expect(calls.length).toBeLessThan(20)
    expect(Date.now() - t0).toBeLessThan(30_000)
    const m = roofMessage(250, res, false)
    expect(m.kind).toBe('error')
    expect(m.text).toBe('받지 못했습니다: 공공데이터포털 서버가 제때 답하지 않았습니다 — 조금 뒤 다시 받으세요.')
  })

  test('멈추기를 누르면 다시 묻지 않고 끝남', async () => {
    server(() => true)
    let stop = false
    const p = fetchRoofs(KEYS, pnus(50), () => {}, () => stop)
    await vi.advanceTimersByTimeAsync(2000)
    stop = true
    await finish(p)
    expect(calls).toHaveLength(4)
  })
})

test('④ 맞닿은 필지: 표제부·층별개요가 한 번씩 멈칫해도 받음', async () => {
  let n = 0
  server(() => ++n <= 2)
  const r = await finish(registerForParcel(KEYS, pnus(1)[0], '', 'adjacent', hubRun()))
  expect(r.error).toBeNull()
  expect(r.titles).toHaveLength(1)
})

describe('오류 글', () => {
  test('JSON·XML·짧은 글을 쉬운 말로, 다시 물어도 되는지까지', () => {
    expect(portalError(RATE, 429)).toMatchObject({ code: '23', retry: 'rate' })
    expect(portalError(BUSY, 503)).toMatchObject({ code: '05', retry: 'busy' })
    expect(portalError(DAILY, 429)).toMatchObject({ code: '22', retry: null })
    expect(portalError('', 502)).toMatchObject({ code: '502', retry: 'busy' })
    for (const b of [RATE, BUSY, DAILY]) expect(portalError(b, 503).text).not.toMatch(/[{}A-Z_]{3}/)
    const key = portalError('<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>', 200)
    expect(key).toMatchObject({ code: '30', retry: null })
    expect(key.raw).toContain('SERVICE')
  })

  test('일부만 받았을 때 몇 개를 왜 못 받았는지', () => {
    const ok = { titles: [], error: null }
    expect(roofMessage(3, [ok, ok, { titles: [], error: '까닭' }], false)).toEqual({
      kind: 'ok',
      text: '필지 2개의 지붕 구조를 받아 저장했습니다 (대장이 없는 필지 2개 — 규칙으로). 1개는 받지 못했습니다: 까닭. 다시 누르면 못 받은 것만 받습니다.',
    })
    expect(roofMessage(3, [], true).text).toBe('멈췄습니다 — 남은 3개는 다시 누르면 이어서 받습니다.')
  })

  test('버스·기상 등 다른 조회도 바쁘면 다시 묻고, 인증 안내는 그대로', async () => {
    let n = 0
    vi.stubGlobal('fetch', async () => (++n === 1 ? new Response(BUSY, { status: 503 }) : new Response('{"ok":1}', { status: 200 })))
    expect(await finish(dataGoKrGet(KEYS, 'https://example.test/a', {}, '시험'))).toEqual({ ok: 1 })
    vi.stubGlobal('fetch', async () => new Response('<r><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></r>', { status: 200 }))
    const e = await finish(dataGoKrGet(KEYS, 'https://example.test/a', {}, '시험').catch((x: Error) => x))
    expect((e as Error).message).toContain("'시험' 활용신청")
  })
})
