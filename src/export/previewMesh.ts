// 15-A 작업대 3D 미리보기 — 화면 쪽: 일꾼이 만든 장면 자료(PreviewSpec, previewScene.ts)를 three.js 물체로 놓기만 한다 (2026-12-12 화면 멈춤 줄이기).
// 삼각형·법선·나무 배치는 일꾼에서 다 계산해 오므로 여기서는 배열을 그대로 붙인다 — 예전 buildPreview가 만들던 장면과 같음.

import * as THREE from 'three'
import { STONE_TILE, stoneImage } from './textures'

export interface PreviewParts {
  group: THREE.Group
  triangles: number
  dispose: () => void
}

/** 재질 설정 (MeshLambertMaterial에 그대로 넘김 — 숫자·참거짓만) */
export type PreviewMat = Pick<THREE.MeshLambertMaterialParameters, 'side' | 'polygonOffset' | 'polygonOffsetFactor' | 'polygonOffsetUnits' | 'transparent' | 'opacity' | 'depthWrite' | 'flatShading'>

export type PreviewItem =
  | { kind: 'mesh'; name: string; color: string; mat: PreviewMat; position: Float32Array; normal: Float32Array; cast: boolean; receive: boolean; /** 석축 돌 무늬의 자리 (꼭짓점마다 가로·세로 m) */ stone?: Float32Array }
  | { kind: 'lines'; name: string; color: string; position: Float32Array }
  /** 같은 모양을 여러 번 (나무) — matrices: 하나에 16칸 */
  | { kind: 'inst'; name: string; color: string; mat: PreviewMat; position: Float32Array; normal: Float32Array; matrices: Float32Array; count: number; cast: boolean }

export interface PreviewSpec {
  /** 장면에 넣는 순서 그대로 */
  items: PreviewItem[]
  triangles: number
  /** 모형 범위 (정사각 반쪽, m) — 카메라·그림자 범위 */
  half: number
}

/** 석축 돌 무늬 (화면이 없는 데서는 null → 단색) */
function stoneTexture(): THREE.Texture | null {
  if (typeof document === 'undefined' || typeof ImageData === 'undefined') return null
  const img = stoneImage()
  const c = document.createElement('canvas')
  c.width = c.height = img.width
  const g = c.getContext('2d')
  if (!g) return null
  g.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function sceneFromSpec(spec: PreviewSpec): PreviewParts {
  const group = new THREE.Group()
  const disposables: { dispose: () => void }[] = []
  const geometry = (position: Float32Array, normal?: Float32Array) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(position, 3))
    if (normal) g.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    disposables.push(g)
    return g
  }
  const lambert = (color: string, mat: PreviewMat) => {
    const x = new THREE.MeshLambertMaterial({ color, ...mat })
    disposables.push(x)
    return x
  }
  for (const it of spec.items) {
    if (it.kind === 'mesh') {
      const g = geometry(it.position, it.normal)
      const mat = lambert(it.color, it.mat)
      const tex = it.stone && stoneTexture()
      if (it.stone && tex) {
        g.setAttribute('uv', new THREE.BufferAttribute(it.stone.map((v) => v / STONE_TILE), 2))
        mat.map = tex
        mat.color.set('#ffffff')
        disposables.push(tex)
      }
      const mesh = new THREE.Mesh(g, mat)
      mesh.name = it.name
      mesh.receiveShadow = it.receive
      mesh.castShadow = it.cast
      group.add(mesh)
    } else if (it.kind === 'lines') {
      const lm = new THREE.LineBasicMaterial({ color: it.color })
      disposables.push(lm)
      const ls = new THREE.LineSegments(geometry(it.position), lm)
      ls.name = it.name
      group.add(ls)
    } else {
      const inst = new THREE.InstancedMesh(geometry(it.position, it.normal), lambert(it.color, it.mat), it.count)
      inst.instanceMatrix.array.set(it.matrices)
      inst.name = it.name
      inst.castShadow = it.cast
      group.add(inst)
    }
  }
  return { group, triangles: spec.triangles, dispose: () => disposables.forEach((d) => d.dispose()) }
}
