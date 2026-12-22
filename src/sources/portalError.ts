// 공공데이터포털 오류 읽기 (2026-12-23): 오류가 JSON(OpenAPI_ServiceResponse)·XML·짧은 글로 제각각 오는 것을
// 쉬운 말 한 줄 + '다시 물어도 되는지'로 바꾼다. 예전엔 영어 JSON이 화면에 그대로 보였음.

export interface PortalError {
  /** 포털 오류 번호(05 · 22 · 23 · 30 …), 없으면 HTTP 상태 */
  code: string
  /** 화면에 보일 글 */
  text: string
  /** 포털이 보낸 이름·글 그대로 (갈래를 가를 때만) */
  raw: string
  /** rate = 1초 한도에 걸림(모두 잠깐 쉬고 다시) · busy = 서버가 답을 못 함(조금 뒤 다시) · null = 다시 물어도 같음 */
  retry: 'rate' | 'busy' | null
}

function read(body: string): { name: string; code: string } | null {
  if (body.startsWith('{')) {
    try {
      const d = JSON.parse(body) as { OpenAPI_ServiceResponse?: { cmmMsgHeader?: Record<string, unknown> } }
      const h = d.OpenAPI_ServiceResponse?.cmmMsgHeader
      if (h) return { name: [h.errMsg, h.returnAuthMsg].filter(Boolean).join(' '), code: String(h.returnReasonCode ?? '') }
    } catch {
      // 잘린 JSON 등 — 아래에서 글 그대로
    }
    return null
  }
  if (body.startsWith('<')) {
    const m = body.match(/<(returnAuthMsg|errMsg|resultMsg)>([^<]+)</)
    if (m) return { name: m[2].trim(), code: body.match(/<(?:returnReasonCode|resultCode)>([^<]+)</)?.[1].trim() ?? '' }
  }
  return null
}

/** 오류 응답(본문 + HTTP 상태) → 쉬운 말 */
export function portalError(body: string, status: number): PortalError {
  const t = body.trim()
  const r = read(t)
  const raw = r?.name || t.replace(/\s+/g, ' ').slice(0, 120) || `HTTP ${status}`
  const code = r?.code || String(status)
  const of = (text: string, retry: PortalError['retry'] = null): PortalError => ({ code, text, raw, retry })
  if (code === '23' || /PER_SECOND/i.test(raw)) return of('요청이 한꺼번에 몰려 공공데이터포털이 잠시 막았습니다 — 조금 뒤 다시 받으세요', 'rate')
  if (code === '22' || /LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS/i.test(raw)) return of('오늘 쓸 수 있는 요청 횟수를 모두 썼습니다 — 내일 다시 받으세요')
  if (status === 429) return of('요청이 한꺼번에 몰려 공공데이터포털이 잠시 막았습니다 — 조금 뒤 다시 받으세요', 'rate')
  if (code === '31' || /DEADLINE_HAS_EXPIRED/i.test(raw)) return of('인증키 사용 기간이 끝났습니다 — 공공데이터포털에서 연장하세요')
  if (code === '05' || /TIMEOUT/i.test(raw) || status >= 500) return of('공공데이터포털 서버가 제때 답하지 않았습니다 — 조금 뒤 다시 받으세요', 'busy')
  return of(raw)
}
