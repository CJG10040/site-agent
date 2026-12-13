// 2m 지형 일꾼 (src/lib/terrainFineAsync, 2026-12-13): 일꾼이 못 뜨거나 실패하면 화면에서 몰래 다시 계산하지 않고
// 알림 글(오류)로 끝나는지. 예전엔 실패하면 화면에서 fineTerrain을 다시 돌려 0.4~2초 멈췄음.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FineJob, FineReply } from '../src/lib/terrainFine.worker'
import { CENTER, circle, fakeNgii } from './fixtures/fakeTerrain'

// 화면 쪽에서 2m 격자 계산을 불렀는지 세기 (진짜 계산은 가짜 일꾼만 씀)
const real = await vi.importActual<typeof import('../src/lib/terrainFine')>('../src/lib/terrainFine')
const onMain = { fineTerrain: 0, fineTerrainCached: 0 }
vi.mock('../src/lib/terrainFine', async (orig) => {
  const m = await orig<typeof import('../src/lib/terrainFine')>()
  return {
    ...m,
    fineTerrain: (...a: Parameters<typeof m.fineTerrain>) => {
      onMain.fineTerrain++
      return m.fineTerrain(...a)
    },
    fineTerrainCached: (...a: Parameters<typeof m.fineTerrainCached>) => {
      onMain.fineTerrainCached++
      return m.fineTerrainCached(...a)
    },
  }
})
const { fineTerrainAsync } = await import('../src/lib/terrainFineAsync')
const { fineCacheGet, fineKey } = await import('../src/lib/terrainFine')

type Mode = 'load-fail' | 'reply-fail' | 'ok'
let mode: Mode = 'ok'
let made = 0

/** 가짜 일꾼: 못 뜸(onerror) · 계산 실패 답 · 진짜 계산(화면 쪽 계산 수에 넣지 않음) */
class FakeWorker {
  onmessage: ((ev: { data: FineReply }) => void) | null = null
  onerror: ((ev: { message: string; preventDefault(): void }) => void) | null = null
  onmessageerror: (() => void) | null = null
  constructor() {
    made++
  }
  postMessage(job: FineJob) {
    setTimeout(() => {
      if (mode === 'load-fail') this.onerror?.({ message: '', preventDefault() {} })
      else if (mode === 'reply-fail') this.onmessage?.({ data: { id: job.id, ok: false, message: '등고선을 읽지 못함' } })
      else this.onmessage?.({ data: { id: job.id, ok: true, grid: real.fineTerrain(job.n, job.center, job.half) } })
    }, 0)
  }
  terminate() {}
}

const hill = () => fakeNgii({ contours: [10, 20, 30].map((z, i) => ({ pts: circle(200 - i * 50), z })) })
// 시험마다 다른 범위 (캐시 열쇠가 섞이지 않게 — 열쇠는 등고선 모양이 아니라 개수·범위로 만듦)
let H = 140

beforeEach(() => {
  onMain.fineTerrain = 0
  onMain.fineTerrainCached = 0
  made = 0
  H += 2
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('2m 지형 일꾼 실패', () => {
  test('일꾼을 아예 만들 수 없으면 알림 글로 끝나고 화면에서 계산하지 않음', async () => {
    vi.stubGlobal('Worker', undefined)
    const n = hill()
    await expect(fineTerrainAsync(n, CENTER, H)).rejects.toThrow(/2m 지형 일꾼 오류: 2m 지형 일꾼 파일을 불러오지 못했습니다/)
    expect(onMain).toEqual({ fineTerrain: 0, fineTerrainCached: 0 })
    expect(fineCacheGet(fineKey(n, CENTER, H))).toBeUndefined()
  })

  test('일꾼 파일을 못 불러오면 알림 글, 다음에 부르면 새 일꾼으로 다시 해 봄', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    mode = 'load-fail'
    const n = hill()
    await expect(fineTerrainAsync(n, CENTER, H)).rejects.toThrow(/2m 지형 일꾼 오류: .*새로고침/)
    expect(onMain).toEqual({ fineTerrain: 0, fineTerrainCached: 0 })
    mode = 'ok'
    const g = await fineTerrainAsync(n, CENTER, H)
    expect(made).toBe(2)
    expect(g).toEqual(real.fineTerrain(n, CENTER, H))
    expect(onMain).toEqual({ fineTerrain: 0, fineTerrainCached: 0 })
  })

  test('일꾼이 계산하다 실패하면 그 까닭을 알림 글로', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    mode = 'reply-fail'
    const n = hill()
    await expect(fineTerrainAsync(n, CENTER, H)).rejects.toThrow('2m 지형 일꾼 오류: 등고선을 읽지 못함')
    expect(onMain).toEqual({ fineTerrain: 0, fineTerrainCached: 0 })
    expect(fineCacheGet(fineKey(n, CENTER, H))).toBeUndefined()
  })

  test('잘 되면 일꾼 결과를 캐시에 넣고, 같은 땅은 다시 묻지 않음', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    mode = 'ok'
    const n = hill()
    const [a, b] = await Promise.all([fineTerrainAsync(n, CENTER, H), fineTerrainAsync(n, CENTER, H)])
    expect(a).toBe(b)
    expect(await fineTerrainAsync(n, CENTER, H)).toBe(a)
    expect(fineCacheGet(fineKey(n, CENTER, H))).toBe(a)
    expect(a).toEqual(real.fineTerrain(n, CENTER, H))
    expect(onMain).toEqual({ fineTerrain: 0, fineTerrainCached: 0 })
  })
})
