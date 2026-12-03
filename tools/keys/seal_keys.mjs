// 깃허브 저장소 비밀 값(Repository secrets)에 넣은 인증키를 암호로 잠가 public/keys.sealed.json 으로 만든다.
// 배포(Actions) 때만 돌린다. 만든 파일은 사이트에 실리지만 잠긴 글자뿐이고, 사이트에서 같은 암호를 넣어야 풀린다.
// 잠금: PBKDF2-SHA256(60만 번)으로 암호에서 열쇠를 만들고 AES-GCM 256으로 잠금 — 브라우저 WebCrypto로 똑같이 풂.
// 암호(SITE_KEYS_PASSWORD)나 키가 하나도 없으면 파일을 만들지 않음(사이트는 예전처럼 손으로 넣기).

import { webcrypto as crypto } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const OUT = process.argv[2] ?? 'public/keys.sealed.json'
const ITER = 600000

// 저장소 비밀 값 이름 → 사이트 안 이름 (src/sources/sealedKeys.ts 의 SealedKeys 와 같게)
const NAMES = {
  VWORLD_KEY: 'vworldKey',
  VWORLD_DOMAIN: 'vworldDomain',
  SGIS_KEY: 'sgisKey',
  SGIS_SECRET: 'sgisSecret',
  DATAGOKR_KEY: 'dataGoKr',
  KAKAO_REST_KEY: 'kakaoRest',
  ITS_KEY: 'itsKey',
}

const password = process.env.SITE_KEYS_PASSWORD ?? ''
const keys = {}
for (const [env, name] of Object.entries(NAMES)) {
  const v = (process.env[env] ?? '').trim()
  if (v) keys[name] = v
}
const found = Object.keys(keys)

if (!password || !found.length) {
  rmSync(OUT, { force: true })
  console.log(`seal_keys: skipped (password ${password ? 'set' : 'missing'}, keys ${found.length})`)
  process.exit(0)
}
if (password.length < 10) console.log('seal_keys: warning - password shorter than 10 characters')

const b64 = (u8) => Buffer.from(u8).toString('base64')
const salt = crypto.getRandomValues(new Uint8Array(16))
const iv = crypto.getRandomValues(new Uint8Array(12))
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
const aes = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
  base,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt'],
)
const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, new TextEncoder().encode(JSON.stringify(keys))))

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, JSON.stringify({ v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) }))
console.log(`seal_keys: sealed ${found.length} keys (${found.join(', ')}) -> ${OUT}`)
