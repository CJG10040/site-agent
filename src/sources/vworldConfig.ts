// 브이월드 인증키 설정 (이 브라우저에만 저장). 첫 화면이 지도·도형 라이브러리 없이 뜨도록 sources/vworld에서 떼어 냄 (2026-12-12 최적화).

import { readSetting, writeSetting } from '../lib/storage'

const KEY_STORAGE = 'site-agent:vworld-key'
const DOMAIN_STORAGE = 'site-agent:vworld-domain'

export interface VWorldConfig {
  key: string
  /** 비워 두면 현재 접속 주소(origin)를 사용 */
  domain: string
}

export function loadConfig(): VWorldConfig {
  return {
    key: readSetting(KEY_STORAGE) ?? '',
    domain: readSetting(DOMAIN_STORAGE) ?? '',
  }
}

export function saveConfig(config: VWorldConfig): boolean {
  const a = writeSetting(KEY_STORAGE, config.key.trim())
  const b = writeSetting(DOMAIN_STORAGE, config.domain.trim())
  return a && b
}

export type BaseMap = 'Base' | 'Satellite' | 'white' | 'midnight'
