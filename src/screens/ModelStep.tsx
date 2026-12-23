// ⑩ 3D 모형 (2026-11-12 사용자 요청: 3D 모형 관련을 목차에서 따로). 렌더링 모델(실제 크기 .3dm·DXF)과 콘타 모형(15-B)을 만드는 작업대.
// 분석 단계(①~⑨)와 따로 '모형 만들기' 목차로 나눈다. 1:1,000 수치지도·정밀도로지도 올리기도 여기서 열 수 있다.
// 2026-12-22 화면 정리: 작업대가 화면의 주인공. 가끔 쓰는 설계안 올리기·필지 바닥 파일·자료(지붕·나무·수치지도)는 옆 판에, '파일에 든 것'은 단계 설명 안에.
// 해야 할 일(다시 올리기·환경 다시 계산·아직 수집 전)은 숨기지 않고 위 안내에.

import { useMemo, useState } from 'react'
import DesignSchemes from '../components/DesignSchemes'
import ModelWorkbench from '../components/ModelWorkbench'
import NgiiUpload, { type NgiiStatus } from '../components/NgiiUpload'
import EnvStaleNotice from '../components/EnvStaleNotice'
import ScenarioPicker from '../components/ScenarioPicker'
import RoofLookup from '../components/RoofLookup'
import StepPage, { OpenSide, SideGroup, type SideView } from '../components/StepPage'
import TreePanel from '../components/TreePanel'
import { diagramDataOf } from '../diagrams/dataCache'
import { projectDims } from '../export/modelDims'
import { collectedDate } from '../diagrams/render'
import { defaultHalfIn, halfRangeFor } from '../export/modelBuild'
import { DXF_LAYERS } from '../export/toDxf'
import { changedSources } from '../model/modelSettingsDiff'
import { nowIso } from '../model/project'
import { lawCtxOf } from '../law/envelopeData'
import type { Project } from '../model/types'
import { HD_READER_V } from '../sources/hdMap'
import { NGII_READER_V } from '../sources/ngiiMap'
import { regrantFolder, useLocalData } from '../lib/localData'
import { pickState, pickText } from '../model/sourcePick'
import type { ApiKeys } from '../sources/keys'
import type { VWorldConfig } from '../sources/vworld'

interface Props {
  project: Project
  update: (fn: (draft: Project) => void) => void
  config: VWorldConfig
  keys: ApiKeys
  onGoData: () => void
  onGoSite: () => void
}

