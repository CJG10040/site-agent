import { PREVIEW_PR, PREVIEW_PR_URL, PREVIEW_SHA } from '../lib/previewMode'

/** 미리보기 빌드에만 보이는 맨 위 띠 — 어느 합치기 요청(PR)인지, 저장은 따로라는 것 (lib/previewMode) */
export default function PreviewBanner() {
  if (!PREVIEW_PR) return null
  const label = `PR #${PREVIEW_PR} 미리보기`
  return (
    <div className="preview-banner" role="note">
      {PREVIEW_PR_URL ? (
        <a className="preview-banner-title" href={PREVIEW_PR_URL} target="_blank" rel="noreferrer">
          {label}
        </a>
      ) : (
        <strong className="preview-banner-title">{label}</strong>
      )}
      {PREVIEW_SHA && <span className="preview-banner-sha">{PREVIEW_SHA}</span>}
      <span className="preview-banner-note">여기서 만든 프로젝트·설정은 실제 사이트와 따로 저장돼요 (인증키는 같이 쓰고, 자료 폴더는 읽어 옴)</span>
      <a className="preview-banner-real" href="../">
        실제 사이트로
      </a>
    </div>
  )
}
