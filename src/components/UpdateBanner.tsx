import { useEffect, useState } from 'react'
import { checkSiteUpdate, onSiteUpdated, siteUpdated } from '../lib/siteVersion'

/** 이만큼마다 한 번, 그리고 이 창으로 돌아올 때 새 판을 확인 */
const EVERY_MS = 10 * 60 * 1000

/**
 * 사이트가 새 판으로 바뀌면 맨 위에 '새로고침' 띠 (lib/siteVersion, 2026-12-12).
 * 배포 전에 열어 둔 화면은 지워진 예전 파일을 찾다가 '일꾼 파일을 불러오지 못했습니다'가 나므로 미리 알림.
 */
export default function UpdateBanner() {
  const [shown, setShown] = useState(siteUpdated)

  useEffect(() => {
    const off = onSiteUpdated(() => setShown(true))
    const check = () => {
      if (document.visibilityState === 'visible') void checkSiteUpdate()
    }
    const timer = window.setInterval(check, EVERY_MS)
    document.addEventListener('visibilitychange', check)
    // 화면 조각(단계 화면)을 못 받아 온 경우 — Vite가 알려 줌
    window.addEventListener('vite:preloadError', check)
    return () => {
      off()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('vite:preloadError', check)
    }
  }, [])

  if (!shown) return null
  return (
    <div className="update-banner" role="alert">
      <strong>사이트가 새 판으로 바뀌었어요.</strong>
      <span>이 화면은 예전 판이라 도판·모형 생성 같은 기능이 안 될 수 있어요. 작업한 내용은 저장돼 있어요.</span>
      <button type="button" className="btn small" onClick={() => window.location.reload()}>
        새로고침
      </button>
    </div>
  )
}
