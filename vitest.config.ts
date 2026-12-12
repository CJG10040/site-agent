// 자동 시험 설정 (2026-12-12 작업 방식 2단계). 개발할 때만 쓰고 사이트 빌드(dist/)에는 들어가지 않는다.
// vite.config.ts 대신 이 파일을 읽으므로 사이트 빌드 설정(묶음 나누기 등)과 섞이지 않음.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // 지형 계산 시험은 2m 격자를 여러 번 만들어 몇 초 걸림
    testTimeout: 60_000,
  },
})
