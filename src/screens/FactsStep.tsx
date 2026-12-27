import { useMemo, useState } from 'react'
import ResearchPanel from '../components/ResearchPanel'
import StepPage, { type SideView } from '../components/StepPage'
import { linksByFact } from '../model/observations'
import { isResearchCard } from '../model/research'
import { makeCard, nextNumber, nowIso } from '../model/project'
import { shortSourceName } from '../model/sourceName'
import type { Card, CardStatus, Project, SourceRecord } from '../model/types'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  onGoData: () => void
}

type Filter = 'draft' | 'confirmed' | 'rejected' | 'all'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'confirmed', label: '확인됨' },
  { id: 'rejected', label: '제외' },
  // 확인 전: 이전 버전에서 만든 검토 대기 카드 · 2026-11-18 하루 동안 '확인 전'으로 넣었던 정성 조사 카드
  { id: 'draft', label: '확인 전' },
]

const TYPE_LABEL: Record<string, string> = {
  FACT: '사실',
  UNKNOWN: '미확인',
  OBSERVATION: '관찰',
  INTERPRETATION: '해석',
  TENSION: '긴장',
  OPPORTUNITY: '기회',
  QUESTION: '질문',
  HYPOTHESIS: '가설',
}

const CONFIDENCE_LABEL: Record<Card['confidence'], string> = { high: '신뢰 높음', medium: '신뢰 보통', low: '신뢰 낮음' }

const RELIABILITY_LABEL: Record<SourceRecord['reliability'], string> = {
  official: '공공기관 공개 자료',
  secondary: '민간 지도 서비스',
  computed: '프로그램 계산값',
  user: '사용자 입력 자료',
  web: '챗봇 웹 조사 — 출처를 열어 확인하세요',
}

function when(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('ko-KR') : '—'
}

function SourceDetail({ s }: { s: SourceRecord }) {
  return (
    <dl className="source-detail">
      <dt>출처</dt>
      <dd>
        {s.source_name} <span className="muted">({RELIABILITY_LABEL[s.reliability]})</span>
      </dd>
      <dt>자료</dt>
      <dd>
        {s.dataset_name} <span className="mono muted">{s.dataset_id}</span>
      </dd>
      <dt>수집</dt>
      <dd>{when(s.retrieved_at)}</dd>
      <dt>갱신일</dt>
      <dd>{s.update_date ?? '제공되지 않음'}</dd>
      <dt>범위</dt>
      <dd>
        {s.spatial_scale}
        {s.feature_count !== null ? ` · ${s.feature_count.toLocaleString('ko-KR')}건` : ''}
      </dd>
      <dt>좌표계</dt>
      <dd>{s.coordinate_system}</dd>
      <dt>한계</dt>
      <dd>{s.limitations || '—'}</dd>
      {s.license && s.license !== '—' && (
        <>
          <dt>이용 조건</dt>
          <dd>{s.license}</dd>
        </>
      )}
      {s.original_url && (
        <>
          <dt>원본 요청</dt>
          <dd className="mono small">
            {/^https?:\/\//.test(s.original_url) ? (
              <a href={s.original_url} target="_blank" rel="noreferrer noopener" title={s.original_url}>
                {s.original_url.length > 90 ? `${s.original_url.slice(0, 90)}…` : s.original_url}
              </a>
            ) : (
              s.original_url
            )}
            <span className="muted"> (인증키 제외)</span>
          </dd>
        </>
      )}
      {s.error && (
        <>
          <dt>오류</dt>
          <dd>{s.error}</dd>
        </>
      )}
    </dl>
  )
}

