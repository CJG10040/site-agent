// 사이트가 새 판으로 바뀌었는지 알아채기 (src/lib/siteVersion, 2026-12-12)
import { describe, expect, it } from 'vitest'
import { changedFrom, entryOf } from '../src/lib/siteVersion'

const html = (entry: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="./assets/${entry}"></script><link rel="modulepreload" href="./assets/db-Cz2vP5dH.js"></head></html>`

describe('entryOf', () => {
  it('index.html에서 첫 파일 이름을 읽음 (해시에 - _ 섞여도)', () => {
    expect(entryOf(html('index-D61Zh5f_.js'))).toBe('index-D61Zh5f_.js')
    expect(entryOf(html('index-BSq-l593.js'))).toBe('index-BSq-l593.js')
  })
  it('script 주소에서도 읽음', () => {
    expect(entryOf('https://cjg10040.github.io/site-agent/preview/assets/index-ISVDOc3U.js')).toBe('index-ISVDOc3U.js')
  })
  it('첫 파일이 없으면 null (미리보기 "지금 미리볼 것 없음" 한 장)', () => {
    expect(entryOf('<!doctype html><title>[미리보기] 대지해석 에이전트</title><h1>지금 미리볼 것 없음</h1>')).toBeNull()
  })
})

describe('changedFrom', () => {
  it('같은 판이면 그대로', () => {
    expect(changedFrom('index-D61Zh5f_.js', html('index-D61Zh5f_.js'))).toBe(false)
  })
  it('첫 파일이 바뀌면 새 판', () => {
    expect(changedFrom('index-D61Zh5f_.js', html('index-WZ8dooVv.js'))).toBe(true)
  })
  it('미리보기가 "지금 미리볼 것 없음"으로 바뀌어도 새 판으로 봄', () => {
    expect(changedFrom('index-ISVDOc3U.js', '<h1>지금 미리볼 것 없음</h1>')).toBe(true)
  })
})