export default function ModelStep({ project, update, config, keys, onGoData, onGoSite }: Props) {
  // 자료가 바뀔 때만 다시 (결론 고치기 같은 다른 변경에는 그대로)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const data = useMemo(() => diagramDataOf(project), [project.collected, project.site, project.edits?.hides, project.sourcePick, project.sourceAuto, project.trees, project.treeEdits, project.designs, project.scenario, project.edits?.adds])
  // 지붕 구조를 받으면 collected가 바뀌어 모형을 다시 만듦
  const halfRange = useMemo(() => (data ? halfRangeFor(data) : { min: 150, max: 150 }), [data])
  const meta = {
    title: project.brief.projectName || '대지',
    address: project.site.address?.road || project.site.address?.parcel || project.site.parcels[0]?.addr || '',
    collected: collectedDate(project),
  }
  const baseName = (project.brief.projectName || '대지').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30)
  const sheets = (project.collected['ngii:sheets']?.features ?? []).map((f) => f.properties)
  const n1000 = sheets.filter((p) => Number(p.scale) === 1000).length
  const n5000 = sheets.length - n1000
  const hdSections = [...new Set((project.collected['hd:files']?.features ?? []).flatMap((f) => (f.properties.sections as string[]) ?? []))]
  // 읽기 방식이 바뀐 뒤 다시 올리지 않은 파일 (원본 파일은 저장하지 않으므로 다시 올려야 새 항목이 들어감)
  const old1000 = sheets.some((p) => Number(p.scale) === 1000 && Number(p.v ?? 0) < NGII_READER_V)
  const oldHd = (project.collected['hd:files']?.features ?? []).some((f) => Number(f.properties.v ?? 0) < HD_READER_V)
  // ④ 항목별 자료 (두 축척이 겹칠 때)
  const ps = useMemo(() => pickState(project), [project])
  const mixed = ps.ctx.cover1000.length > 0 && ps.ctx.cover5000.length > 0
  const old5000 = ps.ctx.old5000

  /** 옆 판에 숨은 '수치지도 올리기'가 하는 일 (자료 폴더에서 스스로 넣기 등) */
  const [ngii, setNgii] = useState<NgiiStatus>({ busy: null, msg: null, todo: null })
  const folder = useLocalData()
  const ch = changedSources(project)
  const chN = ch.roof.length + ch.trees.length
  const designN = (project.designs ?? []).length

  const page = { num: '10 3D 모형', title: '렌더링 모델과 콘타 모형 만들기', help: <ModelHelp /> }

  if (!data)
    return (
      <StepPage
        {...page}
        notices={
          <div className="notice">
            <p>대지가 정해지지 않았습니다.</p>
            <button type="button" className="btn small" onClick={onGoSite}>
              대지 정하러 가기
            </button>
          </div>
        }
      >
        {null}
      </StepPage>
    )

  const notices = (
    <>
      <EnvStaleNotice project={project} update={update} />
      {!project.collectedAt && (
        <div className="notice">
          <p>
            아직 공간정보를 수집하지 않아 건물·도로가 비어 있을 수 있습니다.{' '}
            <button type="button" className="link-btn" onClick={onGoData}>
              ④ 공간정보 수집
            </button>
          </p>
        </div>
      )}
      {folder.state === 'prompt' && (
        <div className="notice">
          <p>내 PC 자료 폴더의 허락이 풀렸습니다. 다시 허락하면 대지에 걸친 수치지도로 모형을 만듭니다.</p>
          <button type="button" className="btn small" onClick={() => void regrantFolder()}>
            자료 폴더 다시 허락
          </button>
        </div>
      )}
      {project.collectedAt && !sheets.length && !ngii.busy && folder.state !== 'prompt' && folder.state !== 'scanning' && (
        <div className="notice">
          <p>
            수치지도 없이 만드는 <strong>어림 모형</strong>입니다 — {folder.index?.dem ? '' : '땅은 30m 간격 공개 지형이고, '}도로 폭·물가·다리는 짐작한 값이라 실제와 다를 수 있습니다.{' '}
            <OpenSide id="sources">수치지도 넣기</OpenSide>
          </p>
        </div>
      )}
      {(old1000 || oldHd || old5000) && (
        <div className="notice">
          <p>
            예전에 올린 파일이 있습니다 — 원본 파일은 저장하지 않아 <strong>다시 올려야</strong> 새로 읽는 것이 들어갑니다.
            {old1000 && ' 1:1,000 수치지도: 교량·고가차도, 하천 물·둔치 구분 (더 예전 것이면 교통섬·안전지대·보도 단차도).'}
            {oldHd && ' 정밀도로지도: 신호등·표지판·지주·방호시설·과속방지턱 (화살표 진행 방향은 다시 올리지 않아도 중앙선으로 맞춤).'}
            {old5000 && ' 1:5,000 수치지도: 교량·고가차도, 하천 물·둔치 구분 (더 예전 것이면 도로중심선·교통섬·담장·하천 면도).'} <OpenSide id="sources">같은 파일 다시 올리기</OpenSide>
          </p>
        </div>
      )}
      {ngii.busy && <p className="loading">수치지도·정밀도로지도: {ngii.busy}…</p>}
      {ngii.msg && !ngii.busy && <p className={`notice small ${ngii.msg.kind === 'error' ? 'error' : 'ok'}`}>{ngii.msg.text}</p>}
      {ngii.todo && (
        <div className="notice">
          <p>
            {ngii.todo} <OpenSide id="sources">다시 올리기</OpenSide>
          </p>
        </div>
      )}
    </>
  )

  const views: SideView[] = [
    {
      id: 'designs',
      label: '설계안',
      badge: designN || null,
      tip: '라이노에서 그린 안 올리기·위치 맞추기 · 필지 바닥 파일 받기',
      body: () => <DesignSchemes project={project} update={update} data={data} />,
    },
    {
      id: 'sources',
      label: '자료',
      title: '모형에 쓰는 자료',
      badge: chN || null,
      changed: true,
      tip: chN ? `바꾼 것: ${[...ch.roof, ...ch.trees].join(', ')}` : '들어간 자료 · 지붕 모양 · 나무 · 수치지도 올리기',
      // 자료 폴더에서 도엽을 스스로 넣는 일이 있어 처음부터 붙여 둠
      eager: true,
      body: () => (
        <>
          <ul className="small model-sources">
            <li>
              <strong>건물·도로·필지·공원</strong> {project.collectedAt ? `④ 공간정보 (${collectedDate(project)} 수집)` : '아직 수집 전'}
            </li>
            <li>
              <strong>수치지도</strong>{' '}
              {sheets.length
                ? `${n1000 ? `1:1,000 ${n1000}도엽` : ''}${n1000 && n5000 ? ' + ' : ''}${n5000 ? `1:5,000 ${n5000}도엽` : ''} — 건물 측량 도형·층수, 대지 주변 2m 지형${n1000 ? ', 가로수·정류장·가로등·횡단보도·담장' : ''}`
                : '없음 — 지형은 10m 격자, 건물은 브이월드'}
            </li>
            {mixed && (
              <li>
                <strong>1:1,000·1:5,000이 겹치는 곳</strong> 지형 {pickText(ps, 'contour')}, 건물 {pickText(ps, 'bldg')}, 가로수 {pickText(ps, 'tree')} 등 —{' '}
                <button type="button" className="link-btn" onClick={onGoData}>
                  ④ 항목별로 쓸 자료
                </button>
                에서 바꿈
              </li>
            )}
            <li>
              <strong>정밀도로지도</strong> {hdSections.length ? `구간 ${hdSections.length}개 — 차선·노면표시·연석·보도 면` : '없음'}
            </li>
          </ul>
          <SideGroup id="model:roof" title="지붕 모양" changed={ch.roof} note="건축물대장에서 지붕 구조 받기">
            {() => <RoofLookup project={project} update={update} keys={keys} data={data} />}
          </SideGroup>
          <SideGroup id="model:trees" title="나무" changed={ch.trees} note="가로수 규칙 · 지도에서 심기">
            {() => <TreePanel project={project} update={update} data={data} config={config} />}
          </SideGroup>
          <h4>수치지도·정밀도로지도 올리기</h4>
          <p className="muted small">④ 공간정보의 '정밀 자료'와 같은 칸입니다.</p>
          <NgiiUpload project={project} update={update} config={config} onStatus={setNgii} />
        </>
      ),
    },
  ]

  return (
    <ModelWorkbench
      page={{ ...page, aside: <ScenarioPicker project={project} update={update} compact />, notices }}
      views={views}
      data={data}
      baseName={baseName}
      meta={meta}
      vworldKey={config.key}
      halfRange={halfRange}
      initialHalf={defaultHalfIn(halfRange)}
      onExported={() =>
        update((d) => {
          d.modelExportedAt = nowIso()
        })
      }
      render={project.renderModel}
      onRender={(r) =>
        update((d) => {
          d.renderModel = r
        })
      }
      modelDims={projectDims(project)}
      law={lawCtxOf(project)}
      onModelDims={(v) =>
        update((d) => {
          if (Object.keys(v).length) d.modelDims = v
          else delete d.modelDims
          // 예전 하천 깊이 막대 값은 이제 어림 치수 안에 (2026-11-18)
          delete d.riverDepth
        })
      }
      contour={project.contour}
      onContour={(c) =>
        update((d) => {
          d.contour = c
        })
      }
    />
  )
}

