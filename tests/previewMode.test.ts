// 미리보기 빌드는 저장소를 따로 쓰는지 (2026-12-12 작업 방식 3단계, lib/previewMode).
// 미리보기(/site-agent/preview/)는 실제 사이트와 같은 주소라 브라우저 저장소를 같이 씀 → 미리보기에서 무엇을 해도 실제 사이트는 그대로여야 하고,
// 인증키만 같이 써야 함. 미리보기 여부는 빌드 때 정해지므로(VITE_PREVIEW_PR) 시험마다 그 값을 바꾸고 앱 코드를 새로 불러옴.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeProject } from './fixtures/fakeProject'

/** 브라우저 localStorage 흉내 */
function fakeLocalStorage() {
  const m = new Map<string, string>()
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  }
}

let ls: ReturnType<typeof fakeLocalStorage>

beforeEach(() => {
  ls = fakeLocalStorage()
  vi.stubGlobal('localStorage', ls)
  vi.stubGlobal('window', { localStorage: ls })
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function load(previewPr: string) {
  vi.stubEnv('VITE_PREVIEW_PR', previewPr)
  return {
    mode: await import('../src/lib/previewMode'),
    storage: await import('../src/lib/storage'),
    keys: await import('../src/sources/keys'),
    vworld: await import('../src/sources/vworldConfig'),
    dims: await import('../src/export/modelDims'),
  }
}

test('실제 사이트(보통 빌드): 저장소 이름이 예전 그대로', async () => {
  const { mode, storage, dims } = await load('')
  expect(mode.PREVIEW_PR).toBeNull()
  expect(mode.DB_NAME).toBe('site-agent')
  storage.writeSetting('site-agent:theme', 'dark')
  dims.saveUserDims({ floorDetached: 3.3 })
  expect([...ls.map.keys()].sort()).toEqual(['site-agent:model-dims', 'site-agent:theme'])
})

test('미리보기 빌드: 설정·내 기본값은 미리보기용 이름으로, 실제 사이트 값은 건드리지 않음', async () => {
  // 실제 사이트에서 써 둔 값
  ls.setItem('site-agent:theme', 'light')
  ls.setItem('site-agent:model-dims', JSON.stringify({ floorDetached: 4 }))
  ls.setItem('site-agent:stepper-collapsed', '1')

  const { mode, storage, dims } = await load('12')
  expect(mode.PREVIEW_PR).toBe('12')
  expect(mode.DB_NAME).toBe('site-agent-preview')

  // 미리보기에서는 실제 사이트 값이 안 보임
  expect(storage.readSetting('site-agent:theme')).toBeNull()
  expect(storage.readSetting('site-agent:stepper-collapsed')).toBeNull()
  // 모형 '내 기본값'만은 미리보기에서 정하기 전까지 실제 사이트 값을 읽음 (2026-12-23 — 모형이 정식 사이트와 다르게 나와서)
  expect(dims.loadUserDims()).toEqual({ floorDetached: 4 })

  // 미리보기에서 바꿔도 실제 사이트 값은 그대로
  storage.writeSetting('site-agent:theme', 'dark')
  dims.saveUserDims({ floorDetached: 3.3 })
  expect(ls.getItem('site-agent:theme')).toBe('light')
  expect(ls.getItem('site-agent:model-dims')).toBe(JSON.stringify({ floorDetached: 4 }))
  expect(ls.getItem('site-agent-preview:theme')).toBe('dark')
  expect(ls.getItem('site-agent-preview:model-dims')).not.toBeNull()

  // 미리보기에서 지워도 실제 사이트 값은 그대로
  storage.writeSetting('site-agent:stepper-collapsed', '')
  dims.saveUserDims(null)
  expect(dims.loadUserDims()).toBeNull()
  expect(ls.getItem('site-agent:stepper-collapsed')).toBe('1')
  expect(ls.getItem('site-agent:model-dims')).toBe(JSON.stringify({ floorDetached: 4 }))
})

test('미리보기 빌드: 인증키는 실제 사이트와 같이 씀', async () => {
  ls.setItem('site-agent:vworld-key', 'VW-REAL')
  ls.setItem('site-agent:vworld-domain', 'https://example.test')
  ls.setItem('site-agent:sgis-key', 'SGIS-REAL')
  ls.setItem('site-agent:its-key', 'ITS-REAL')

  const { keys, vworld } = await load('12')
  expect(vworld.loadConfig()).toEqual({ key: 'VW-REAL', domain: 'https://example.test' })
  expect(keys.loadKeys().sgisKey).toBe('SGIS-REAL')
  expect(keys.loadKeys().itsKey).toBe('ITS-REAL')

  // 미리보기에서 키를 고치면(잠긴 키 풀기 포함) 실제 사이트도 같은 키를 씀
  keys.saveKeys({ ...keys.loadKeys(), kakaoRest: 'KAKAO-NEW' })
  vworld.saveConfig({ key: 'VW-NEW', domain: '' })
  expect(ls.getItem('site-agent:kakao-rest-key')).toBe('KAKAO-NEW')
  expect(ls.getItem('site-agent:vworld-key')).toBe('VW-NEW')
  expect([...ls.map.keys()].some((k) => k.startsWith('site-agent-preview:'))).toBe(false)
})

test('미리보기 빌드에서 만든 프로젝트는 실제 사이트 저장소(site-agent)에 없음', async () => {
  const p = fakeProject('[시험] 미리보기에서 만든 프로젝트')
  vi.stubEnv('VITE_PREVIEW_PR', '12')
  const preview = await import('../src/model/db')
  await preview.putProject(p)
  expect((await preview.listProjects()).map((x) => x.id)).toContain(p.id)

  // 같은 브라우저에서 실제 사이트(보통 빌드)로 열면 안 보임
  vi.resetModules()
  vi.stubEnv('VITE_PREVIEW_PR', '')
  const real = await import('../src/model/db')
  expect((await real.listProjects()).map((x) => x.id)).not.toContain(p.id)
  expect(await real.getProject(p.id)).toBeUndefined()

  const names = (await indexedDB.databases()).map((d) => d.name)
  expect(names).toContain('site-agent-preview')
  expect(names).toContain('site-agent')
})

test('미리보기: 실제 사이트의 프로젝트·자료 폴더를 읽어 오되 실제 사이트 저장소는 그대로', async () => {
  // 실제 사이트에서 만든 프로젝트 (사진·글꼴·연결한 자료 폴더까지)
  vi.stubEnv('VITE_PREVIEW_PR', '')
  const real = await import('../src/model/db')
  const p = fakeProject('[시험] 실제 사이트 프로젝트')
  p.id = 'real-1'
  await real.putProject(p)
  await real.putPhoto({ id: 'ph1', projectId: p.id, blob: new Blob(['a']), thumb: new Blob(['b']), width: 1, height: 1, takenAt: null, lon: null, lat: null, originalName: 'a.jpg', createdAt: p.createdAt })
  await real.putKv('dataFolder', { name: '시험 폴더' })
  const before = JSON.stringify(await dump('site-agent'))
  // 실제 사이트 창은 저장소 이름으로는 아무것도 못 가져옴
  expect(await (await import('../src/model/realSite')).listRealProjects()).toEqual([])

  vi.resetModules()
  vi.stubEnv('VITE_PREVIEW_PR', '12')
  const site = await import('../src/model/realSite')
  const preview = await import('../src/model/db')
  expect((await site.listRealProjects()).map((x) => x.name)).toContain('[시험] 실제 사이트 프로젝트')
  expect(await site.realKv('dataFolder')).toEqual({ name: '시험 폴더' })
  expect(await site.realKv('없는 값')).toBeUndefined()

  expect(await site.copyRealProject('real-1', () => true)).toBe('[시험] 실제 사이트 프로젝트')
  const copy = await preview.getProject('real-1')
  expect(copy?.collected).toEqual(p.collected)
  expect(copy?.cards).toEqual(p.cards)
  expect(await preview.getPhoto('ph1')).toBeDefined()

  // 미리보기에서 고치거나 지워도 실제 사이트는 글자 하나 안 바뀜
  await preview.putProject({ ...copy!, brief: { ...copy!.brief, projectName: '미리보기에서 고침' } })
  expect(await site.copyRealProject('real-1', () => false)).toBeNull()
  expect((await preview.getProject('real-1'))?.brief.projectName).toBe('미리보기에서 고침')
  expect(await site.copyRealProject('real-1', () => true)).not.toBeNull()
  expect((await preview.getProject('real-1'))?.brief.projectName).toBe('[시험] 실제 사이트 프로젝트')
  await preview.deleteProject('real-1')
  expect(JSON.stringify(await dump('site-agent'))).toBe(before)
})

test('미리보기: 실제 사이트 저장소가 없으면 만들지 않음', async () => {
  await new Promise<void>((resolve, reject) => {
    const rq = indexedDB.deleteDatabase('site-agent')
    rq.onsuccess = () => resolve()
    rq.onerror = () => reject(rq.error)
  })
  vi.stubEnv('VITE_PREVIEW_PR', '12')
  const site = await import('../src/model/realSite')
  expect(await site.listRealProjects()).toEqual([])
  expect(await site.realKv('dataFolder')).toBeUndefined()
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain('site-agent')
})

/** 저장소의 판 번호와 모든 표 내용 */
async function dump(name: string): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const rq = indexedDB.open(name)
    rq.onsuccess = () => resolve(rq.result)
    rq.onerror = () => reject(rq.error)
  })
  const out: Record<string, unknown> = { version: db.version }
  const stores = [...db.objectStoreNames]
  const tx = db.transaction(stores, 'readonly')
  await Promise.all(
    stores.map(
      (s) =>
        new Promise<void>((resolve) => {
          const rq = tx.objectStore(s).getAll()
          rq.onsuccess = () => {
            out[s] = rq.result
            resolve()
          }
        }),
    ),
  )
  db.close()
  return out
}
