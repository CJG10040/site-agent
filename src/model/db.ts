// 브라우저 저장소 (IndexedDB).
// 사생활 보호 모드 등에서 IndexedDB를 쓸 수 없으면 모든 함수가 실패를 알리고, 앱은 메모리에서만 동작한다.

import Dexie, { type EntityTable } from 'dexie'
import type { Project } from './types'
import type { PanelOutput } from '../diagrams/compose'
import type { VersionRecord, VersionTrigger } from './versions'
import { DB_NAME } from '../lib/previewMode'
import { mergeProject } from './mergeProject'
import { newId } from './project'

/** 현장 사진 — 프로젝트 문서와 따로 저장 (크기가 커서) */
export interface PhotoRecord {
  id: string
  projectId: string
  blob: Blob // 긴 변 2048px JPEG
  thumb: Blob // 긴 변 360px JPEG
  width: number
  height: number
  /** 사진 정보(EXIF)에서 읽은 촬영 시각 "YYYY-MM-DDTHH:mm" */
  takenAt: string | null
  lon: number | null
  lat: number | null
  originalName: string
  createdAt: string
}

/** 올린 글꼴 (2026-11-21 묶음 D3) — 프로젝트와 따로, 이 브라우저에만 */
export interface FontRecord {
  id: string
  /** 글꼴 집안 이름 (파일에서 읽음, 못 읽으면 파일 이름에서 — 목록에서 골라 맞출 수 있음) */
  family: string
  /** 처음 읽은 이름 */
  readName?: string
  /** 파일 안 이름을 못 읽어 파일 이름에서 짐작함 (woff2 등) */
  guessed?: boolean
  fileName: string
  /** 100~900 */
  weight: number
  italic: boolean
  /** ttf·otf·woff·woff2 */
  ext: string
  size: number
  data: Blob
  addedAt: string
}

/** 그려 둔 도판 (2026-11-22 사용자 결정: 새로고침 뒤에도 다시 그리지 않고 바로 보이게) — 프로젝트·보기(보통/패널)·도판마다 마지막 한 장 */
export interface PanelImageRecord {
  /** `${projectId}|${mode}|${panelId}` */
  id: string
  projectId: string
  /** n = 보통 도판, p = 패널 모드 */
  mode: 'n' | 'p'
  panelId: string
  /** 그릴 때의 자료·설정 열쇠 — 지금 열쇠와 다르면 '바뀜' */
  key: string
  svg: string
  out: PanelOutput
  savedAt: string
  /**
   * 화면에 보일 작은 그림(WebP, 2026-12-13). 큰 SVG를 화면에 걸면 브라우저가 한 장에 0.05~0.1초씩 화면을 멈추고 읽어서
   * ⑥ 도판 카드·⑨ 리포트는 이것을 보여 줌. 없으면(예전에 그린 것) 쉬는 틈에 만들어 넣음. 받기·인쇄·크게 보기는 SVG 그대로
   */
  thumb?: Blob
}

/**
 * 프로젝트의 큰 갈래(수집 원자료·설계안 매스)를 따로 둔 칸 (2026-12-12 최적화).
 * 예전에는 글을 고칠 때마다 수십 MB 원자료까지 통째로 다시 써서 저장할 때마다 화면이 0.2초쯤 멈췄음 — 이제 그 갈래가 바뀐 때만 씀.
 */
export interface PartRecord {
  /** `${projectId}|${key}` */
  id: string
  projectId: string
  /** 'designs' · 수집 원자료는 갈래마다 'collected:<갈래>' (2026-12-13) — 예전 판은 'collected' 하나에 통째로 */
  key: HeavyKey | `${typeof LAYER_PREFIX}${string}`
  value: unknown
}

/**
 * 수집 원자료는 갈래(레이어)마다 따로 씀 (2026-12-13 남은 화면 멈춤): 예전엔 갈래 하나만 바뀌어도(환경 계산 결과를 넣는 등)
 * 건물 2만 동을 포함한 원자료 전체를 다시 써서 저장할 때마다 0.14초 멈췄음. 이제 바뀐 갈래만, 큰 갈래도 하나씩 나눠 씀.
 * 예전 판('collected' 한 칸)은 읽을 때 그대로 쓰고, 다음 저장 때 갈래마다 나눠 쓰고 지움.
 */
