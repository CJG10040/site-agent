import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import BackupBanner from './components/BackupBanner'
import Stepper from './components/Stepper'
import PreviewBanner from './components/PreviewBanner'
import ScreenErrorBoundary from './components/ScreenErrorBoundary'
import UpdateBanner from './components/UpdateBanner'
import { askKeepStorage, backupState } from './lib/backup'
import { useHashRoute } from './lib/hashRoute'
import { THEME_LABEL, useTheme } from './lib/theme'
import { downloadBlob, nowIso } from './model/project'
import { exportProjectFile } from './model/transfer'
import type { StepId } from './model/types'
import { useProject, type SaveState } from './model/useProject'
import BriefStep from './screens/BriefStep'
import Home from './screens/Home'
import VersionSave from './components/VersionSave'
import { loadKeys, saveKeys, type ApiKeys } from './sources/keys'
import { loadConfig, saveConfig, type BaseMap, type VWorldConfig } from './sources/vworldConfig'

// 단계 화면은 들어갈 때 불러옴 (2026-12-12 최적화: 첫 화면에 받는 코드가 2.2MB였음 — 지도·도판·법규 코드까지 한꺼번에).
// 첫 화면을 띄운 뒤 쉬는 틈에 나머지 화면도 미리 받아 두어 단계를 옮길 때 기다리지 않게 함.
const screens = {
  question: () => import('./screens/QuestionStep'),
  site: () => import('./screens/SiteStep'),
  data: () => import('./screens/DataStep'),
  facts: () => import('./screens/FactsStep'),
  diagrams: () => import('./screens/DiagramStep'),
  observe: () => import('./screens/ObserveStep'),
  interpret: () => import('./screens/InterpretStep'),
  report: () => import('./screens/ReportStep'),
  model: () => import('./screens/ModelStep'),
  law: () => import('./screens/LawStep'),
  settings: () => import('./components/SettingsDialog'),
  diagnostics: () => import('./components/DiagnosticsPanel'),
}

/** 미리 받기(쉬는 틈) 목록 — 받으면 그 화면이 '받아 둔 화면'이 됨 */
const preloads: (() => Promise<unknown>)[] = []

/**
 * 받아 둔 화면은 바로 그리고, 아직이면 받는 동안 '불러오는 중'.
 * (React.lazy만 쓰면 받아 둔 화면도 한 번 '불러오는 중'을 거쳐 약 0.16초 늦게 보였음 — 2026-12-12 잼)
 * 한 번 그리기 시작한 화면은 끝까지 같은 방식으로 그려 중간에 새로 그려지며 입력이 사라지지 않게 함.
 */
function lazyScreen<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  let ready: ComponentType<P> | null = null
  const get = () =>
    load().then((m) => {
      ready = m.default
      return m
    })
  const Lazy = lazy(get)
  preloads.push(get)
  return function Screen(props: P) {
    const [C] = useState<ComponentType<P> | null>(() => ready)
    return C ? <C {...props} /> : <Lazy {...props} />
  }
}

const QuestionStep = lazyScreen(screens.question)
const SiteStep = lazyScreen(screens.site)
const DataStep = lazyScreen(screens.data)
const FactsStep = lazyScreen(screens.facts)
const DiagramStep = lazyScreen(screens.diagrams)
const ObserveStep = lazyScreen(screens.observe)
const InterpretStep = lazyScreen(screens.interpret)
const ReportStep = lazyScreen(screens.report)
const ModelStep = lazyScreen(screens.model)
const LawStep = lazyScreen(screens.law)
const SettingsDialog = lazyScreen(screens.settings)
const DiagnosticsPanel = lazyScreen(screens.diagnostics)

/** 쉬는 틈에 나머지 화면 코드를 미리 받음 (한 번만) */
let prefetched = false
function prefetchScreens() {
  if (prefetched) return
  prefetched = true
  const idle = (cb: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 4000 }) : window.setTimeout(cb, 1500))
  const list = [...preloads]
  const next = () => {
    const f = list.shift()
    if (!f) return
    void f()
      .catch(() => undefined)
      .then(() => idle(next))
  }
  idle(next)
}

/** 화면 코드를 받는 동안: 자리만 잡아 두고 잠깐 뒤에야 글을 보임 (빠르면 아무것도 깜빡이지 않게) */
function ScreenLoading() {
  return (
    <div className="screen-loading" role="status" aria-live="polite">
      <span className="screen-loading-bar" aria-hidden="true" />
      <span className="screen-loading-text">화면을 불러오는 중…</span>
    </div>
  )
}

