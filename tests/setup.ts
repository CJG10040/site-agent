// 시험 준비: 브라우저에만 있는 것 중 시험에 필요한 두 가지를 흉내 낸다.
//  - IndexedDB (프로젝트 저장소 — Dexie): fake-indexeddb 패키지
//  - FileReader (사진 → base64, lib/photos): 아래 몇 줄
import 'fake-indexeddb/auto'

if (typeof globalThis.FileReader === 'undefined') {
  class FileReaderLite {
    result: string | null = null
    error: Error | null = null
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    readAsDataURL(blob: Blob): void {
      blob
        .arrayBuffer()
        .then((buf) => {
          const bytes = new Uint8Array(buf)
          let bin = ''
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${btoa(bin)}`
          this.onload?.()
        })
        .catch((e: unknown) => {
          this.error = e instanceof Error ? e : new Error(String(e))
          this.onerror?.()
        })
    }
  }
  ;(globalThis as unknown as { FileReader: unknown }).FileReader = FileReaderLite
}
