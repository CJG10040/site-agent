// 깃허브 저장소 비밀 값으로 배포 때 암호로 잠가 실은 인증키(keys.sealed.json)를 사이트에서 푸는 곳.
// 잠그는 쪽: tools/keys/seal_keys.mjs (PBKDF2-SHA256 → AES-GCM 256). 파일이 없으면 예전처럼 손으로 넣기.
// 푼 키는 설정 화면의 '저장'과 똑같이 이 브라우저에만 저장된다.

export interface SealedKeys {
  vworldKey?: string
  vworldDomain?: string
  sgisKey?: string
  sgisSecret?: string
  dataGoKr?: string
  kakaoRest?: string
  itsKey?: string
}

interface SealedFile {
  v: number
  iter: number
  salt: string
  iv: string
  data: string
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** 사이트에 잠긴 키 파일이 있으면 그 내용, 없으면 null */
export async function fetchSealed(): Promise<SealedFile | null> {
  try {
    const r = await fetch('./keys.sealed.json', { cache: 'no-store' })
    if (!r.ok) return null
    const j = (await r.json()) as SealedFile
    return j && j.v === 1 && j.data ? j : null
  } catch {
    return null
  }
}

/** 암호가 틀리면 null */
export async function unseal(file: SealedFile, password: string): Promise<SealedKeys | null> {
  try {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
    const aes = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(file.salt), iterations: file.iter },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    )
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv) }, aes, fromB64(file.data))
    return JSON.parse(new TextDecoder().decode(plain)) as SealedKeys
  } catch {
    return null
  }
}
