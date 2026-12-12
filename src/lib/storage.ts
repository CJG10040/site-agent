// 브라우저 저장소 접근 도우미.
// 사생활 보호 모드나 저장소 차단 환경에서는 localStorage 접근 자체가 예외를 던질 수 있으므로 모두 감싼다.
// 미리보기 빌드(lib/previewMode)에서는 미리보기용 이름으로 읽고 써서 실제 사이트 설정을 건드리지 않는다 — 인증키만 Shared 쪽으로 같이 씀.

import { localKey } from './previewMode'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): boolean {
  try {
    if (value) window.localStorage.setItem(key, value)
    else window.localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

/** 이 브라우저의 설정 (미리보기 빌드는 따로) */
export function readSetting(key: string): string | null {
  return read(localKey(key))
}

export function writeSetting(key: string, value: string): boolean {
  return write(localKey(key), value)
}

/** 미리보기와 실제 사이트가 같이 쓰는 설정 — 인증키만 */
export function readSharedSetting(key: string): string | null {
  return read(key)
}

export function writeSharedSetting(key: string, value: string): boolean {
  return write(key, value)
}
