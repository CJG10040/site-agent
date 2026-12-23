// 미리보기 빌드 (2026-12-12 작업 방식 3단계).
// 열린 합치기 요청(PR)의 가지를 실제 사이트 아래 /preview/ 에 함께 올린다. 같은 주소(github.io)라 브라우저 저장소를 같이 쓰므로,
// 미리보기 빌드는 이름이 다른 저장소(IndexedDB·localStorage)를 쓴다 — 미리보기에서 무엇을 해도 실제 사이트의 프로젝트·설정은 그대로.
// 인증키만 같이 씀(lib/storage의 readSharedSetting). 자료 폴더 연결·모형 '내 기본값'·프로젝트는 실제 사이트 것을 읽기만 함(model/realSite).
// 배포 작업(.github/workflows/deploy.yml)이 VITE_PREVIEW_PR(PR 번호)을 넣어 빌드한다(vite.config.ts가 글자 그대로 박아 넣음).
// 보통 빌드·개발 서버·자동 시험에는 없음.

/** 미리보기 빌드면 PR 번호, 아니면 null */
// (vite.config.ts가 빌드 때 이 값을 글자로 박아 넣어, 보통 빌드에서는 미리보기 코드가 통째로 빠짐)
export const PREVIEW_PR: string | null = import.meta.env.VITE_PREVIEW_PR || null

/** 미리보기에 올린 커밋 (앞 7자리, 없으면 '') */
export const PREVIEW_SHA: string = (import.meta.env.VITE_PREVIEW_SHA || '').slice(0, 7)

/** 그 PR 주소 (없으면 '') */
export const PREVIEW_PR_URL: string = import.meta.env.VITE_PREVIEW_PR_URL || ''

/** 프로젝트 저장소(IndexedDB) 이름 */
export const DB_NAME = PREVIEW_PR ? 'site-agent-preview' : 'site-agent'

const PREFIX = 'site-agent:'
const PREVIEW_PREFIX = 'site-agent-preview:'

/** 이 빌드가 쓸 localStorage 이름 — 미리보기 빌드면 'site-agent:…' 를 'site-agent-preview:…' 로 */
export function localKey(key: string): string {
  return PREVIEW_PR && key.startsWith(PREFIX) ? PREVIEW_PREFIX + key.slice(PREFIX.length) : key
}