const SAVE_LABEL: Record<SaveState, string> = {
  idle: '',
  saving: '저장 중…',
  saved: '브라우저에 저장됨',
  synced: '다른 창과 맞춤',
  error: '저장 실패',
}

export default function App() {
  const [route, navigate] = useHashRoute()
  const [config, setConfig] = useState<VWorldConfig>(() => loadConfig())
  const [keys, setKeys] = useState<ApiKeys>(() => loadKeys())
  const [settingsOpen, setSettingsOpen] = useState(() => !loadConfig().key)
  const [diagOpen, setDiagOpen] = useState(false)
  const [storageBlocked, setStorageBlocked] = useState(false)
  const [baseMap, setBaseMap] = useState<BaseMap>('Base')
  const [theme, cycleTheme] = useTheme()
  // 내 PC 자료 폴더 (묶음 H2): 허락이 살아 있으면 열 때 알아서 훑음
  useEffect(() => {
    // 내 PC 자료 폴더 코드는 지형 계산까지 딸려 와 무거워서 첫 화면 뒤에 불러옴
    void import('./lib/localData').then((m) => m.initLocalData())
    prefetchScreens()
  }, [])
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor

  const projectId = route.name === 'project' ? route.id : null
  const { project, loadError, saveState, update } = useProject(projectId)
  // ⑥·⑨·⑩·⑪이 쓰는 도판 자료를 쉬는 틈에 미리 (2026-12-13 — 처음 들어갈 때 0.2~0.9초 멈췄음). 코드는 첫 화면 뒤에 받음
  useEffect(() => {
    if (project) void import('./lib/warmup').then((m) => m.warmProject(project))
  }, [project])

  // 저장 공간이 모자랄 때 브라우저가 프로젝트를 스스로 지우지 않게 부탁 (2026-12-23)
  const opened = !!project
  useEffect(() => {
    if (opened) void askKeepStorage()
  }, [opened])

  const go = useCallback(
    (step: StepId) => {
      if (projectId) navigate({ name: 'project', id: projectId, step })
    },
    [navigate, projectId],
  )

  const handleSave = (next: VWorldConfig, nextKeys: ApiKeys) => {
    const ok1 = saveConfig(next)
    const ok2 = saveKeys(nextKeys)
    setStorageBlocked(!(ok1 && ok2))
    setConfig({ key: next.key.trim(), domain: next.domain.trim() })
    setKeys({ sgisKey: nextKeys.sgisKey.trim(), sgisSecret: nextKeys.sgisSecret.trim(), dataGoKr: nextKeys.dataGoKr.trim(), kakaoRest: nextKeys.kakaoRest.trim(), itsKey: nextKeys.itsKey.trim() })
    setSettingsOpen(false)
  }
  const closeSettings = useCallback(() => setSettingsOpen(false), [])

  const [exporting, setExporting] = useState(false)
  const doExport = async () => {
    if (!project || exporting) return
    setExporting(true)
    try {
      const { filename, blob } = await exportProjectFile(project)
      downloadBlob(filename, blob)
      update((d) => {
        d.lastExportedAt = nowIso()
      })
    } catch (e) {
      window.alert(`내보내지 못했습니다: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  const step = route.name === 'project' ? route.step : 'brief'

  return (
    <div className="app">
      <PreviewBanner />
      <UpdateBanner />
      <header className="topbar">
        <button type="button" className="brand" onClick={() => navigate({ name: 'home' })} aria-label="프로젝트 목록으로">
          {/* 표지: 필지 경계선 하나와 대지 중심점 하나 */}
          <svg className="brand-mark" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3.5 6.5 12.5 2.8 17 12.2 7.6 17.2Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <circle className="site-dot" cx="10" cy="10" r="2.2" />
          </svg>
          <h1>대지해석 에이전트</h1>
        </button>
        {project && (
          <>
            <span className="crumb" aria-hidden="true">
              /
            </span>
            <span className="project-title">{project.brief.projectName || '이름 없는 프로젝트'}</span>
            <span className={`save-state ${saveState}`}>{SAVE_LABEL[saveState]}</span>
          </>
        )}
        <span className="spacer" />
        <div className="topbar-actions">
          {project && <VersionSave project={project} />}
          {project && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => void doExport()}
              disabled={exporting}
              title="프로젝트를 사진까지 파일 하나로 저장 (다른 기기로 옮기거나 백업)"
            >
              {exporting ? '내보내는 중…' : '내보내기'}
              {!project.lastExportedAt ? (
                <span className="dot-warn" aria-label="내보낸 적 없음" />
              ) : (
                backupState(project).due && <span className="dot-warn" aria-label="내보낸 뒤 고친 것이 있음" />
              )}
            </button>
          )}
          {project && <span className="topbar-sep" aria-hidden="true" />}
          <button type="button" className="btn ghost" onClick={() => setDiagOpen(true)}>
            연결 진단
          </button>
          <button type="button" className="btn ghost" onClick={() => setSettingsOpen(true)}>
            설정
          </button>
          <button
            type="button"
            className="btn ghost icon-only"
            onClick={cycleTheme}
            title={`테마: ${THEME_LABEL[theme]} — 눌러서 바꾸기`}
            aria-label={`테마: ${THEME_LABEL[theme]}. 눌러서 바꾸기`}
          >
            <ThemeIcon aria-hidden="true" />
          </button>
        </div>
      </header>

      {project && <BackupBanner key={project.id} project={project} busy={exporting} onExport={() => void doExport()} />}

      {storageBlocked && (
        <div className="banner">이 브라우저에서는 설정 저장이 막혀 있어 새로고침하면 인증키가 사라집니다. (사생활 보호 모드 등)</div>
      )}

      {route.name === 'home' && <Home onOpen={(id) => navigate({ name: 'project', id, step: 'brief' })} />}

      {route.name === 'project' && (
        <>
          {loadError && (
            <div className="form-page">
              <p className="notice error">{loadError}</p>
              <button type="button" className="btn" onClick={() => navigate({ name: 'home' })}>
                목록으로
              </button>
            </div>
          )}
          {!loadError && !project && <p className="loading pad">불러오는 중…</p>}
          {project && (
            <div className="workspace">
              <Stepper project={project} current={step} onSelect={go} />
              <main className="workspace-main" key={step}>
                <ScreenErrorBoundary>
                <Suspense fallback={<ScreenLoading />}>
                {step === 'brief' && <BriefStep project={project} update={update} onNext={() => go('question')} />}
                {step === 'question' && <QuestionStep project={project} update={update} onNext={() => go('site')} />}
                {step === 'site' && (
                  <SiteStep
                    project={project}
                    update={update}
                    config={config}
                    baseMap={baseMap}
                    onBaseMap={setBaseMap}
                    onNext={() => go('data')}
                  />
                )}
                {step === 'data' && (
                  <DataStep
                    project={project}
                    update={update}
                    config={config}
                    keys={keys}
                    baseMap={baseMap}
                    onBaseMap={setBaseMap}
                    onGoSite={() => go('site')}
                    onGoQuestion={() => go('question')}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onNext={() => go('facts')}
                  />
                )}
                {step === 'facts' && <FactsStep project={project} update={update} onGoData={() => go('data')} />}
                {step === 'diagrams' && (
                  <DiagramStep project={project} update={update} config={config} keys={keys} onGoData={() => go('data')} onGoModel={() => go('model')} onNext={() => go('observe')} />
                )}
                {step === 'observe' && (
                  <ObserveStep project={project} update={update} config={config} baseMap={baseMap} onBaseMap={setBaseMap} onGoFacts={() => go('facts')} />
                )}
                {step === 'interpret' && <InterpretStep project={project} update={update} config={config} />}
                {step === 'report' && <ReportStep project={project} update={update} config={config} />}
                {step === 'model' && <ModelStep project={project} update={update} config={config} keys={keys} onGoData={() => go('data')} onGoSite={() => go('site')} />}
                {step === 'law' && <LawStep project={project} update={update} onGoData={() => go('data')} onGoDiagrams={() => go('diagrams')} />}
                </Suspense>
                </ScreenErrorBoundary>
              </main>
            </div>
          )}
        </>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog initial={config} initialKeys={keys} onSave={handleSave} onClose={closeSettings} />
        </Suspense>
      )}
      {diagOpen && (
        <div className="dialog-backdrop" onClick={() => setDiagOpen(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-label="연결 진단" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-title-row">
              <h2>연결 진단</h2>
              <button type="button" className="btn ghost small" onClick={() => setDiagOpen(false)}>
                닫기
              </button>
            </div>
            <Suspense fallback={<ScreenLoading />}>
              <DiagnosticsPanel config={config} keys={keys} />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  )
}
