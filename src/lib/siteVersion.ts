// 사이트가 새 판으로 바뀌었는지 (2026-12-12).
// 배포하면 예전 판의 파일(화면 조각·일꾼)이 지워진다. 배포 전에 열어 둔 화면은 그 파일을 찾다가
// '일꾼 파일을 불러오지 못했습니다'·빈 화면이 된다(미리보기는 PR을 합치거나 고칠 때마다 통째로 바뀜).
// 지금 화면이 쓰는 첫 파일(assets/index-….js)과 서버의 index.html이 가리키는 첫 파일을 견줘 알아채고,
// 맨 위 띠(UpdateBanner)로 '새로고침'을 권한다. 작업은 0.4초 안에 브라우저에 저장되므로 새로고침해도 잃지 않음.

/** index.html(또는 script 주소)에서 첫 파일 이름 — 없으면 null */
export function entryOf(text: string): string | null {
  const m = text.match(/assets\/(index-[\w-]+\.js)/)
  return m ? m[1] : null
}

/** 지금 화면이 쓰는 첫 파일 이름 — 개발 서버처럼 묶지 않은 판이면 null(확인하지 않음) */
function currentEntry(): string | null {
  if (typeof document === 'undefined') return null
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/index-"]')
  return s ? entryOf(s.getAttribute('src') ?? '') : null
}

/** 서버 index.html을 보고 바뀌었는지: 읽었는데 첫 파일이 다르거나 없으면(미리보기가 '지금 미리볼 것 없음'으로 바뀜) 바뀐 것 */
export function changedFrom(current: string, html: string): boolean {
  return entryOf(html) !== current
}

let updated = false
const listeners = new Set<() => void>()

/** 새 판을 알아챘는지 */
export function siteUpdated(): boolean {
  return updated
}

/** 새 판을 알아채면 부름 (한 번) */
export function onSiteUpdated(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

let checking: Promise<boolean> | null = null

/** 서버에 새 판이 올라왔는지 확인 (동시에 하나만, 못 읽으면 '아니오') */
export function checkSiteUpdate(): Promise<boolean> {
  if (updated) return Promise.resolve(true)
  const cur = currentEntry()
  if (!cur) return Promise.resolve(false)
  checking ??= fetch(`./?v=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.text() : null))
    .then((html) => {
      if (html !== null && changedFrom(cur, html)) {
        updated = true
        for (const f of listeners) f()
      }
      return updated
    })
    .catch(() => false)
    .finally(() => {
      checking = null
    })
  return checking
}

/** 일꾼 파일을 못 불러왔을 때 알림 글 — 대개 사이트가 새 판으로 바뀐 것이라 확인도 함께 */
export function workerLoadFailed(what: string): string {
  void checkSiteUpdate()
  return `${what} 일꾼 파일을 불러오지 못했습니다 — 사이트가 새 판으로 바뀌었으면 새로고침(Ctrl+F5)하면 됩니다. 작업한 내용은 저장돼 있어요`
}