const LAYER_PREFIX = 'collected:'

/** 따로 저장하는 큰 갈래 */
const HEAVY = ['collected', 'designs'] as const
type HeavyKey = (typeof HEAVY)[number]

// 미리보기 빌드는 'site-agent-preview' (lib/previewMode) — 실제 사이트의 프로젝트와 섞이지 않게
const db = new Dexie(DB_NAME) as Dexie & {
  projects: EntityTable<Project, 'id'>
  photos: EntityTable<PhotoRecord, 'id'>
  versions: EntityTable<VersionRecord, 'id'>
  fonts: EntityTable<FontRecord, 'id'>
  panelImages: EntityTable<PanelImageRecord, 'id'>
  kv: EntityTable<{ key: string; value: unknown }, 'key'>
  parts: EntityTable<PartRecord, 'id'>
}

db.version(1).stores({
  projects: 'id, updatedAt',
})
db.version(2).stores({
  projects: 'id, updatedAt',
  photos: 'id, projectId',
})
// Phase 12: 조사 버전 (해석의 시점별 기록)
db.version(3).stores({
  projects: 'id, updatedAt',
  photos: 'id, projectId',
  versions: 'id, projectId, createdAt',
})
// 묶음 D3: 올린 글꼴
db.version(4).stores({
  projects: 'id, updatedAt',
  photos: 'id, projectId',
  versions: 'id, projectId, createdAt',
  fonts: 'id, family',
})
// 그려 둔 도판 (2026-11-22)
db.version(5).stores({
  projects: 'id, updatedAt',
  photos: 'id, projectId',
  versions: 'id, projectId, createdAt',
  fonts: 'id, family',
  panelImages: 'id, projectId',
})
// 이 브라우저의 설정값 (2026-11-22 묶음 H2: 연결한 자료 폴더 — 폴더 핸들은 IndexedDB에만 넣을 수 있음)
db.version(6).stores({
  projects: 'id, updatedAt',
  photos: 'id, projectId',
  versions: 'id, projectId, createdAt',
  fonts: 'id, family',
  panelImages: 'id, projectId',
  kv: 'key',
})
// 큰 갈래 따로 (2026-12-12): 있던 프로젝트는 열 때 한 번 나눔
db.version(7)
  .stores({
    projects: 'id, updatedAt',
    photos: 'id, projectId',
    versions: 'id, projectId, createdAt',
    fonts: 'id, family',
    panelImages: 'id, projectId',
    kv: 'key',
    parts: 'id, projectId',
  })
  .upgrade(async (tx) => {
    const projects = tx.table('projects')
    const parts = tx.table('parts')
    const all = (await projects.toArray()) as Record<string, unknown>[]
    for (const p of all) {
      const id = p.id as string
      for (const k of HEAVY) {
        if (p[k] !== undefined) await parts.put({ id: `${id}|${k}`, projectId: id, key: k, value: p[k] })
        delete p[k]
      }
      await projects.put(p)
    }
  })

/**
 * 프로젝트마다 마지막으로 저장소와 맞춘 모습 (이 창 기준). 같은 물건인 갈래는 다시 쓰지 않고,
 * 그 사이 다른 창이 저장했으면 이것과 비교해 각자 바꾼 것을 합친다 (2026-12-23).
 */
interface Saved {
  /** 그때의 프로젝트 전체 (속은 복사하지 않고 같은 물건을 가리킴 — 프로젝트는 고칠 때 새 물건이 됨) */
  base: Project
  /** 저장소에 갈래마다 따로 있는 수집 원자료 이름 */
  layers: Set<string>
  /** 예전 판 'collected' 한 칸이 아직 있음 */
  legacy: boolean
  rev: string | null
  stamps: Record<string, string>
}
const saved = new Map<string, Saved>()

