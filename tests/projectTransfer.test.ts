// 프로젝트 옮기기·옛 자료 정리 — 내 프로젝트가 깨지면 되돌리기 어려움 (작업-방식 §2.7).
// 브라우저 저장소(IndexedDB)는 fake-indexeddb로 흉내 (tests/setup.ts).
import { describe, expect, test } from 'vitest'
import { projectDims, dimsOf, changedDims } from '../src/export/modelDims'
import { deleteProject, dropRemovedPast, getPhoto, getProject, listPanelImages, listProjects, putPanelImage, putPhoto, putProject, putVersions } from '../src/model/db'
import { exportProjectFile, importProjectFile, mergeObservations, readProjectFile } from '../src/model/transfer'
import { SCHEMA_VERSION, type Project } from '../src/model/types'
import type { VersionRecord } from '../src/model/versions'
import { bytesOf, fakePhoto, fakeProject, observation } from './fixtures/fakeProject'

const asFile = (blob: Blob, name = 'p.siteagent.json') => new File([blob], name, { type: 'application/json' })
const json = (o: unknown) => asFile(new Blob([JSON.stringify(o)]))

describe('내보내기 → 가져오기 왕복', () => {
  test('프로젝트·수집 자료·관찰·사진 바이트·버전이 그대로 돌아옴', async () => {
    const p = fakeProject()
    await putProject(p)
    await putPhoto(fakePhoto('ph-1', p.id, [255, 216, 1, 2, 3, 250]))
    const version = { id: 'v-1', projectId: p.id, name: '처음', createdAt: '2026-12-01T10:00:00Z', trigger: 'manual', snap: {} } as unknown as VersionRecord
    await putVersions([version])

    const out = await exportProjectFile(p)
    expect(out.photoCount).toBe(1)
    expect(out.filename).toMatch(/\.siteagent\.json$/)

    // 다른 기기처럼: 이 브라우저에서 지운 뒤 가져옴
    await deleteProject(p.id)
    expect(await getProject(p.id)).toBeUndefined()
    const r = await importProjectFile(asFile(out.blob), () => 'overwrite')
    expect(r).toEqual({ name: '[시험] 옮기기', photoCount: 1 })

    const back = await getProject(p.id)
    // 가져온 내용은 그 파일에 있으므로 '내보낸 날'만 파일을 만든 때로 (2026-12-23)
    expect(back!.lastExportedAt).toBeTruthy()
    expect({ ...back, lastExportedAt: p.lastExportedAt }).toEqual(p)
    const photo = await getPhoto('ph-1')
    expect(await bytesOf(photo!.blob)).toEqual([255, 216, 1, 2, 3, 250])
    expect(photo!.projectId).toBe(p.id)
    const file = JSON.parse(await out.blob.text()) as { versions: VersionRecord[]; schema: number }
    expect(file.schema).toBe(SCHEMA_VERSION)
    expect(file.versions.map((v) => v.id)).toEqual(['v-1'])
  })

  test('같은 프로젝트가 있을 때 사본으로: 새 id·새 사진 id·이름에 (사본), 원본은 그대로', async () => {
    const p = fakeProject('[시험] 사본')
    await putProject(p)
    await putPhoto(fakePhoto('ph-1', p.id, [1, 2, 3]))
    const out = await exportProjectFile(p)
    const r = await importProjectFile(asFile(out.blob), () => 'copy')
    expect(r.name).toBe('[시험] 사본 (사본)')

    const all = await listProjects()
    const copy = all.find((x) => x.name === '[시험] 사본 (사본)')!
    expect(copy.id).not.toBe(p.id)
    const cp = (await getProject(copy.id))!
    const newPhotoId = cp.cards[0].observation!.photoIds[0]
    expect(newPhotoId).not.toBe('ph-1')
    expect(await bytesOf((await getPhoto(newPhotoId))!.blob)).toEqual([1, 2, 3])
    expect(cp.collected).toEqual(p.collected)
    expect((await getProject(p.id))!.brief.projectName).toBe('[시험] 사본')
  })

  test('이 앱 파일이 아니거나 더 새 판에서 만든 파일은 거절', async () => {
    await expect(readProjectFile(asFile(new Blob(['not json'])))).rejects.toThrow('JSON 파일이 아닙니다')
    await expect(readProjectFile(json({ app: 'other', project: {} }))).rejects.toThrow('내보낸 프로젝트 파일이 아닙니다')
    await expect(readProjectFile(json({ app: 'site-agent', schema: SCHEMA_VERSION + 1, project: fakeProject() }))).rejects.toThrow('더 새로운 버전')
  })
})

