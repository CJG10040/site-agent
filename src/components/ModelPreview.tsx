// 15-A 작업대의 3D 미리보기: three.js를 이 컴포넌트가 처음 그려질 때만 불러온다 (앱 첫 화면 무게는 그대로).
// 렌더링 모델은 일꾼이 만든 장면 자료(spec)를 받아 놓기만 함 (2026-12-12 화면 멈춤 줄이기 — previewMesh.ts).
// 마우스 왼쪽 끌기 = 돌리기, 휠 = 확대, 오른쪽 끌기 = 옮기기 (휴대폰은 한 손가락·두 손가락).

import { useEffect, useRef, useState } from 'react'
import type { ContourPlan } from '../export/contour'
import type { PreviewSpec } from '../export/previewMesh'

interface Props {
  /** 렌더링 모델 (15-A) — 일꾼이 만든 장면 자료 */
  spec?: PreviewSpec
  /** 콘타 모형 (15-B) — 있으면 이것을 그림 */
  plan?: ContourPlan
  /** 바탕색 */
  paper?: string
  onReady?: (info: { triangles: number; ms: number }) => void
}

type View = 'sw' | 'top' | 'se' | 'n'

/** 물체 하나가 그래픽 카드에 올릴 꼭짓점 자료 크기 (바이트) */
function bytesOf(o: { children: unknown[] } & Partial<{ geometry: { attributes: Record<string, { array: ArrayLike<number> & { byteLength?: number } }> } }>): number {
  let n = 0
  if (o.geometry) for (const a of Object.values(o.geometry.attributes)) n += a.array.byteLength ?? 0
  return n
}

