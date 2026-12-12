import { Component, type ReactNode } from 'react'
import { checkSiteUpdate } from '../lib/siteVersion'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  updated: boolean
}

/**
 * 단계 화면을 그리다 오류가 나면 빈 화면 대신 알림 (2026-12-12).
 * 흔한 까닭: 배포 전에 열어 둔 창이 지워진 예전 화면 조각을 받으려 함 → 새로고침하면 됨.
 */
export default class ScreenErrorBoundary extends Component<Props, State> {
  state: State = { error: null, updated: false }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch() {
    void checkSiteUpdate().then((updated) => this.setState({ updated }))
  }

  render() {
    const { error, updated } = this.state
    if (!error) return this.props.children
    return (
      <div className="pad screen-error" role="alert">
        <h2>이 화면을 불러오지 못했어요</h2>
        <p>
          {updated
            ? '사이트가 새 판으로 바뀌어 이 창이 예전 파일을 찾지 못했어요. 새로고침하면 됩니다 — 작업한 내용은 저장돼 있어요.'
            : '새로고침해 보세요. 작업한 내용은 저장돼 있어요. 계속되면 아래 내용을 알려 주세요.'}
        </p>
        {!updated && <p className="muted small">{error.message}</p>}
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          새로고침
        </button>
      </div>
    )
  }
}