/** 제목 옆 물음표: 이 단계가 하는 일 + 파일에 든 것 */
function ModelHelp() {
  return (
    <>
      <p>
        수집한 자료로 대지 주변을 3D로 만들어 라이노(.3dm)·DXF로 내려받습니다. 범위를 고르고 <strong>모형 생성</strong>을 누른 뒤, 돌려 보며 무엇이 들어갔는지·파일이 얼마나 클지 확인하고 받으세요.
      </p>
      <p>
        대지 중심 = 원점(m, 위쪽 = 북), 높이 0 = 대지 중심 지면입니다. 범위는 주변 조사 반경까지 고를 수 있습니다. <strong>콘타 모형</strong>은 같은 땅을 우드락·폼보드 판으로 쌓게 잘라 주는 도면입니다.
      </p>
      <SideGroup id="model:file" title="파일에 든 것" note="레이어·재질·DXF">
        {() => (
          <div className="model-file">
            <p className="small">
              <strong>.3dm</strong> (레이어 이름 한글): 지형 면(메시)·등고선·계곡선, 건물(주변·층수 모름, 대지 안 기존 건물은 지붕·파라펫까지 꺼진 레이어로), 보는 설계안(올린 매스 그대로), ⑪ 법규 검토에서 정한 건축 가능 영역('법규_가능영역' 레이어 — 처음엔 꺼 둠, 단마다 메시 — 참고용, 바닥 = 대지 중심 지면 높이), 도로 면·도로중심선, 필지, 공원·녹지, 하천, 대지 경계. 1:1,000
              수치지도·정밀도로지도를 올렸으면 가로수(수관·줄기)·정류장 쉘터·가로등·횡단보도·담장·가드레일·차선(색·겹선·점선)·노면표시·연석·보도 면까지. 땅에 놓이는 선·면은 지형 높이를
              따라 얹었고, 라이노의 지구 위치(Earth Anchor)에 원점 경위도·해발을 넣었습니다. 건물 높이는 실측 높이가 있으면 그 값, 없으면 용도별 식 a + 층고 × 층수(공동주택 1.1+2.8n·업무 1.0+3.4n 등)
              어림입니다(층수 모르면 발자국만).
            </p>
            <p className="small">
              <strong>렌더 재질</strong>: '모형 설정'에서 고른 방식대로 레이어마다 <code>SA_</code>로 시작하는 라이노 PBR 재질(색·거칠기·금속감·투명도)을 붙입니다. '사실적 + 무늬'는 앱이 그린
              아스팔트·보도블록·잔디·땅·콘크리트 무늬 이미지를 파일 안에 넣고, 메시마다 실제 크기 UV를 적어 엔스케이프·D5에서 무늬 크기가 맞습니다. 항공사진을 고르면 지형 면에 브이월드
              위성영상을 입힙니다(출처: 브이월드).
            </p>
            <p className="small">
              <strong>DXF</strong> (AutoCAD R12, 레이어 이름 영문 — 한글이 깨지지 않게): 지형은 면 대신 등고선(선마다 높이 값), 나머지는 높이 0 평면 선입니다.
            </p>
            <table>
              <tbody>
                {DXF_LAYERS.map((l) => (
                  <tr key={l.name}>
                    <td>{l.name}</td>
                    <td>{l.label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SideGroup>
    </>
  )
}
