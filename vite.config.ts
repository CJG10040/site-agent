import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
// 개발 서버에서만: 세션마다 다른 번호(PORT), 원래 폴더의 원자료 읽기 (2026-12-12 작업 방식 3단계)
import { devPort, RAW_FOLDERS, rawDataDev } from './tools/dev/devServer.mjs'

/** 미리보기 빌드: 첫 화면 테마를 미리 넣는 index.html의 짧은 스크립트도 미리보기용 이름을 읽게 (lib/previewMode) */
function previewHtml(previewPr: string): Plugin {
  return {
    name: 'site-agent-preview-html',
    transformIndexHtml(html) {
      if (!previewPr) return html
      const from = "localStorage.getItem('site-agent:theme')"
      if (!html.includes(from)) throw new Error(`index.html에 ${from} 가 없어 미리보기용 테마 이름으로 바꾸지 못함`)
      return html.replace(from, "localStorage.getItem('site-agent-preview:theme')")
    },
  }
}

// base './' : GitHub Pages 하위 경로(/site-agent/, 미리보기는 /site-agent/preview/)에서도 자원 경로가 깨지지 않도록 상대 경로로 빌드
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  // 미리보기 빌드 (deploy.yml이 넣음) — 없으면 보통 빌드
  const previewPr = (env.VITE_PREVIEW_PR ?? '').trim()

  return {
    plugins: [react(), previewHtml(previewPr), rawDataDev()],
    base: './',
    define: {
      'import.meta.env.VITE_PREVIEW_PR': JSON.stringify(previewPr),
      'import.meta.env.VITE_PREVIEW_SHA': JSON.stringify((env.VITE_PREVIEW_SHA ?? '').trim()),
      'import.meta.env.VITE_PREVIEW_PR_URL': JSON.stringify((env.VITE_PREVIEW_PR_URL ?? '').trim()),
    },
    server: {
      ...devPort(5173),
      // 원자료·세션 폴더는 지켜보지 않음 (수 GB · 다른 세션의 코드)
      watch: { ignored: [...RAW_FOLDERS.map((f) => `**/${f}/**`), '**/.claude/worktrees/**'] },
    },
    preview: devPort(4173),
    // 일꾼(Web Worker)을 ES 모듈로 묶음 — 라이노 .3dm 일꾼이 라이노 모듈(wasm)을 나중에 불러옴 (2026-11-17)
    worker: { format: 'es' },
    build: {
      chunkSizeWarningLimit: 1500,
      rolldownOptions: {
        output: {
          // 큰 지도·도형 라이브러리는 따로 묶어 앱 코드가 바뀌어도 브라우저 캐시를 다시 씀
          codeSplitting: {
            groups: [
              { name: 'vendor-ol', test: /node_modules[\\/](ol|rbush|quickselect|earcut|color-|pbf)/ },
              { name: 'vendor-geo', test: /node_modules[\\/](@turf|polyclip-ts|proj4|d3-|delaunator|robust-predicates|splaytree|bignumber)/ },
              { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            ],
          },
        },
      },
    },
  }
})
