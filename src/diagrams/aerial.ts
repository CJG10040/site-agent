// 항공사진 도판: 브이월드 위성영상 타일(CORS 허용)을 도판 좌표에 맞춰 한 장으로 합친다.

import { tileUrl } from '../sources/vworld'
import { MAP_CX, MAP_CY, MAP_R, type Frame } from './frame'
import { ramp, type Palette } from './palette'

const SCALE = 2 // 도판 1배 픽셀당 2픽셀로 받아 선명하게

function tile2lon(x: number, z: number): number {
  return (x / 2 ** z) * 360 - 180
}

function tile2lat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)))
}

function lon2tile(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z)
}

function lat2tile(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export interface AerialImage {
  href: string
  x: number
  y: number
  size: number
  tiles: number
  failed: number
}

/** 단색 묶음의 항공사진 색: 사진의 어두움 → 밝음을 이 색 띠로 (두 톤 인쇄처럼) */
export function aerialTones(pal: Palette): string[] {
  const dark = pal.dark ? [pal.paper, ...pal.seq.slice(0, 4)] : [pal.ink, pal.seq[4], pal.seq[3], pal.seq[2], pal.seq[1], pal.seq[0], pal.paper]
  return ramp(dark, 256)
}

/** 픽셀(RGBA)을 밝기에 따라 색 띠로 바꿈 */
export function toneMap(px: Uint8ClampedArray, tones: string[]): void {
  const lut = tones.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
  for (let i = 0; i < px.length; i += 4) {
    const v = lut[Math.round(((0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255) * (lut.length - 1))]
    px[i] = v[0]
    px[i + 1] = v[1]
    px[i + 2] = v[2]
  }
}

export async function aerialImage(frame: Frame, vworldKey: string, tones?: string[]): Promise<AerialImage | null> {
  if (!vworldKey.trim()) return null
  const size = MAP_R * 2 * SCALE
  const mpp = (frame.R * 2) / size
  const lat0 = frame.lat0
  const z = Math.min(19, Math.max(12, Math.ceil(Math.log2((156543.03 * Math.cos((lat0 * Math.PI) / 180)) / mpp))))
  const [w, s, e, n] = frame.bbox
  const x0 = lon2tile(w, z)
  const x1 = lon2tile(e, z)
  const y0 = lat2tile(n, z)
  const y1 = lat2tile(s, z)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const g = canvas.getContext('2d')
  if (!g) return null
  g.fillStyle = '#d8d6d0'
  g.fillRect(0, 0, size, size)
  const template = tileUrl(vworldKey, 'Satellite')
  const jobs: Promise<boolean>[] = []
  const left = MAP_CX - MAP_R
  const top = MAP_CY - MAP_R
  for (let tx = x0; tx <= x1; tx++)
    for (let ty = y0; ty <= y1; ty++) {
      const url = template.replace('{z}', String(z)).replace('{x}', String(tx)).replace('{y}', String(ty))
      jobs.push(
        loadImage(url).then((img) => {
          if (!img) return false
          const [ax, ay] = frame.pt(tile2lon(tx, z), tile2lat(ty, z))
          const [bx, by] = frame.pt(tile2lon(tx + 1, z), tile2lat(ty + 1, z))
          g.drawImage(img, (ax - left) * SCALE, (ay - top) * SCALE, (bx - ax) * SCALE, (by - ay) * SCALE)
          return true
        }),
      )
    }
  const results = await Promise.all(jobs)
  try {
    if (tones) {
      const im = g.getImageData(0, 0, size, size)
      toneMap(im.data, tones)
      g.putImageData(im, 0, 0)
    }
    return {
      href: canvas.toDataURL('image/jpeg', 0.86),
      x: left,
      y: top,
      size: MAP_R * 2,
      tiles: results.length,
      failed: results.filter((r) => !r).length,
    }
  } catch {
    // 타일이 CORS를 막으면 캔버스를 꺼낼 수 없다
    return null
  }
}
