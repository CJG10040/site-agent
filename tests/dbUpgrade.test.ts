// 저장 구조를 바꿀 때 예전 프로젝트가 열리며 옮겨지는지 (CLAUDE.md '저장 구조를 바꾸면 … 옮겨지게').
// 2026-12-12 판 7: 큰 갈래(수집 원자료·설계안)를 projects 표에서 parts 표로 나눔.
// 이 파일은 앱의 저장소 코드를 불러오기 전에 판 6 저장소를 먼저 만들어야 해서 따로 둠.
import Dexie from 'dexie'
import { expect, test } from 'vitest'
import { fakeProject } from './fixtures/fakeProject'

test('판 6 저장소의 프로젝트가 판 7로 열리며 큰 갈래가 parts 표로 옮겨지고, 내용은 그대로', async () => {
  const p = { ...fakeProject('[시험] 예전 저장소'), designs: [{ id: 'd1', name: 'A안' }] }

  // 예전 앱(판 6)이 저장해 둔 모양
  const old = new Dexie('site-agent')
  old.version(6).stores({ projects: 'id, updatedAt', photos: 'id, projectId', versions: 'id, projectId, createdAt', fonts: 'id, family', panelImages: 'id, projectId', kv: 'key' })
  await old.table('projects').put(p)
  old.close()

  // 지금 앱으로 염
  const { getProject } = await import('../src/model/db')
  const back = await getProject(p.id)
  expect(back).toEqual(p)

  // 저장소 안: projects 표에는 가벼운 칸만, 큰 갈래는 parts 표에
  const raw = new Dexie('site-agent')
  await raw.open()
  expect(raw.verno).toBe(7)
  const rec = (await raw.table('projects').get(p.id)) as Record<string, unknown>
  expect('collected' in rec).toBe(false)
  expect('designs' in rec).toBe(false)
  const parts = (await raw.table('parts').where('projectId').equals(p.id).toArray()) as { key: string }[]
  expect(parts.map((x) => x.key).sort()).toEqual(['collected', 'designs'])
  raw.close()
})
