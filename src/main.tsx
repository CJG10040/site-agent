import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { PREVIEW_PR } from './lib/previewMode'
import './styles.css'

// 미리보기 빌드는 탭 이름에도 표시 (실제 사이트 탭과 헷갈리지 않게)
if (PREVIEW_PR) document.title = `[PR #${PREVIEW_PR} 미리보기] ${document.title}`

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
