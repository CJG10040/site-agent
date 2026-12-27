// ⑤ 사실 카드의 출처 칩에 넣는 짧은 이름 (2026-12-27 사용자: 도엽 번호 28개가 칩 밖으로 넘쳐 본문·단추와 겹쳤음).
// 칩을 누르면 전체 이름이 나오므로, 여기서는 도엽 번호 목록은 장수로 줄이고 저작권 표기는 뺌.

export function shortSourceName(name: string): string {
  return name
    .replace(/도엽 (\d+(?:, \d+)+)/, (_, list: string) => `도엽 ${list.split(', ').length}장`)
    .replace(/\s*\(©[^)]*\)/g, '')
    .trim()
}
