// ⑦ 관찰·⑧ 해석·가설 카드: 기대는 사실 카드의 글이 바뀌었으면 표시만 (2026-12-19 사용자 결정 — 학생 글은 그대로)

import { changedDeps } from '../model/cards'
import type { Card, Project } from '../model/types'

interface Props {
  project: Pick<Project, 'cards'>
  card: Card
  /** '확인함' — 카드를 손본 때로 기록해 표시를 지움 */
  onAck: () => void
  onSelect?: (id: string) => void
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

export default function DepsChanged({ project, card, onAck, onSelect }: Props) {
  const list = changedDeps(project, card)
  if (!list.length) return null
  // .notice는 세로로 쌓는 틀이라 글은 한 덩어리(span)로
  return (
    <div className="notice small deps-changed" role="status">
      <span>
        기대는 카드가 바뀌었습니다 —{' '}
        {list.map((c, i) => (
          <span key={c.id}>
            {i > 0 && ', '}
            {onSelect ? (
              <button type="button" className="link-btn small" onClick={() => onSelect(c.id)}>
                {c.id}
              </button>
            ) : (
              c.id
            )}{' '}
            <span className="muted" title={`예전: ${c.history[c.history.length - 1].text}`}>
              지금 '{cut(c.text.replace(/\.$/, ''), 80)}'
            </span>
          </span>
        ))}
        {' '}— 이 카드의 글이 아직 맞는지 다시 보세요.
      </span>
      <button type="button" className="btn small" onClick={onAck}>
        확인함
      </button>
    </div>
  )
}