function FactCard({
  card,
  sources,
  observed,
  onStatus,
  onEdit,
  onNote,
}: {
  card: Card
  sources: Map<string, SourceRecord>
  observed: { obsId: string; relation: 'match' | 'differ' }[]
  onStatus: (status: CardStatus) => void
  onEdit: (text: string) => void
  onNote: (note: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(card.text)
  const [openSource, setOpenSource] = useState<string | null>(null)
  const [noteOpen, setNoteOpen] = useState(!!card.user_note)
  const isUnknown = card.type === 'UNKNOWN'

  return (
    <article className={`card card-${card.type.toLowerCase()} status-${card.status}`}>
      <header className="card-head">
        <span className="card-id">{card.id}</span>
        <span className={`type-badge type-${card.type.toLowerCase()}`}>{TYPE_LABEL[card.type]}</span>
        {card.origin === 'user' && <span className="badge">직접 입력</span>}
        {card.edited && <span className="badge">수정함</span>}
        {card.human_validation_required && <span className="badge warn">사람 확인 필요</span>}
        <span className="spacer" />
        <span className="muted small">{CONFIDENCE_LABEL[card.confidence]}</span>
      </header>

      {editing ? (
        <div className="card-edit">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label={`${card.id} 문장 수정`} />
          <div className="row">
            <button
              type="button"
              className="btn primary small"
              onClick={() => {
                if (text.trim() && text !== card.text) onEdit(text.trim())
                setEditing(false)
              }}
            >
              저장
            </button>
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                setText(card.text)
                setEditing(false)
              }}
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <p className="card-text">{card.text}</p>
      )}
      {isResearchCard(card) && (
        <p className="muted small">
          {card.fields?.['스케일']}
          {card.fields?.['지역'] ? ` (${card.fields['지역']})` : ''}
          {card.fields?.['시점'] ? ` · ${card.fields['시점']}` : ''}
          {card.fields?.['출처'] ? ` · ${card.fields['출처']}` : ''}
          {card.fields?.['주소'] && /^https?:\/\//.test(card.fields['주소']) ? (
            <>
              {' · '}
              <a href={card.fields['주소']} target="_blank" rel="noreferrer noopener">
                출처 열기
              </a>
            </>
          ) : (
            ' · 주소 없음'
          )}
        </p>
      )}

      {card.related_source_ids.length > 0 && (
        <div className="source-chips">
          {card.related_source_ids.map((id) => {
            const s = sources.get(id)
            return (
              <button
                key={id}
                type="button"
                className={`source-chip${openSource === id ? ' on' : ''}`}
                aria-expanded={openSource === id}
                title={s?.dataset_name}
                onClick={() => setOpenSource(openSource === id ? null : id)}
              >
                <span>
                  {id} {s ? shortSourceName(s.dataset_name) : '(출처 없음)'}
                </span>
              </button>
            )
          })}
        </div>
      )}
      {openSource && sources.get(openSource) && <SourceDetail s={sources.get(openSource)!} />}

      {observed.length > 0 && (
        <p className="observed-line">
          현장 관찰:{' '}
          {observed.map((o, i) => (
            <span key={`${o.obsId}-${i}`} className={`rel-badge rel-${o.relation}`}>
              {o.obsId} {o.relation === 'differ' ? '다름' : '일치'}
            </span>
          ))}
        </p>
      )}

      {noteOpen && (
        <textarea
          className="card-note"
          rows={2}
          value={card.user_note}
          placeholder="메모: 왜 그렇게 판단했는지, 현장에서 확인할 것 등"
          onChange={(e) => onNote(e.target.value)}
          aria-label={`${card.id} 메모`}
        />
      )}

      <footer className="card-actions">
        {card.status === 'draft' && (
          <button type="button" className="btn small primary" onClick={() => onStatus('confirmed')}>
            {isUnknown ? '추가조사로 남기기' : '확인'}
          </button>
        )}
        {!editing && card.status !== 'rejected' && (
          <button type="button" className="btn small ghost" onClick={() => setEditing(true)}>
            수정
          </button>
        )}
        {!noteOpen && card.status !== 'rejected' && (
          <button type="button" className="btn small ghost" onClick={() => setNoteOpen(true)}>
            메모
          </button>
        )}
        <span className="spacer" />
        {card.status === 'rejected' && <span className="muted small">{isUnknown ? '해당 없음으로 뺐습니다' : '제외했습니다'}</span>}
        {card.status !== 'rejected' ? (
          <button type="button" className="btn small ghost danger" onClick={() => onStatus('rejected')}>
            {isUnknown ? '해당 없음' : '제외'}
          </button>
        ) : (
          <button type="button" className="btn small ghost" onClick={() => onStatus('confirmed')}>
            되돌리기
          </button>
        )}
      </footer>
    </article>
  )
}

