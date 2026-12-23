// 미리보기에서 실제 사이트의 저장소를 읽기만 함 (2026-12-23 사용자: 미리보기에서 만든 3D 모형이 정식 사이트와 다름).
// 미리보기는 저장소가 따로라 자료 폴더 연결(10m 지형·수치지도·정밀도로지도)이 없고, 그러면 정밀 지도 없이 만든 어림 모형이 나왔음.
// 실제 사이트 저장소에는 아무것도 쓰지 않는다: 없으면 만들지 않고, 판(version)을 올리지 않고, 읽기 전용으로만 열고 바로 닫음.

import { PREVIEW_PR } from '../lib/previewMode'
import type { FontRecord, PartRecord, PhotoRecord } from './db'
import { getProject, listFontRecords, putFont, putPhoto, putProject, putVersions } from './db'
import type { Project } from './types'
import type { VersionRecord } from './versions'

const REAL = 'site-agent'

async function openReal(): Promise<IDBDatabase | null> {
  if (!PREVIEW_PR) return null
  try {
    // 이름만 보고 없으면 열지 않음 (열면 빈 저장소가 생김)
    if (!(await indexedDB.databases()).some((d) => d.name === REAL)) return null
    return await new Promise((resolve) => {
      const rq = indexedDB.open(REAL)
      // 그 사이 지워졌으면 새로 만들지 않게 되돌림
      rq.onupgradeneeded = () => rq.transaction?.abort()
      rq.onerror = () => resolve(null)
      rq.onsuccess = () => {
        const db = rq.result
        // 실제 사이트가 저장소를 고치려 하면 바로 비켜 줌
        db.onversionchange = () => db.close()
        resolve(db)
      }
    })
  } catch {
    return null
  }
}

/** 실제 사이트 저장소를 읽기 전용으로 열어 fn을 하고 닫음. 저장소나 표가 없으면 undefined */
async function readReal<T>(stores: string[], fn: (tx: IDBTransaction) => Promise<T>): Promise<T | undefined> {
  const db = await openReal()
  if (!db) return undefined
  try {
    const have = stores.filter((s) => db.objectStoreNames.contains(s))
    if (!have.includes(stores[0])) return undefined
    return await fn(db.transaction(have, 'readonly'))
  } catch {
    return undefined
  } finally {
    db.close()
  }
}

const done = <T>(rq: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    rq.onsuccess = () => resolve(rq.result)
    rq.onerror = () => reject(rq.error)
  })
const rows = <T>(tx: IDBTransaction, store: string, projectId?: string): Promise<T[]> =>
  !tx.objectStoreNames.contains(store)
    ? Promise.resolve([])
    : done((projectId ? tx.objectStore(store).index('projectId').getAll(projectId) : tx.objectStore(store).getAll()) as IDBRequest<T[]>)

/** 실제 사이트의 설정값 하나 (연결한 자료 폴더) */
export function realKv<T>(key: string): Promise<T | undefined> {
  return readReal(['kv'], async (tx) => ((await done(tx.objectStore('kv').get(key))) as { value: T } | undefined)?.value)
}

export interface RealProject {
  id: string
  name: string
  updatedAt: string
}

/** 실제 사이트에 있는 프로젝트 (미리보기가 아니거나 없으면 빈 목록) */
export async function listRealProjects(): Promise<RealProject[]> {
  const all = await readReal(['projects'], (tx) => rows<Project>(tx, 'projects'))
  return (all ?? [])
    .map((p) => ({ id: p.id, name: p.brief?.projectName || '이름 없는 프로젝트', updatedAt: p.updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/**
 * 실제 사이트의 프로젝트를 사진·조사 버전·올린 글꼴까지 미리보기로 복사. 실제 사이트 것은 그대로.
 * @param replace 미리보기에 같은 프로젝트가 있을 때 바꿀지 물음
 * @returns 가져온 이름, 그만두었으면 null
 */
export async function copyRealProject(id: string, replace: () => boolean): Promise<string | null> {
  if ((await getProject(id)) && !replace()) return null
  const got = await readReal(['projects', 'parts', 'photos', 'versions', 'fonts'], async (tx) => {
    const [rec, parts, photos, versions, fonts] = await Promise.all([
      done(tx.objectStore('projects').get(id)) as Promise<Record<string, unknown> | undefined>,
      rows<PartRecord>(tx, 'parts', id),
      rows<PhotoRecord>(tx, 'photos', id),
      rows<VersionRecord>(tx, 'versions', id),
      rows<FontRecord>(tx, 'fonts'),
    ])
    return { rec, parts, photos, versions, fonts }
  })
  if (!got?.rec) throw new Error('실제 사이트에서 그 프로젝트를 읽지 못했습니다.')
  // 큰 갈래를 다시 합침 (db.ts getProject와 같은 차례: 예전 한 칸 → 갈래마다)
  const p: Record<string, unknown> = { ...got.rec }
  const collected: Record<string, unknown> = { ...((p.collected as object | undefined) ?? {}) }
  for (const x of got.parts) if (x.key === 'collected') Object.assign(collected, x.value)
  for (const x of got.parts) {
    if (x.key.startsWith('collected:')) collected[x.key.slice('collected:'.length)] = x.value
    else if (x.key !== 'collected') p[x.key] = x.value
  }
  p.collected = collected
  const project = p as unknown as Project
  for (const photo of got.photos) await putPhoto(photo)
  await putProject(project, { replace: true })
  await putVersions(got.versions)
  const have = new Set((await listFontRecords()).map((f) => f.id))
  for (const f of got.fonts) if (!have.has(f.id)) await putFont(f)
  return project.brief.projectName || '이름 없는 프로젝트'
}
