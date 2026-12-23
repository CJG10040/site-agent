// 같은 프로젝트를 창 두 개에서 열어도 서로의 글을 지우지 않는지 (2026-12-23 자료 보호).
// 창 하나 = 저장소 코드를 따로 불러온 것 하나 (같은 가짜 IndexedDB를 함께 씀).
import { describe, expect, test, vi } from 'vitest'
import { merge3, mergeProject } from '../src/model/mergeProject'
import type { Card, Project } from '../src/model/types'
import { applyUpdate } from '../src/model/useProject'
import { fakeProject } from './fixtures/fakeProject'

type Db = typeof import('../src/model/db')
async function openWindow(): Promise<Db> {
  vi.resetModules()
  return import('../src/model/db')
}
const layer = (id: string, n: number) => ({ dataset_id: id, retrieved_at: '2026-12-01T00:00:00Z', features: Array.from({ length: n }, (_, i) => ({ type: 'Feature' as const, geometry: null, properties: { n: i } })) })
const card = (id: string, text: string): Card => ({ id, type: 'FACT', topic: '시험', text, related_source_ids: [], related_card_ids: [], origin: 'user', confidence: 'high', human_validation_required: false, status: 'confirmed', user_note: '', created_at: '', updated_at: '', history: [], edited: false }) as unknown as Card

async function twoWindows(name: string, seed: (p: Project) => void = () => undefined) {
  const A = await openWindow()
  const B = await openWindow()
  const p = fakeProject(name)
  seed(p)
  await A.putProject(p)
  const a = (await A.getProject(p.id))!
  const b = (await B.getProject(p.id))!
  return { A, B, id: p.id, a, b }
}

describe('두 창에서 저장', () => {
  test('서로 다른 칸을 고치면 둘 다 남음 (예전엔 나중에 저장한 창이 앞의 글을 지움)', async () => {
    const { A, B, id, a, b } = await twoWindows('[시험] 두 창')
    await B.putProject(applyUpdate(b, (d) => void (d.question.curiosity = '두 번째 창에서 쓴 첫 질문')))
    const r = await A.putProject(applyUpdate(a, (d) => void (d.brief.program = '첫 번째 창에서 고친 프로그램')))
    // 합친 것을 화면에도 돌려줌
    expect(r.project.question.curiosity).toBe('두 번째 창에서 쓴 첫 질문')
    const back = (await A.getProject(id))!
    expect(back.question.curiosity).toBe('두 번째 창에서 쓴 첫 질문')
    expect(back.brief.program).toBe('첫 번째 창에서 고친 프로그램')
  })

  test('원자료는 바뀐 갈래만 가져오고, 바뀌지 않은 갈래는 같은 물건 그대로', async () => {
    const { A, B, id, a, b } = await twoWindows('[시험] 갈래', (p) => {
      p.collected = { big: layer('big', 200), gone: layer('gone', 1), env: layer('env', 1) }
    })
    // 한 창에서 다시 수집 (갈래 하나 바꾸고 하나 지우고 하나 더함)
    await B.putProject(
      applyUpdate(b, (d) => {
        d.collected.env = layer('env', 5)
        delete d.collected.gone
        d.collected.fresh = layer('fresh', 2)
      }),
    )
    let cur = applyUpdate(a, (d) => void (d.brief.program = '메모'))
    const pulled = (await A.pullProject(id, () => cur))!
    expect(pulled.collected.big).toBe(a.collected.big)
    expect(pulled.collected.env.features).toHaveLength(5)
    expect(Object.keys(pulled.collected).sort()).toEqual(['big', 'env', 'fresh'])
    expect(pulled.brief.program).toBe('메모')
    cur = pulled
    const r = await A.putProject(cur)
    expect(r.project).toBe(cur)
    expect((await A.getProject(id))!.collected).toEqual(pulled.collected)
    // 가져올 것이 없으면 null
    expect(await A.pullProject(id, () => r.project)).toBeNull()
    // 저쪽 창도 메모를 받음
    const got = (await B.pullProject(id, () => b))!
    expect(got.brief.program).toBe('메모')
  })

  test('다른 창에서 지운 프로젝트는 되살아나지 않음, 파일로 다시 가져오면 저장됨', async () => {
    const { A, B, id, a, b } = await twoWindows('[시험] 지움')
    await A.deleteProject(id)
    const r = await B.putProject(applyUpdate(b, (d) => void (d.brief.program = '늦은 저장')))
    expect(r.gone).toBe(true)
    expect(await A.getProject(id)).toBeUndefined()
    // 열어 둔 적 있는 창에서 가져와도 (지운 표시 때문에 조용히 안 들어가지 않게)
    expect((await B.putProject(a, { replace: true })).gone).toBeFalsy()
    expect((await A.getProject(id))!.brief.projectName).toBe('[시험] 지움')
  })

  test('파일로 덮어쓰면 다른 창에서 고친 것과 섞지 않고 파일 그대로', async () => {
    const { A, B, id, a, b } = await twoWindows('[시험] 덮어쓰기', (p) => {
      p.collected = { env: layer('env', 1) }
    })
    await B.putProject(applyUpdate(b, (d) => void (d.brief.program = '다른 창')))
    const file = structuredClone(a)
    await A.putProject(file, { replace: true })
    const back = (await A.getProject(id))!
    expect(back.brief.program).toBe(a.brief.program)
    expect(back.collected.env.features).toHaveLength(1)
  })

  test('열어 둔 사이 브라우저가 저장소를 비워도, 다음 저장 때 원자료까지 모두 다시 씀', async () => {
    const { A, id, a } = await twoWindows('[시험] 비움', (p) => {
      p.collected = { big: layer('big', 20) }
    })
    const { default: Dexie } = await import('dexie')
    const raw = new Dexie('site-agent')
    await raw.open()
    for (const t of raw.tables) await t.clear()
    raw.close()
    await A.putProject(applyUpdate(a, (d) => void (d.brief.program = '한 글자')))
    const C = await openWindow()
    const back = (await C.getProject(id))!
    expect(back.collected.big.features).toHaveLength(20)
    expect(back.brief.program).toBe('한 글자')
  })

  test('한 창에서 저장이 겹쳐도 앞 저장을 남의 것으로 보지 않음 (지운 카드가 되살아나지 않게)', async () => {
    const { A, id, a } = await twoWindows('[시험] 겹침')
    const added = applyUpdate(a, (d) => void d.cards.push(card('F-90', '넣었다가')))
    const removed = applyUpdate(added, (d) => void (d.cards = d.cards.filter((c) => c.id !== 'F-90')))
    await Promise.all([A.putProject(added), A.putProject(removed)])
    expect((await A.getProject(id))!.cards.some((c) => c.id === 'F-90')).toBe(false)
  })

  test('다른 창에 알림이 감 (자기 창에는 안 감)', async () => {
    const { A, B, id, b } = await twoWindows('[시험] 알림')
    const got: string[] = []
    const own: string[] = []
    const off = [A.onProjectSaved((m) => got.push(`${m.type}:${m.id}`)), B.onProjectSaved((m) => own.push(m.type))]
    await B.putProject(applyUpdate(b, (d) => void (d.brief.program = 'x')))
    await vi.waitFor(() => expect(got).toContain(`saved:${id}`))
    expect(own).toEqual([])
    off.forEach((f) => f())
  })
})