/** 저장할 때마다 바뀌는 표시 (kv 'sync:<id>'): 다른 창이 저장했는지, 큰 갈래 중 무엇을 바꿨는지 읽지 않고 앎 */
interface Sync {
  rev: string
  /** 큰 갈래(parts의 key) → 마지막으로 쓰거나 지운 rev */
  stamps: Record<string, string>
}
const syncKey = (id: string) => `sync:${id}`
/** 지운 프로젝트 표시 — 다른 창이 다시 저장해 되살리지 않게. 이 표시 없이 프로젝트가 사라졌으면 브라우저가 저장소를 비운 것 */
const goneKey = (id: string) => `gone:${id}`

export interface ProjectMessage {
  type: 'saved' | 'deleted'
  id: string
}

/** 이 브라우저의 다른 창들에 알림 (자기 창에는 오지 않음) */
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${DB_NAME}:projects`)
// 자동 시험(Node)에서 이것 때문에 끝나지 않는 일이 없게
;(channel as unknown as { unref?: () => void } | null)?.unref?.()

const tell = (m: ProjectMessage): void => {
  try {
    channel?.postMessage(m)
  } catch {
    // 알리지 못해도 저장할 때 합쳐짐
  }
}

/** 다른 창에서 프로젝트를 저장하거나 지웠을 때 */
export function onProjectSaved(fn: (m: ProjectMessage) => void): () => void {
  const on = (e: MessageEvent) => fn(e.data as ProjectMessage)
  channel?.addEventListener('message', on)
  return () => channel?.removeEventListener('message', on)
}

export interface ProjectSummary {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  lastExportedAt: string | null
  address: string
  factCount: number
  observationCount: number
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await db.projects.orderBy('updatedAt').reverse().toArray()
  return all.map((p) => ({
    id: p.id,
    name: p.brief.projectName || '이름 없는 프로젝트',
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    lastExportedAt: p.lastExportedAt,
    address: p.site.address?.road || p.site.address?.parcel || p.site.parcels[0]?.addr || '',
    factCount: p.cards.filter((c) => c.type === 'FACT' && c.status === 'confirmed').length,
    observationCount: p.cards.filter((c) => c.type === 'OBSERVATION' && c.status !== 'rejected').length,
  }))
}

export async function getProject(id: string): Promise<Project | undefined> {
  const [rec, parts, mark] = await db.transaction('r', [db.projects, db.parts, db.kv], () =>
    Promise.all([db.projects.get(id), db.parts.where('projectId').equals(id).toArray(), db.kv.get(syncKey(id))]),
  )
  if (!rec) return undefined
  const p = { ...rec } as unknown as Record<string, unknown>
  let legacy: Record<string, unknown> | null = null
  const layers: Record<string, unknown> = {}
  for (const part of parts) {
    if (part.key === 'collected') legacy = (part.value as Record<string, unknown> | null) ?? {}
    else if (part.key.startsWith(LAYER_PREFIX)) layers[part.key.slice(LAYER_PREFIX.length)] = part.value
    else p[part.key] = part.value
  }
  // 갈래마다 쓴 것이 예전 한 칸보다 새것
  p.collected = { ...(legacy ?? {}), ...layers }
  const out = p as unknown as Project
  const sync = mark?.value as Sync | undefined
  saved.set(id, { base: { ...out }, layers: new Set(Object.keys(layers)), legacy: legacy !== null, rev: sync?.rev ?? null, stamps: sync?.stamps ?? {} })
  return out
}

/** 다른 창이 저장한 프로젝트 (트랜잭션 안에서). 바뀌지 않은 큰 갈래는 읽지 않고 이 창의 물건을 그대로 씀 */
async function readTheirs(id: string, prev: Saved, sync: Sync): Promise<{ project: Project; layers: Set<string> } | null> {
  const rec = await db.projects.get(id)
  if (!rec) return null
  const collected: Record<string, unknown> = { ...prev.base.collected }
  const layers = new Set(prev.layers)
  let designs: unknown = prev.base.designs
  for (const key of new Set([...Object.keys(prev.stamps), ...Object.keys(sync.stamps)])) {
    if (prev.stamps[key] === sync.stamps[key]) continue
    const part = await db.parts.get(`${id}|${key}`)
    if (key === 'designs') designs = part?.value
    else {
      const k = key.slice(LAYER_PREFIX.length)
      if (part) {
        collected[k] = part.value
        layers.add(k)
      } else {
        delete collected[k]
        layers.delete(k)
      }
    }
  }
  const project = { ...rec, collected } as Project
  if (designs !== undefined) (project as unknown as Record<string, unknown>).designs = designs
  return { project, layers }
}

/**
 * 다른 창이 저장한 것을 이 창의 프로젝트에 합쳐 돌려줌 (저장은 하지 않음). 새로 가져올 것이 없으면 null.
 * @param current 합칠 때의 최신 프로젝트 (읽는 사이 더 고쳤을 수 있어 함수로 받음)
 */
export async function pullProject(id: string, current: () => Project | null): Promise<Project | null> {
  const prev = saved.get(id)
  if (!prev) return null
  const got = await db.transaction('r', [db.projects, db.parts, db.kv], async () => {
    const sync = (await db.kv.get(syncKey(id)))?.value as Sync | undefined
    if (!sync || sync.rev === prev.rev) return null
    const theirs = await readTheirs(id, prev, sync)
    return theirs && { ...theirs, sync }
  })
  const ours = current()
  // 읽는 사이 이 창이 저장했으면 거기서 이미 합침
  if (!got || !ours || ours.id !== id || saved.get(id) !== prev) return null
  saved.set(id, { base: got.project, layers: got.layers, legacy: false, rev: got.sync.rev, stamps: got.sync.stamps })
  const merged = mergeProject(prev.base, ours, got.project)
  return merged === ours ? null : merged
}

/**
 * 프로젝트를 저장한다. 그 사이 다른 창이 저장했으면 합쳐서 저장하고, 합친 것을 돌려준다(그대로면 넘긴 것과 같은 물건).
 * 다른 창에서 지운 프로젝트면 저장하지 않고 gone.
 * replace: 합치지 않고 넘긴 것으로 통째로 바꿈 (파일로 덮어쓰기)
 */
export async function putProject(project: Project, opts?: { replace?: boolean }): Promise<{ project: Project; gone?: boolean }> {
  const id = project.id
  const rev = newId()
  let gone = false
  let next: Saved | null = null
  await db.transaction('rw', [db.projects, db.parts, db.kv], async () => {
    const [mark, deleted] = await Promise.all([db.kv.get(syncKey(id)), db.kv.get(goneKey(id))])
    const sync = mark?.value as Sync | undefined
    // 앞선 저장이 끝난 뒤의 모습 (저장이 겹치면 이 창의 앞 저장을 남의 것으로 보지 않게 여기서 읽음)
    let prev = opts?.replace ? undefined : saved.get(id)
    if (prev && deleted) {
      gone = true
      return
    }
    // 맞춰 둔 표시까지 사라졌으면 브라우저가 저장소를 비운 것 — 바뀐 갈래만이 아니라 모두 다시 씀
    if (prev && !sync && (prev.rev || !(await db.projects.get(id)))) prev = undefined

    let out = project
    let base = prev?.base
    let layers = prev?.layers
    let legacy = prev?.legacy ?? false
    if (prev && sync && sync.rev !== prev.rev) {
      const theirs = await readTheirs(id, prev, sync)
      if (theirs) {
        out = mergeProject(prev.base, project, theirs.project)
        base = theirs.project
        layers = theirs.layers
        legacy = false
      }
    }
    // 저장소에 있는 갈래: 맞춰 둔 적이 없으면 저장소에서 읽어 봄 (내용은 모르므로 모두 다시 씀)
    if (!layers) {
      const keys = (await db.parts.where('projectId').equals(id).primaryKeys()) as string[]
      layers = new Set(keys.filter((k) => k.startsWith(`${id}|${LAYER_PREFIX}`)).map((k) => k.slice(`${id}|${LAYER_PREFIX}`.length)))
      legacy = keys.includes(`${id}|collected`)
    }

    const stamps = { ...sync?.stamps }
    const light: Record<string, unknown> = { ...(out as unknown as Record<string, unknown>) }
    for (const k of HEAVY) delete light[k]
    await db.projects.put(light as unknown as Project)
    if (!base || base.designs !== out.designs) {
      if (out.designs === undefined) await db.parts.delete(`${id}|designs`)
      else await db.parts.put({ id: `${id}|designs`, projectId: id, key: 'designs', value: out.designs })
      stamps.designs = rev
    }
    // 바뀐 갈래만 (큰 갈래도 하나씩 — 한 번에 원자료 전체를 복사하지 않음)
    const collected = out.collected ?? {}
    for (const [k, v] of Object.entries(collected)) {
      if (base && layers.has(k) && base.collected?.[k] === v) continue
      await db.parts.put({ id: `${id}|${LAYER_PREFIX}${k}`, projectId: id, key: `${LAYER_PREFIX}${k}`, value: v })
      stamps[`${LAYER_PREFIX}${k}`] = rev
    }
    for (const k of layers)
      if (!(k in collected)) {
        await db.parts.delete(`${id}|${LAYER_PREFIX}${k}`)
        stamps[`${LAYER_PREFIX}${k}`] = rev
      }
    if (legacy) await db.parts.delete(`${id}|collected`)
    await db.kv.put({ key: syncKey(id), value: { rev, stamps } satisfies Sync })
    if (deleted) await db.kv.delete(goneKey(id))
    next = { base: { ...out }, layers: new Set(Object.keys(collected)), legacy: false, rev, stamps }
  })
  if (gone || !next) return { project, gone }
  saved.set(id, next)
  tell({ type: 'saved', id })
  const out = (next as Saved).base
  return { project: sameTop(out, project) ? project : out }
}

/** 맨 윗 칸이 모두 같은 물건인지 (합쳐진 것이 없는지) */
function sameTop(a: Project, b: Project): boolean {
  const ra = a as unknown as Record<string, unknown>
  const rb = b as unknown as Record<string, unknown>
  const ka = Object.keys(ra)
  return ka.length === Object.keys(rb).length && ka.every((k) => ra[k] === rb[k])
}

/**
 * '과거와 현재' 단계를 없앰 (2026-12-12 사용자 결정: 굳이 필요 없음) — 예전에 그 단계에서 올린 옛 항공사진과
 * 그려 둔 그림(past:…)을 지우고 프로젝트에서 그 칸을 뺌. 그 칸이 없으면 아무것도 안 함
 */
export async function dropRemovedPast(project: Project): Promise<Project> {
  const rec = project as unknown as Record<string, unknown> & { past?: { images?: { id?: string }[] } }
  if (!('past' in rec)) return project
  const ids = (rec.past?.images ?? []).map((i) => i.id).filter((x): x is string => typeof x === 'string' && x.length > 0)
  const { past, ...rest } = rec
  void past
  const clean = rest as unknown as Project
  await db.transaction('rw', [db.photos, db.panelImages], async () => {
    if (ids.length) await db.photos.bulkDelete(ids)
    await db.panelImages
      .where('projectId')
      .equals(project.id)
      .filter((r) => r.panelId.startsWith('past:'))
      .delete()
  })
  await putProject(clean)
  return clean
}

export async function deleteProject(id: string): Promise<void> {
  saved.delete(id)
  await db.transaction('rw', [db.projects, db.parts, db.photos, db.versions, db.panelImages, db.kv], async () => {
    await db.projects.delete(id)
    await db.parts.where('projectId').equals(id).delete()
    await db.photos.where('projectId').equals(id).delete()
    await db.versions.where('projectId').equals(id).delete()
    await db.panelImages.where('projectId').equals(id).delete()
    await db.kv.delete(syncKey(id))
    await db.kv.put({ key: goneKey(id), value: new Date().toISOString() })
  })
  tell({ type: 'deleted', id })
}

// ───────────────────────── 조사 버전 ─────────────────────────

/** 자동 버전은 프로젝트마다 이만큼만 남긴다 (직접 저장한 것은 다 남김) */
const AUTO_KEEP = 20

export async function listVersions(projectId: string): Promise<VersionRecord[]> {
  const all = await db.versions.where('projectId').equals(projectId).toArray()
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * 지금 해석을 버전으로 저장한다. 자동 저장은 바로 앞 버전과 해석이 같으면 건너뛴다(null).
 */
export async function saveVersion(project: Project, name: string, trigger: VersionTrigger): Promise<VersionRecord | null> {
  // 버전 요약 코드는 도형 라이브러리를 딸고 와서 쓸 때 불러옴 (첫 화면을 가볍게, 2026-12-12)
  const { sameSnap, snapshotOf } = await import('./versions')
  const snap = snapshotOf(project)
  const list = await listVersions(project.id)
  if (trigger !== 'manual' && list[0] && sameSnap(list[0].snap, snap)) return null
  const rec: VersionRecord = {
    id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    projectId: project.id,
    name: name.trim() || new Date().toLocaleString('ko-KR'),
    createdAt: new Date().toISOString(),
    trigger,
    snap,
  }
  await db.versions.put(rec)
  const autos = [rec, ...list].filter((v) => v.trigger !== 'manual')
  if (autos.length > AUTO_KEEP) await db.versions.bulkDelete(autos.slice(AUTO_KEEP).map((v) => v.id))
  return rec
}

export async function renameVersion(id: string, name: string): Promise<void> {
  await db.versions.update(id, { name })
}

export async function deleteVersion(id: string): Promise<void> {
  await db.versions.delete(id)
}

/** 프로젝트 파일 가져오기: 버전을 그 프로젝트에 넣는다 (같은 id는 덮어씀) */
export async function putVersions(records: VersionRecord[]): Promise<void> {
  if (records.length) await db.versions.bulkPut(records)
}

export async function putPhoto(photo: PhotoRecord): Promise<void> {
  await db.photos.put(photo)
}

export async function getPhoto(id: string): Promise<PhotoRecord | undefined> {
  return db.photos.get(id)
}

export async function getPhotos(ids: string[]): Promise<PhotoRecord[]> {
  const res = await db.photos.bulkGet(ids)
  return res.filter((p): p is PhotoRecord => !!p)
}

export async function deletePhotos(ids: string[]): Promise<void> {
  await db.photos.bulkDelete(ids)
}

/** 브라우저가 이 사이트에 허락한 저장공간과 사용량 (지원하지 않으면 null) */
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.()
    if (!e || e.usage === undefined || e.quota === undefined) return null
    return { usage: e.usage, quota: e.quota }
  } catch {
    return null
  }
}

// ───────────────────────── 올린 글꼴 (2026-11-21 묶음 D3) ─────────────────────────

export async function listFontRecords(): Promise<FontRecord[]> {
  try {
    return (await db.fonts.toArray()).sort((a, b) => a.family.localeCompare(b.family) || a.weight - b.weight)
  } catch {
    return []
  }
}

export async function putFont(rec: FontRecord): Promise<void> {
  await db.fonts.put(rec)
}

export async function deleteFont(id: string): Promise<void> {
  await db.fonts.delete(id)
}

// ───────────────────────── 그려 둔 도판 (2026-11-22) ─────────────────────────

export async function listPanelImages(projectId: string, mode: 'n' | 'p'): Promise<PanelImageRecord[]> {
  const all = await db.panelImages.where('projectId').equals(projectId).toArray()
  return all.filter((r) => r.mode === mode)
}

/**
 * 그려 둔 도판의 번호표만 (그림은 읽지 않음). 한 장씩 getPanelImage로 꺼냄 —
 * 반경 1.5km 프로젝트에서 55장(약 7천만 자)을 한꺼번에 꺼내면 화면이 0.9초 멈췄음 (2026-12-13)
 */
export async function listPanelImageIds(projectId: string, mode: 'n' | 'p'): Promise<string[]> {
  const ids = (await db.panelImages.where('projectId').equals(projectId).primaryKeys()) as string[]
  return ids.filter((id) => id.startsWith(`${projectId}|${mode}|`))
}

export async function getPanelImage(id: string): Promise<PanelImageRecord | undefined> {
  return db.panelImages.get(id)
}

export async function putPanelImage(rec: PanelImageRecord): Promise<void> {
  await db.panelImages.put(rec)
}

// ───────────────────────── 이 브라우저 설정값 (2026-11-22) ─────────────────────────

export async function getKv<T>(key: string): Promise<T | undefined> {
  try {
    return (await db.kv.get(key))?.value as T | undefined
  } catch {
    return undefined
  }
}

export async function putKv(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value })
}

export async function deleteKv(key: string): Promise<void> {
  await db.kv.delete(key)
}
