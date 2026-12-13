// 도판 미리보기 그림 (2026-12-13 단계 옮길 때 버벅임 없애기).
// 큰 도판 SVG(반경 1.5km에서 한 장 1~8MB)는 <img>에 거는 순간 브라우저가 화면 스레드에서 읽느라 한 장에 0.05~0.1초씩 멈춤 —
// ⑨ 리포트에 들어가면 16장을 한꺼번에 읽어 1.1초 멈췄음. 그래서 화면에는 한 번 그려 둔 작은 WebP를 보여 줌
// (WebP는 브라우저가 화면 스레드 밖에서 풀어 멈추지 않음). 받기·인쇄 버튼·크게 보기는 SVG 그대로.

/** 미리보기 너비(px): ⑥ 카드(약 280px)·⑨ 리포트 두 칸(약 440px)을 화면 배율 2배까지 또렷하게 */
export const THUMB_W = 960

/** SVG 그림 주소(blob:)를 작은 WebP로. 못 만들면 null (그러면 SVG를 그대로 보여 줌) */
export async function makeThumb(url: string, width = THUMB_W): Promise<Blob | null> {
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w0 = img.naturalWidth || width
    const h0 = img.naturalHeight || Math.round(width * 0.7)
    const w = Math.min(width, Math.max(1, Math.round(w0 * 2)))
    const h = Math.max(1, Math.round((w * h0) / w0))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.9))
    // WebP를 못 만드는 브라우저는 PNG를 돌려줌 — 그것도 그대로 씀
    return blob && blob.size > 0 ? blob : null
  } catch {
    return null
  }
}

/** 쉬는 틈을 기다림 (없는 브라우저는 잠깐 뒤) */
export function idle(timeout = 2000): Promise<void> {
  return new Promise((res) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => res(), { timeout })
    else window.setTimeout(res, 200)
  })
}