describe('합치기', () => {
  const base = [card('F-01', '하나'), card('F-02', '둘'), card('F-03', '셋')]
  const texts = (x: unknown) => (x as Card[]).map((c) => `${c.id}:${c.text}`)
  const copy = () => structuredClone(base)

  test('서로 다른 카드를 고치고 더해도 모두 남음', () => {
    const ours = copy()
    ours[0].text = '하나 고침'
    ours.push(card('O-01', '우리 관찰'))
    const theirs = copy()
    theirs[2].user_note = '메모'
    theirs.push(card('O-02', '저쪽 관찰'))
    const m = merge3(base, ours, theirs) as Card[]
    expect(texts(m).sort()).toEqual(['F-01:하나 고침', 'F-02:둘', 'F-03:셋', 'O-01:우리 관찰', 'O-02:저쪽 관찰'])
    expect(m.find((c) => c.id === 'F-03')!.user_note).toBe('메모')
    // 바뀌지 않은 카드는 같은 물건
    expect(m.find((c) => c.id === 'F-02')).toBe(ours[1])
  })

  test('지운 것은 지워지고, 지우는 사이 다른 창에서 고친 것은 남음', () => {
    const ours = copy().filter((c) => c.id !== 'F-02')
    expect(texts(merge3(base, ours, [...copy(), card('O-01', '새것')]))).toEqual(['F-01:하나', 'F-03:셋', 'O-01:새것'])
    const theirs = copy()
    theirs[1].text = '둘 고침'
    expect(texts(merge3(base, ours, theirs))).toEqual(['F-01:하나', 'F-02:둘 고침', 'F-03:셋'])
  })

  test('순서를 바꾼 쪽의 순서를 따름', () => {
    const moved = [copy()[2], copy()[0], copy()[1]]
    const added = [...copy(), card('O-01', '새것')]
    expect(texts(merge3(base, moved, added)).map((t) => t.slice(0, 4))).toEqual(['F-03', 'O-01', 'F-01', 'F-02'])
    expect(texts(merge3(base, added, moved)).map((t) => t.slice(0, 4))).toEqual(['F-03', 'O-01', 'F-01', 'F-02'])
  })

  test('같은 칸을 둘 다 고치면 지금 저장하는 쪽, 카드 번호 세기는 큰 쪽', () => {
    const p = fakeProject('[시험] 합치기')
    const ours = applyUpdate(p, (d) => {
      d.brief.program = '우리'
      d.counters = { F: 5, O: 1 }
    })
    const theirs = applyUpdate(structuredClone(p), (d) => {
      d.brief.program = '저쪽'
      d.brief.theme = '주제'
      d.counters = { F: 3, O: 4 }
    })
    const m = mergeProject(p, ours, theirs)
    expect(m.brief.program).toBe('우리')
    expect(m.brief.theme).toBe('주제')
    expect(m.counters).toMatchObject({ F: 5, O: 4 })
    // 저쪽이 바꾼 것이 없으면 같은 물건 (화면을 다시 그리지 않게)
    expect(mergeProject(p, ours, structuredClone(p)).brief).toBe(ours.brief)
  })

  test('칸을 새로 만들거나 없앤 것도 따라감', () => {
    const p = fakeProject('[시험] 칸')
    const theirs = { ...structuredClone(p), panelSummary: '요약' } as Project
    expect(mergeProject(p, p, theirs).panelSummary).toBe('요약')
    const { panelSummary, ...without } = theirs
    void panelSummary
    expect('panelSummary' in mergeProject(theirs, theirs, without as Project)).toBe(false)
  })
})
