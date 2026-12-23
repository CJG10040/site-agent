// ⑩ 신호등 가로대에 달린 표지판 (2026-12-23 사용자: "신호등 위 표지판에도 기둥을 만들었네"): 도로 위에 매달린 것은 기둥 없이 가로대에.
import { expect, test } from 'vitest'
import { hangLoose, type Loose, type Pole } from '../src/export/signPoles'

const sign = (x: number, y: number, low = 5.2): Loose => ({ at: [x, y], low, top: low + 0.8, bar: low + 0.4, axis: [1, 0], kind: 'sign' })
/** 도로는 y 축을 따라 x 0~20 */
const street = (x: number) => x > 0 && x < 20
const signal = (): Map<string, Pole> => new Map([['p1', { x: -1, y: 0, top: 7, arms: [{ to: [8, 0], h: 6 }], kinds: new Set(['signal' as const]) }]])

test('신호등 가로대(연장선 포함)의 표지판은 그 가로대에', () => {
  const poles = signal()
  hangLoose(poles, [sign(5, 0.3), sign(12, -0.4)], 7, street)
  expect(poles.size).toBe(1)
  expect(poles.get('p1')!.arms.length).toBe(3)
  expect([...poles.get('p1')!.kinds].sort()).toEqual(['sign', 'signal'])
})

test('가까운 가로대가 없으면 이웃끼리 묶어 길가에 기둥 하나', () => {
  const poles = signal()
  hangLoose(poles, [sign(4, 60), sign(8, 60), sign(11, 60)], 7, street)
  expect(poles.size).toBe(2)
  const p = [...poles.values()][1]
  expect(street(p.x)).toBe(false)
  expect(p.arms.length).toBe(3)
})

test('보도 위 낮은 표지판은 제자리에 기둥, 다른 기둥 바로 옆이면 그 기둥에', () => {
  const poles = signal()
  hangLoose(poles, [sign(-3, 30, 2.2), sign(-1.3, 0.2, 2.2)], 7, street)
  expect(poles.size).toBe(2)
  const p = [...poles.values()][1]
  expect([p.x, p.y, p.arms.length]).toEqual([-3, 30, 0])
})
