// 시험용 가짜 프로젝트 — 이름·주소·관찰 모두 지어낸 것 (실제 프로젝트·유스퀘어 자료 아님).
import type { PhotoRecord } from '../../src/model/db'
import { createProject } from '../../src/model/project'
import type { Card, Project } from '../../src/model/types'

export function fakeProject(name = '[시험] 옮기기'): Project {
  const p = createProject()
  p.brief.projectName = name
  p.site.radiusM = 300
  p.collected = {
    LT_C_BLDGINFO: {
      dataset_id: 'LT_C_BLDGINFO',
      retrieved_at: '2026-12-01T00:00:00Z',
      features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [126.9, 35.15] }, properties: { bld_nm: '가짜 건물', grnd_flr: 3 } }],
    },
  }
  p.cards = [observation('O-01', 'uid-1', ['ph-1'], '2026-12-01T09:00:00Z', '골목이 좁고 그늘짐')]
  // 앱이 카드를 만들 때 올리는 번호 세기 (makeCard)
  p.counters = { O: 1 }
  return p
}

export function observation(id: string, uid: string, photoIds: string[], at: string, text: string): Card {
  return {
    id,
    uid,
    type: 'OBSERVATION',
    topic: '현장',
    text,
    related_source_ids: [],
    related_card_ids: [],
    origin: 'user',
    confidence: 'medium',
    human_validation_required: false,
    status: 'confirmed',
    user_note: '',
    auto_key: null,
    edited: false,
    created_at: at,
    updated_at: at,
    history: [],
    observation: {
      photoIds,
      location: null,
      relative: null,
      observedAt: null,
      timeSource: null,
      senses: [],
      actors: [],
      actions: [],
      feeling: '',
      weather: '',
      discovery: false,
      links: [{ cardId: 'F-01', relation: 'match' }],
    },
  }
}

/** 작은 가짜 사진 (JPEG가 아니어도 됨 — 바이트가 그대로 오가는지만 봄) */
export function fakePhoto(id: string, projectId: string, bytes: number[]): PhotoRecord {
  return {
    id,
    projectId,
    blob: new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }),
    thumb: new Blob([new Uint8Array(bytes.slice(0, 2))], { type: 'image/jpeg' }),
    width: 4,
    height: 3,
    takenAt: '2026-12-01T09:00',
    lon: 126.9,
    lat: 35.15,
    originalName: `${id}.jpg`,
    createdAt: '2026-12-01T09:00:00Z',
  }
}

export async function bytesOf(b: Blob): Promise<number[]> {
  return Array.from(new Uint8Array(await b.arrayBuffer()))
}
