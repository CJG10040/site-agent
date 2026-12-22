// 토지특성(getLandCharacteristics)의 번호 → 이름.
// 브이월드가 2026-11-13에 올린 통합 행정구역(전남광주통합특별시, 새 필지번호) 자료는 이름 칸(…Nm)이 비고 번호만 있어
// ⑥ 7 토지이용 현황이 '자료 없음'이 되고 ⑤ 토지 특성 카드의 값이 비었다 (2026-12-23 사용자 신고) → 이름이 비면 번호로 채운다.
// 표는 이름이 남아 있는 다른 지역의 2026년 자료 약 5만 필지에서 번호와 이름의 짝을 세어 만듦 (번호 하나에 이름 하나씩이었음).

const USE: Record<string, string> = {
  '110': '단독', '120': '연립', '130': '다세대', '140': '아파트', '150': '주거나지', '160': '주거기타',
  '210': '상업용', '220': '업무용', '230': '상업나지', '240': '상업기타',
  '310': '주상용', '320': '주상나지', '330': '주상기타',
  '410': '공업용', '420': '공업나지', '430': '공업기타', '440': '태양광발전소부지',
  '510': '전', '520': '과수원', '530': '전기타', '540': '전창고', '550': '전축사',
  '610': '답', '620': '답기타', '630': '답창고', '640': '답축사',
  '710': '조림', '720': '자연림', '730': '토지임야', '740': '목장용지', '750': '임야기타',
  '860': '골프장 회원제', '890': '여객자동차터미널', '891': '콘도미니엄', '892': '공항',
  '910': '도로등', '920': '하천등', '930': '공원등', '940': '운동장등', '950': '주차장등', '960': '위험시설', '970': '유해.혐오시설', '990': '기타',
}

const HEIGHT: Record<string, string> = { '00': '지정되지않음', '01': '저지', '02': '평지', '03': '완경사', '04': '급경사', '05': '고지' }

// 05·06은 예전 자료에서 삼각형·역삼각형이었지만 그때 자료에는 이름이 있어 채울 일이 없음. 07·08은 예전 번호
const FORM: Record<string, string> = {
  '00': '지정되지않음', '01': '정방형', '02': '가로장방', '03': '세로장방', '04': '사다리형', '05': '부정형', '06': '자루형', '07': '부정형', '08': '자루형',
}

const ROAD: Record<string, string> = {
  '00': '지정되지않음', '01': '광대로한면', '02': '광대소각', '03': '광대세각', '04': '중로한면', '05': '중로각지', '06': '소로한면', '07': '소로각지',
  '08': '세로한면(가)', '09': '세로각지(가)', '10': '세로한면(불)', '11': '세로각지(불)', '12': '맹지',
}

/** 표에 없는 8로 시작하는 번호는 유원지·염전 같은 특수토지 — 도판에서 '그 밖' */
const useName = (code: string): string => USE[code] ?? (/^8\d\d$/.test(code) ? '특수토지' : '')

const FIELDS: { code: string; name: string; of: (code: string) => string }[] = [
  { code: 'ladUseSittn', name: 'ladUseSittnNm', of: useName },
  { code: 'tpgrphHgCode', name: 'tpgrphHgCodeNm', of: (c) => HEIGHT[c] ?? '' },
  { code: 'tpgrphFrmCode', name: 'tpgrphFrmCodeNm', of: (c) => FORM[c] ?? '' },
  { code: 'roadSideCode', name: 'roadSideCodeNm', of: (c) => ROAD[c] ?? '' },
]

/** 이름 칸이 비었으면 번호로 채움 (이름이 있으면 그대로) */
export function fillLandCharNames(item: Record<string, unknown>): Record<string, unknown> {
  let out = item
  for (const f of FIELDS) {
    if (String(item[f.name] ?? '').trim()) continue
    const name = f.of(String(item[f.code] ?? '').trim())
    if (!name) continue
    if (out === item) out = { ...item }
    out[f.name] = name
  }
  return out
}
