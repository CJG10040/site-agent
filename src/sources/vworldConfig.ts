// 브이월드 인증키 설정 (이 브라우저에만 저장, 미리보기와 실제 사이트가 같이 씀). 첫 화면이 지도·도형 라이브러리 없이 뜨도록 sources/vworld에서 떼어 냄 (2026-12-12 최적화).

import { readSharedSetting, writeSharedSetting } from '../lib/storage'

const KEY_STORAGE = 'site-agent:vworld-key'
const DOMAIN_STORAGE = 'site-agent:vworld-domain'

export interface VWorldConfig {
  key: string
  /** 비워 두면 현재 접속 주소(origin)를 사용 */
  domain: string
}

export function loadConfig(): VWorldConfig {
  return {
    key: readSharedSetting(KEY_STORAGE) ?? '',
    domain: readSharedSetting(DOMAIN_STORAGE) ?? '',
  }
}

export function saveConfig(config: VWorldConfig): boolean {
  const a = writeSharedSetting(KEY_STORAGE, config.key.trim())
  const b = writeSharedSetting(DOMAIN_STORAGE, config.domain.trim())
  return a && b
}

export type BaseMap = 'Base' | 'Satellite' | 'white' | 'midnight'