export default function ModelPreview({ spec, plan, paper = '#f5f5f4', onReady }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const setViewRef = useRef<((v: View) => void) | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [err, setErr] = useState('')
  // ⑪ 건축 가능 영역은 처음엔 숨김 (2026-11-22 사용자 요청: 미리보기에서 늘 보이면 거슬림) — 단추로 켜기
  const [showEnv, setShowEnv] = useState(false)
  const showEnvRef = useRef(false)
  showEnvRef.current = showEnv
  const envRef = useRef<{ set: (on: boolean) => void } | null>(null)
  const [hasEnv, setHasEnv] = useState(false)

  useEffect(() => {
    let alive = true
    let cleanup = () => {}
    setState('loading')
    void (async () => {
      try {
        const t0 = performance.now()
        const [THREE, { OrbitControls }, parts] = await Promise.all([
          import('three'),
          import('three/examples/jsm/controls/OrbitControls.js'),
          plan ? import('../export/contourScene').then((x) => x.buildContourPreview(plan)) : spec ? import('../export/previewMesh').then((x) => x.sceneFromSpec(spec)) : null,
        ])
        const el = ref.current
        if (!alive || !el || !parts) {
          parts?.dispose()
          return
        }
        const w = Math.max(200, el.clientWidth)
        const h = Math.max(200, el.clientHeight)
        const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
        renderer.setSize(w, h)
        el.appendChild(renderer.domElement)
        const scene = new THREE.Scene()
        scene.background = new THREE.Color(paper)
        const half = plan ? plan.half : (spec?.half ?? 100)
        const camera = new THREE.PerspectiveCamera(35, w / h, Math.max(0.5, half / 400), half * 30)
        camera.up.set(0, 0, 1)
        const controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = true
        controls.dampingFactor = 0.12
        controls.maxPolarAngle = Math.PI / 2 - 0.03
        controls.screenSpacePanning = true
        scene.add(parts.group)
        const envMeshes = parts.group.children.filter((o) => o.name === '법규_가능영역')
        for (const o of envMeshes) o.visible = showEnvRef.current
        setHasEnv(envMeshes.length > 0)
        scene.add(new THREE.HemisphereLight(0xffffff, 0xb8b0a0, 1.6))
        const sun = new THREE.DirectionalLight(0xffffff, 1.8)
        sun.position.set(-half, half * 0.8, half * 1.6)
        // 그림자 (2026-12-03): 고가·건물이 땅에 그림자를 드리워 높이가 읽히게 — 범위 전체를 한 장(4096칸)으로
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFSoftShadowMap
        sun.castShadow = true
        sun.shadow.mapSize.set(4096, 4096)
        const sc = sun.shadow.camera
        sc.left = -half * 1.25
        sc.right = half * 1.25
        sc.top = half * 1.25
        sc.bottom = -half * 1.25
        sc.near = 1
        sc.far = half * 6
        sun.shadow.bias = -0.0004
        sun.shadow.normalBias = 0.6
        scene.add(sun)
        scene.add(sun.target)
        const setView = (v: View) => {
          // 세로로 긴 창이면 가로 화각이 좁으니 더 멀리서
          const d = (half * 2.4) / Math.min(1, camera.aspect)
          controls.target.set(0, 0, 0)
          // 위에서: 정사각형 범위가 다 보이게 (세로 화각 35°)
          if (v === 'top') camera.position.set(0, -0.001, d * 1.35)
          else if (v === 'se') camera.position.set(d * 0.6, -d * 0.7, d * 0.55)
          else if (v === 'n') camera.position.set(0, d * 0.9, d * 0.5)
          else camera.position.set(-d * 0.6, -d * 0.7, d * 0.55)
          controls.update()
          dirty = true
        }
        setViewRef.current = setView
        // 개발 중 시험용: 카메라를 숫자로 맞춤 (배포본에는 없음)
        if (import.meta.env.DEV)
          (window as unknown as { __previewCam?: unknown }).__previewCam = (pos: [number, number, number], target: [number, number, number]) => {
            camera.position.set(...pos)
            controls.target.set(...target)
            controls.update()
            dirty = true
          }
        envRef.current = {
          set: (on) => {
            for (const o of envMeshes) o.visible = on
            dirty = true
          },
        }
        let dirty = true
        setView('sw')
        controls.addEventListener('change', () => (dirty = true))
        // 큰 장면은 그래픽 카드에 몇 프레임에 나눠 올림 (2026-12-12 화면 멈춤 줄이기 — 반경 1.5km 미리보기 약 300MB를
        // 첫 그림에 한꺼번에 올리면 화면이 0.2초 넘게 굳었음). 다 올릴 때까지 '불러오는 중'을 덮어 두고, 다 되면 한꺼번에 보임
        const reveal = parts.group.children.map((o) => ({ o, bytes: bytesOf(o) }))
        for (const r of reveal) r.o.visible = false
        let next = 0
        const ro = new ResizeObserver(() => {
          const ww = Math.max(200, el.clientWidth)
          const hh = Math.max(200, el.clientHeight)
          renderer.setSize(ww, hh)
          camera.aspect = ww / hh
          camera.updateProjectionMatrix()
          dirty = true
        })
        ro.observe(el)
        let raf = 0
        const tick = () => {
          if (next < reveal.length) {
            // 한 프레임에 약 48MB씩 (건물 면 하나가 더 크면 그것 하나만)
            let budget = 48e6
            while (next < reveal.length && (budget > 0 || reveal[next].bytes === 0)) {
              const r = reveal[next++]
              r.o.visible = envMeshes.includes(r.o) ? showEnvRef.current : true
              budget -= r.bytes
            }
            renderer.render(scene, camera)
            dirty = false
            if (next >= reveal.length && alive) {
              setState('ready')
              onReady?.({ triangles: parts.triangles, ms: Math.round(performance.now() - t0) })
            }
          } else if (controls.update() || dirty) {
            // 움직일 때만 다시 그림
            renderer.render(scene, camera)
            dirty = false
          }
          raf = requestAnimationFrame(tick)
        }
        tick()
        cleanup = () => {
          cancelAnimationFrame(raf)
          ro.disconnect()
          controls.dispose()
          parts.dispose()
          renderer.dispose()
          if (renderer.domElement.parentElement === el) el.removeChild(renderer.domElement)
        }
      } catch (e) {
        if (!alive) return
        setErr(e instanceof Error ? e.message : String(e))
        setState('error')
      }
    })()
    return () => {
      alive = false
      setViewRef.current = null
      envRef.current = null
      cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, plan, paper])

  return (
    <div className="model-preview-wrap">
      <div className="model-preview" ref={ref} aria-label="3D 미리보기 (끌어서 돌리기, 휠로 확대)" role="img" />
      {state === 'loading' && <p className="model-preview-note">3D 미리보기 불러오는 중…</p>}
      {state === 'error' && <p className="model-preview-note error">미리보기를 그리지 못했습니다: {err}</p>}
      {state === 'ready' && (
        <div className="model-preview-views" role="group" aria-label="보는 방향">
          {(
            [
              ['sw', '남서'],
              ['se', '남동'],
              ['n', '북쪽'],
              ['top', '위'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} type="button" className="btn small" onClick={() => setViewRef.current?.(v)}>
              {l}
            </button>
          ))}
          {hasEnv && (
            <button
              type="button"
              className={`btn small${showEnv ? ' primary' : ''}`}
              aria-pressed={showEnv}
              onClick={() => {
                const next = !showEnv
                setShowEnv(next)
                envRef.current?.set(next)
              }}
            >
              법규 가능 영역 {showEnv ? '숨기기' : '보기'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
