// ⑥ 도판 일꾼(panel.worker.ts) — 화면 쪽 (2026-12-12 화면 멈춤 줄이기).
// '도판 생성' 한 번 동안 일꾼 하나를 열어 두고 도판을 하나씩 보냄. 큰 자료(도판 자료·지형 분석·설계안 자료)는 처음 한 번만 넘김.
// 일꾼에서 난 오류는 그대로 알림 — 화면에서 몰래 다시 그리지 않음. 멈추기 = close().

import { JobCancelled } from '../lib/jobCancel'
import type { TerrainAnalysis } from '../lib/terrainSite'
import type { DiagramData } from './data'
import { ENVELOPE_ID } from './panelsEnvelope'
import type { PanelDef } from './panels'
import type { PanelJob, PanelReply, Ref } from './panelWork'
import { fillRasters } from './rasterPng'
import type { RenderedPanel, RenderExtra } from './render'
import type { DiagramSettings } from '../model/types'
import { workerLoadFailed } from '../lib/siteVersion'

/**
 * 일꾼이 아니라 화면에서 그리는 도판 (일부러 — 오류 대체가 아님):
 * 항공사진(브이월드 타일을 이미지로 받아 그림판에 붙임)과 건축 가능 영역(조례 표를 사이트 주소 기준으로 받음).
 * 겹쳐 보기·분해도·종합 다이어그램이 이 도판을 바탕으로 쓰면 그것도 화면에서.
 */
const MAIN_ONLY = new Set(['aerial', ENVELOPE_ID])

export function drawsOnMain(id: string, uses: string[], synthBase: string | null | undefined): boolean {
  return MAIN_ONLY.has(id) || uses.some((u) => MAIN_ONLY.has(u)) || ((id === 'synth' || id === 'synthSite') && !!synthBase && MAIN_ONLY.has(synthBase))
}

const light = (d: DiagramData): DiagramData => ({ ...d, footprints: [] })

export class PanelWorker {
  private readonly w: Worker
  private readonly ids = new WeakMap<object, number>()
  private seq = 0
  private waiting: { resolve: (r: PanelReply) => void; reject: (e: Error) => void } | null = null
  private broken: Error | null = null
  private chain: Promise<unknown> = Promise.resolve()

  constructor() {
    this.w = new Worker(new URL('./panel.worker.ts', import.meta.url), { type: 'module' })
    this.w.onmessage = (ev: MessageEvent<PanelReply>) => {
      const w = this.waiting
      this.waiting = null
      w?.resolve(ev.data)
    }
    this.w.onmessageerror = () => this.fail(new Error('도판 일꾼이 보낸 그림을 읽지 못했습니다'))
    this.w.onerror = (ev) => {
      ev.preventDefault()
      this.fail(new Error(ev.message ? `도판 일꾼 오류: ${ev.message}` : workerLoadFailed('도판')))
    }
  }

  private fail(e: Error) {
    if (this.broken) return
    this.broken = e
    this.w.terminate()
    const w = this.waiting
    this.waiting = null
    w?.reject(e)
  }

  /** 큰 자료: 이 일꾼에 처음이면 값을 붙이고, 아니면 번호만 */
  private ref<T extends object>(o: T, send: T = o): Ref<T> {
    const id = this.ids.get(o)
    if (id !== undefined) return { id }
    const n = ++this.seq
    this.ids.set(o, n)
    return { id: n, value: send }
  }

  /** renderPanel과 같은 결과를 일꾼에서 (한 번에 하나씩) */
  render(def: PanelDef, data: DiagramData, settings: DiagramSettings, vworldKey: string, date: string, terrain: TerrainAnalysis | null, extra: RenderExtra = {}): Promise<RenderedPanel> {
    const run = async (): Promise<RenderedPanel> => {
      if (this.broken) throw this.broken
      const { scenarios, ...rest } = extra
      const job: PanelJob = {
        panelId: def.id,
        // 지형 거르기용 건물 도형은 화면에서만 씀 — 일꾼에는 보내지 않음
        data: this.ref(data, light(data)),
        settings,
        vworldKey,
        date,
        terrain: terrain ? this.ref(terrain) : null,
        extra: scenarios ? { ...rest, scenarios: scenarios.map((s) => ({ ...s, d: this.ref(s.d, light(s.d)) })) } : rest,
      }
      const reply = await new Promise<PanelReply>((resolve, reject) => {
        this.waiting = { resolve, reject }
        try {
          this.w.postMessage(job)
        } catch (e) {
          // 넘길 수 없는 값(함수 등)이 섞임 — 고쳐야 할 버그라 그대로 알림
          this.fail(new Error(`도판 자료를 일꾼에 넘기지 못했습니다: ${e instanceof Error ? e.message : String(e)}`))
        }
      })
      if (reply.type === 'error') throw new Error(`도판 일꾼에서 ${def.id}를 그리지 못함: ${reply.message}`)
      const { panel, rasters } = reply
      if (!rasters.length) return panel
      // 칸 그림 자리표 → PNG (화면의 그림판으로 — 예전과 같은 PNG)
      const fill = (s: string) => fillRasters(s, rasters)
      return { ...panel, svg: fill(panel.svg), out: { ...panel.out, layers: panel.out.layers.map((l) => ({ ...l, svg: fill(l.svg) })) } }
    }
    const p = this.chain.then(run, run)
    this.chain = p.catch(() => undefined)
    return p
  }

  /** 멈추기·다 그림: 일꾼을 닫음 (그리던 도판은 JobCancelled) */
  close() {
    this.fail(new JobCancelled())
  }
}
