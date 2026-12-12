// 도판 속 칸 그림(지형 단계·환경 격자·일조 높이)을 PNG로 (2026-12-12 화면 멈춤 줄이기).
// 픽셀은 어디서나 칠하고, PNG로 바꾸는 마지막 한 걸음만 그림판(canvas)이 있는 화면에서 한다:
//  - 화면에서 그릴 때: 바로 canvas → PNG (예전과 같음)
//  - 일꾼에서 그릴 때(collectRasters 안): 픽셀을 모아 두고 자리표('sa-raster:번호')를 넣음 → 화면이 받아 같은 방법으로 PNG를 만들어 자리표를 바꿈(fillRasters)

export interface Pixels {
  width: number
  height: number
  /** RGBA, 처음엔 모두 0 (createImageData와 같음) */
  data: Uint8ClampedArray
}

export function newPixels(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) }
}

/** 일꾼에서 그리는 중이면 모으는 곳 */
let collecting: Pixels[] | null = null

const TOKEN = 'sa-raster:'

/** 픽셀 → PNG 주소 (data:image/png;base64,…). 그림판이 없으면 '' */
function encodePng(p: Pixels): string {
  const canvas = document.createElement('canvas')
  canvas.width = p.width
  canvas.height = p.height
  const g = canvas.getContext('2d')
  if (!g) return ''
  g.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
  return canvas.toDataURL('image/png')
}

/** 시험에서만: 그림판 없이 PNG 대신 쓸 것 (null이면 그림판) */
let testEncoder: ((p: Pixels) => string) | null = null
export function setTestPngEncoder(fn: ((p: Pixels) => string) | null): void {
  testEncoder = fn
}

/** <image href="…">에 넣을 주소 */
export function pngHref(p: Pixels): string {
  if (collecting) {
    collecting.push(p)
    return `${TOKEN}${collecting.length - 1}`
  }
  return (testEncoder ?? encodePng)(p)
}

/** fn 안에서 만든 칸 그림은 PNG로 바꾸지 않고 모음 (일꾼 — 한 번에 하나씩만 부를 것) */
export async function collectRasters<T>(fn: () => Promise<T>): Promise<{ value: T; rasters: Pixels[] }> {
  if (collecting) throw new Error('칸 그림 모으기가 겹침')
  const rasters: Pixels[] = []
  collecting = rasters
  try {
    return { value: await fn(), rasters }
  } finally {
    collecting = null
  }
}

/** 일꾼이 넣은 자리표를 PNG 주소로 (화면에서) */
export function fillRasters(svg: string, rasters: Pixels[]): string {
  if (!rasters.length) return svg
  const encode = testEncoder ?? encodePng
  const hrefs: (string | undefined)[] = []
  return svg.replace(/sa-raster:(\d+)/g, (_, i: string) => {
    const k = Number(i)
    if (!rasters[k]) throw new Error(`도판 칸 그림 ${k}번이 없습니다`)
    return (hrefs[k] ??= encode(rasters[k]))
  })
}