describe('다른 기기의 관찰 합치기', () => {
  test('같은 관찰은 더 최근 것으로(번호 유지), 새 관찰은 새 번호, 다른 프로젝트의 연결은 지움', () => {
    const cur = fakeProject()
    const inc: Project = { ...fakeProject(), cards: [observation('O-07', 'uid-1', ['ph-1'], '2026-12-02T09:00:00Z', '고친 글'), observation('O-08', 'uid-2', [], '2026-12-02T10:00:00Z', '새 관찰')] }
    const r = mergeObservations(cur, inc)
    expect(r).toMatchObject({ added: 1, updated: 1, unchanged: 0, sameProject: false, droppedLinks: 2 })
    expect(cur.cards.map((c) => [c.id, c.text])).toEqual([
      ['O-01', '고친 글'],
      ['O-02', '새 관찰'],
    ])
    expect(cur.cards.every((c) => c.observation!.links.length === 0)).toBe(true)
  })
})

describe('옛 자료 정리 — ⑫ 과거와 현재 없앰 (dropRemovedPast)', () => {
  test('past 칸과 그 사진·그림만 지우고 나머지는 그대로', async () => {
    const p = fakeProject('[시험] 과거')
    const old = { ...p, past: { images: [{ id: 'past-photo' }, { id: '' }, {}] } } as unknown as Project
    await putProject(old)
    await putPhoto(fakePhoto('past-photo', p.id, [9]))
    await putPhoto(fakePhoto('ph-1', p.id, [1]))
    const img = (panelId: string) => ({ id: `${p.id}|n|${panelId}`, projectId: p.id, mode: 'n' as const, panelId, key: 'k', svg: '<svg/>', out: { layers: [], legend: [], summary: [], caption: '' }, savedAt: '2026-12-01' })
    await putPanelImage(img('past:1990'))
    await putPanelImage(img('zoning'))

    const clean = await dropRemovedPast(old)
    expect('past' in clean).toBe(false)
    expect(clean).toEqual(p)
    expect('past' in (await getProject(p.id))!).toBe(false)
    expect(await getPhoto('past-photo')).toBeUndefined()
    expect(await getPhoto('ph-1')).toBeDefined()
    expect((await listPanelImages(p.id, 'n')).map((r) => r.panelId)).toEqual(['zoning'])
  })

  test('past 칸이 없으면 아무것도 안 함 (같은 물건 그대로)', async () => {
    const p = fakeProject('[시험] 과거 없음')
    expect(await dropRemovedPast(p)).toBe(p)
  })
})

describe('어림 치수 옮기기 (projectDims)', () => {
  test('예전 하천 깊이 막대(0~1.5) → 어림 치수 %로', () => {
    expect(projectDims({ riverDepth: 0.6 })).toEqual({ riverDepth: 60 })
    expect(projectDims({ riverDepth: 1.5, modelDims: { floorApt: 3 } })).toEqual({ riverDepth: 150, floorApt: 3 })
  })

  test('기본값(1)·없음·이미 옮긴 값은 그대로', () => {
    expect(projectDims({ riverDepth: 1 })).toBeUndefined()
    expect(projectDims({})).toBeUndefined()
    expect(projectDims({ riverDepth: 0.5, modelDims: { riverDepth: 120 } })).toEqual({ riverDepth: 120 })
    expect(projectDims({ riverDepth: Number.NaN, modelDims: { floorApt: 3 } })).toEqual({ floorApt: 3 })
  })

  test('범위 밖 값은 자르고, 저장할 땐 기본값과 다른 것만', () => {
    const d = dimsOf({ riverDepth: 999, nope: 5 })
    expect(d.riverDepth).toBe(150)
    expect(changedDims(d)).toEqual({ riverDepth: 150 })
    expect(changedDims(dimsOf(null))).toEqual({})
  })
})
