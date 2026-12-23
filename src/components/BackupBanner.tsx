import { useState } from 'react'
import { backupHidden, backupState, hideBackup } from '../lib/backup'
import type { Project } from '../model/types'

interface Props {
  project: Project
  busy: boolean
  onExport: () => void
}

/** 고친 것이 있는데 며칠째 파일로 받지 않았으면 맨 위에 알리고, 누르면 바로 저장 (2026-12-23 사용자 결정) */
export default function BackupBanner({ project, busy, onExport }: Props) {
  const [hidden, setHidden] = useState(() => backupHidden(project.id))
  const b = backupState(project)
  if (hidden || !b.due) return null
  return (
    <div className="update-banner" role="status">
      <strong>{b.never ? '아직 파일로 저장해 둔 적이 없어요.' : `파일로 저장한 지 ${b.days}일 됐고, 그 뒤로 고친 것이 있어요.`}</strong>
      <span>프로젝트는 이 브라우저에만 있어서 방문 기록을 지우면 함께 사라져요.</span>
      <span className="banner-actions">
        <button type="button" className="btn primary small" onClick={onExport} disabled={busy}>
          {busy ? '저장하는 중…' : '지금 파일로 저장'}
        </button>
        <button
          type="button"
          className="btn ghost small"
          title="하루 동안 알리지 않음"
          onClick={() => {
            hideBackup(project.id)
            setHidden(true)
          }}
        >
          나중에
        </button>
      </span>
    </div>
  )
}
