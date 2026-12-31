// 조례 표를 화면에서 쓰기: undefined = 받는 중, null = 받지 못함(개발 서버 등)

import { useEffect, useState } from 'react'
import { loadOrdinances, type OrdinanceTable } from './ordinances'

export function useOrdinances(): OrdinanceTable | null | undefined {
  const [table, setTable] = useState<OrdinanceTable | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void loadOrdinances().then((t) => alive && setTable(t))
    return () => {
      alive = false
    }
  }, [])
  return table
}
