// 수집 원자료를 갈래마다 따로 저장 (2026-12-13 남은 화면 멈춤): 예전엔 갈래 하나만 바뀌어도 원자료 전체(건물 수만 동)를 다시 써서
// 저장할 때마다 화면이 멈췄음. 예전 판('collected' 한 칸)이 그대로 열리고, 다음 저장 때 갈래마다 나뉘고, 바뀐 갈래만 쓰는지.
// 앱의 저장소 코드를 불러오기 전에 예전 판 저장소를 먼저 만들어야 해서 따로 둠 (dbUpgrade.test.ts와 같은 까닭).
import Dexie from 'dexie'
import { afterEach, expect, test, vi } from 'vitest'
import type { Project } from '../src/model/types'
import { fakeProject } from './fixtures/fakeProject'

const layer = (id: string, n: number) => ({
  dataset_id: id,
  retrieved_at: '2026-12-01T00:00:00Z',
  features: Array.from({ length: n }, (_, i) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [126.9 + i * 1e-4, 35.15] }, properties: { n: i } })),
})

async function rawParts(id: string): Promise<Record<string, unknown>> {
  const raw = new Dexie('site-agent')
  await raw.open()
  const rows = (await raw.table('parts').where('projectId').equals(id).toArray()) as { key: string; value: unknown }[]
  raw.close()
  return Object.fromEntries(rows.map((r) => [r.key, r.value]))
}

/** 저장소에 쓴 칸 (parts 표 put의 id) */
const origPut = IDBObjectStore.prototype.put
function spyPuts(): string[] {
  const ids: string[] = []
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (this.name === 'parts') ids.push((value as { id: string }).id)
    return origPut.call(this, value, key)
  })
  return ids
}

afterEach(() => vi.restoreAllMocks())

test('예전 판(원자료 한 칸)이 그대로 열리고, 다음 저장 때 갈래마다 나뉘며 예전 칸은 지워짐', async () => {
  const p: Project = { ...fakeProject('[시험] 갈래 저장'), designs: [{ id: 'd1', name: 'A안' }] } as Project
  p.collected = { A: layer('A', 3), B: layer('B', 2) }
  // 2026-12-12 판 앱이 저장해 둔 모양 (판 7, 원자료는 parts 표에 'collected' 한 칸)
  const old = new Dexie('site-agent')
  old.version(7).stores({ projects: 'id, updatedAt', photos: 'id, projectId', versions: 'id, projectId, createdAt', fonts: 'id, family', panelImages: 'id, projectId', kv: 'key', parts: 'id, projectId' })
  const { collected, designs, ...light } = p
  await old.table('projects').put(light)
  await old.table('parts').put({ id: `${p.id}|collected`, projectId: p.id, key: 'collected', value: collected })
  await old.table('parts').put({ id: `${p.id}|designs`, projectId: p.id, key: 'designs', value: designs })
  old.close()

  const { getProject, putProject } = await import('../src/model/db')
  const back = (await getProject(p.id))!
  expect(back).toEqual(p)

  await putProject(back)
  const parts = await rawParts(p.id)
  expect(Object.keys(parts).sort()).toEqual(['collected:A', 'collected:B', 'designs'])
  expect(parts['collected:A']).toEqual(p.collected.A)
  expect(await getProject(p.id)).toEqual(p)
})

test('갈래 하나만 바꾸면 그 갈래만 쓰고, 뺀 갈래는 지움', async () => {
  const { getProject, putProject } = await import('../src/model/db')
  const p = fakeProject('[시험] 바뀐 갈래만')
  p.collected = { big: layer('big', 500), small: layer('small', 1), gone: layer('gone', 1) }
  await putProject(p)
  const cur = (await getProject(p.id))!

  // 환경 계산 결과를 넣고 한 갈래를 뺀 다음 판 (applyUpdate처럼 겉만 새 물건, 갈래는 같은 물건)
  const { gone, ...rest } = cur.collected
  void gone
  const next: Project = { ...cur, collected: { ...rest, 'env:result': layer('env:result', 1) } }
  const puts = spyPuts()
  await putProject(next)
  expect(puts).toEqual([`${p.id}|collected:env:result`])
  // 원자료와 상관없는 칸만 고치면 원자료는 쓰지 않음
  puts.length = 0
  const renamed = { ...next, brief: { ...next.brief, projectName: '이름만' } }
  await putProject(renamed)
  expect(puts).toEqual([])
  const parts = await rawParts(p.id)
  expect(Object.keys(parts).sort()).toEqual(['collected:big', 'collected:env:result', 'collected:small'])
  expect(await getProject(p.id)).toEqual(renamed)
})

test('처음 저장하는 프로젝트(예: 파일에서 가져옴)는 갈래를 모두 쓰고, 저장소에 남은 옛 갈래는 지움', async () => {
  const { putProject } = await import('../src/model/db')
  const p = fakeProject('[시험] 가져옴')
  p.collected = { A: layer('A', 2), B: layer('B', 2) }
  await putProject(p)
  // 다른 탭·새로 연 앱처럼 저장소와 맞춘 기록 없이 같은 id로 다시 저장
  const fresh = structuredClone({ ...p, collected: { A: layer('A', 3) } })
  vi.resetModules()
  const again = await import('../src/model/db')
  await again.putProject(fresh)
  expect(Object.keys(await rawParts(p.id)).sort()).toEqual(['collected:A'])
  expect((await again.getProject(p.id))!.collected).toEqual(fresh.collected)
})
