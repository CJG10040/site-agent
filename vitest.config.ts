// 자동 시험 설정 (2026-12-12 작업 방식 2단계). 개발할 때만 쓰고 사이트 빌드(dist/)에는 들어가지 않는다.
// vite.config.ts 대신 이 파일을 읽으므로 사이트 빌드 설정(묶음 나누기 등)과 섞이지 않음.
import { defineConfig } from 'vitest/config'

// 라이노 모듈(wasm)을 시험에서도 불러오게 (2026-12-18, 3D 예상 파일 크기 시험): 사이트에선 '?url'이 배포 주소가 되지만
// 시험(Node)에선 그 주소로 파일을 못 읽어 디스크 경로를 줌
// (node:url 타입이 없어 주소에서 직접 — 윈도우는 '/C:/…' 앞 '/'를 뗌)
const RHINO_WASM = decodeURIComponent(new URL('./node_modules/rhino3dm/rhino3dm.wasm', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1')

export default defineConfig({
  plugins: [
    {
      name: 'rhino-wasm-path',
      enforce: 'pre',
      resolveId: (id) => (id === 'rhino3dm/rhino3dm.wasm?url' ? '\0rhino-wasm-path' : null),
      load: (id) => (id === '\0rhino-wasm-path' ? `export default ${JSON.stringify(RHINO_WASM)}` : null),
    },
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // 지형 계산 시험은 2m 격자를 여러 번 만들어 몇 초 걸림
    testTimeout: 60_000,
  },
})