function AddFactForm({ topics, onAdd }: { topics: string[]; onAdd: (v: NewFact) => void }) {
  const [done, setDone] = useState(false)
  const [v, setV] = useState<NewFact>({ text: '', topic: '', sourceName: '', url: '', date: '', limitations: '' })
  const set = (k: keyof NewFact, value: string) => {
    setDone(false)
    setV((x) => ({ ...x, [k]: value }))
  }
  const valid = v.text.trim() && v.sourceName.trim()

  return (
    <form
      className="add-fact"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        onAdd(v)
        setV({ text: '', topic: '', sourceName: '', url: '', date: '', limitations: '' })
        setDone(true)
      }}
    >
      <p className="help">문헌·통계·도면 등에서 확인한 사실을 넣습니다. 사실에는 반드시 출처를 남깁니다. 현장에서 본 것은 ⑦ 현장 관찰에 넣습니다.</p>
      <label className="field">
        <span className="label">사실 *</span>
        <textarea rows={2} value={v.text} onChange={(e) => set('text', e.target.value)} placeholder="예: 충장로 상점가는 1970~90년대 광주 최대의 상업가로였다." />
      </label>
      <div className="form-grid">
        <label className="field">
          <span className="label">주제</span>
          <input list="fact-topics" type="text" value={v.topic} onChange={(e) => set('topic', e.target.value)} placeholder="예: 역사" />
          <datalist id="fact-topics">
          {topics.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span className="label">출처 이름 *</span>
          <input type="text" value={v.sourceName} onChange={(e) => set('sourceName', e.target.value)} placeholder="예: 광주광역시 동구청, 『충장로 100년』" />
        </label>
        <label className="field">
          <span className="label">출처 링크</span>
          <input type="text" value={v.url} onChange={(e) => set('url', e.target.value)} placeholder="https://…" />
        </label>
        <label className="field">
          <span className="label">자료 기준일</span>
          <input type="text" value={v.date} onChange={(e) => set('date', e.target.value)} placeholder="예: 2024년 12월" />
        </label>
      </div>
      <label className="field">
        <span className="label">한계</span>
        <input type="text" value={v.limitations} onChange={(e) => set('limitations', e.target.value)} placeholder="예: 구술 자료로 연도가 정확하지 않을 수 있음" />
      </label>
      <div className="row">
        <button type="submit" className="btn primary" disabled={!valid}>
          추가
        </button>
        {!valid && <span className="muted small">사실과 출처 이름은 꼭 적습니다</span>}
      </div>
      {done && (
        <p className="notice ok" role="status">
          사실 카드로 추가했습니다.
        </p>
      )}
    </form>
  )
}

interface NewFact {
  text: string
  topic: string
  sourceName: string
  url: string
  date: string
  limitations: string
}

export default function FactsStep({ project, update, onGoData }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const sources = useMemo(() => new Map(project.sources.map((s) => [s.source_id, s])), [project.sources])
  const observedBy = useMemo(() => linksByFact(project), [project])

  const cards = project.cards.filter((c) => c.type === 'FACT' || c.type === 'UNKNOWN')
  // 확인 전 카드: 이전 버전의 검토 대기 카드 + 예전에 '확인 전'으로 넣은 정성 조사 카드 (2026-11-18부터 정성 조사는 처음부터 확인됨)
  const legacyDraft = cards.filter((c) => c.status === 'draft').length
  const researchDraft = cards.filter((c) => c.status === 'draft' && isResearchCard(c)).length
  const counts = {
    draft: cards.filter((c) => c.status === 'draft').length,
    confirmed: cards.filter((c) => c.status === 'confirmed').length,
    rejected: cards.filter((c) => c.status === 'rejected').length,
    all: cards.length,
  }
  const confirmedFacts = cards.filter((c) => c.type === 'FACT' && c.status === 'confirmed').length
  const rejectedFacts = cards.filter((c) => c.type === 'FACT' && c.status === 'rejected').length
  const unknownOpen = cards.filter((c) => c.type === 'UNKNOWN' && c.status !== 'rejected').length

  const shown = filter === 'all' ? cards : cards.filter((c) => c.status === filter)
  const topics = [...new Set(shown.map((c) => c.topic))]
  const allTopics = [...new Set(cards.map((c) => c.topic).filter(Boolean))]

  const patch = (id: string, fn: (c: Card) => void) =>
    update((d) => {
      const c = d.cards.find((x) => x.id === id)
      if (c) {
        fn(c)
        c.updated_at = nowIso()
      }
    })

  const addFact = (v: NewFact) =>
    update((d) => {
      const sid = nextNumber(d, 'S')
      d.sources.push({
        source_id: sid,
        source_name: '사용자 입력',
        dataset_name: v.sourceName.trim(),
        dataset_id: 'user',
        retrieved_at: nowIso(),
        update_date: v.date.trim() || null,
        geometry: '—',
        coordinate_system: '—',
        spatial_scale: '—',
        time_range: null,
        raw_ref: null,
        normalized_value: null,
        unit: null,
        license: '',
        limitations: v.limitations.trim(),
        original_url: v.url.trim(),
        reliability: 'user',
        feature_count: null,
        status: 'ok',
        error: null,
      })
      d.cards.push(
        makeCard(d, {
          type: 'FACT',
          topic: v.topic.trim() || '기타',
          text: v.text.trim(),
          related_source_ids: [sid],
          related_card_ids: [],
          origin: 'user',
          confidence: 'medium',
          human_validation_required: false,
          status: 'confirmed',
          user_note: '',
          auto_key: null,
        }),
      )
    })

  const researchN = cards.filter((c) => isResearchCard(c) && c.status !== 'rejected').length
  const views: SideView[] = [
    {
      id: 'research',
      label: '정성 조사',
      title: '정성 조사 (챗봇)',
      badge: researchN ? `카드 ${researchN}` : null,
      tip: '통계에 없는 이슈·역사·지역 문화를 챗봇에게 조사시켜 카드로 넣기',
      body: () => <ResearchPanel project={project} update={update} onImported={() => setFilter('all')} />,
    },
    {
      id: 'add',
      label: '직접 추가',
      title: '사실 직접 추가',
      tip: '문헌·통계·도면에서 확인한 사실을 출처와 함께 넣기',
      body: () => (
        <AddFactForm
          topics={allTopics}
          onAdd={(v) => {
            addFact(v)
            setFilter('all')
          }}
        />
      ),
    },
  ]

  return (
    <StepPage
      num="05 사실 카드"
      title="데이터에서 나온 사실을 확인하기"
      className="facts-step"
      help={
        <>
          <p>
            프로그램이 만든 문장은 <strong>처음부터 확인됨</strong>으로 들어옵니다. 출처를 열어 보면서 틀리거나 중요하지 않은 것은 <strong>제외</strong>, 표현이 어색하면 <strong>수정</strong>하세요.
          </p>
          <p>제외하지 않은 사실이 다음 단계(해석·가설)의 근거로 쓰입니다. 확인된 사실은 5개 이상을 목표로 합니다.</p>
          <p>
            <strong>사람 확인 필요</strong> 표시가 붙은 카드는 특히 출처를 확인하세요. <strong>미확인</strong>은 자료로 알 수 없어 추가로 조사할 것입니다.
          </p>
          <p>
            통계에 없는 이슈·역사는 <strong>정성 조사</strong>에서 챗봇에게 물어 넣고, 문헌에서 찾은 것은 <strong>직접 추가</strong>합니다.
          </p>
        </>
      }
      bar={
        cards.length > 0 && (
          <div className="fact-bar">
            <div className="segmented" role="tablist" aria-label="카드 상태">
              {FILTERS.filter((f) => f.id !== 'draft' || counts.draft > 0).map((f) => (
                <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>
                  {f.label} <span className="count">{counts[f.id]}</span>
                </button>
              ))}
            </div>
            <span className="fact-counts">
              확인된 사실 <strong className={confirmedFacts >= 5 ? 'done' : ''}>{confirmedFacts}</strong>
              {confirmedFacts < 5 && <span className="muted"> / 5개 이상</span>} · 제외 <strong>{rejectedFacts}</strong> · 더 조사할 것 <strong>{unknownOpen}</strong>
            </span>
          </div>
        )
      }
      views={views}
    >
      {cards.length === 0 ? (
        <div className="notice">
          <p>아직 사실 카드가 없습니다. 공간정보를 수집하면 사실 카드가 만들어집니다.</p>
          <button type="button" className="btn small" onClick={onGoData}>
            공간정보 수집하러 가기
          </button>
        </div>
      ) : (
        <>
          {legacyDraft > 0 && (
            <div className="notice">
              {researchDraft === legacyDraft ? `예전에 '확인 전'으로 넣은 정성 조사 카드가 ${legacyDraft}개 있습니다.` : `확인 전 카드가 ${legacyDraft}개 있습니다 (이전 버전의 검토 대기${researchDraft ? `·정성 조사 ${researchDraft}개` : ''}).`}{' '}
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  update((d) => {
                    const t = nowIso()
                    for (const c of d.cards) {
                      if ((c.type === 'FACT' || c.type === 'UNKNOWN') && c.status === 'draft') {
                        c.status = 'confirmed'
                        c.updated_at = t
                      }
                    }
                  })
                }
              >
                모두 확인으로 바꾸기
              </button>
            </div>
          )}
          {shown.length === 0 && <p className="empty">이 상태의 카드가 없습니다.</p>}

          <div className="topic-grid">
            {topics.map((t) => (
              <section key={t} className={`topic-group${shown.filter((c) => c.topic === t).length > 1 ? ' many' : ''}`}>
                <h3>{t}</h3>
                <div className="card-list">
                  {shown
                    .filter((c) => c.topic === t)
                    .map((c) => (
                      <FactCard
                        key={c.id}
                        card={c}
                        sources={sources}
                        observed={observedBy.get(c.id) ?? []}
                        onStatus={(status) => patch(c.id, (x) => void (x.status = status))}
                        onEdit={(text) =>
                          patch(c.id, (x) => {
                            x.history.push({ at: nowIso(), text: x.text })
                            x.text = text
                            x.edited = true
                          })
                        }
                        onNote={(note) => patch(c.id, (x) => void (x.user_note = note))}
                      />
                    ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </StepPage>
  )
}
