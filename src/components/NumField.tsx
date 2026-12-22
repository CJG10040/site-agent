import { useEffect, useState } from 'react'

/** 숫자 칸: 입력하는 동안은 그대로 두고, 칸을 벗어나거나 Enter일 때 반영 (범위 밖이면 되돌림) */
export default function NumField({ value, min, max, step = 1, onCommit, label, suffix }: { value: number; min: number; max: number; step?: number; onCommit: (v: number) => void; label: string; suffix?: string }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const v = Number(draft)
    if (Number.isFinite(v) && v >= min && v <= max) {
      if (v !== value) onCommit(v)
    } else setDraft(String(value))
  }
  return (
    <label className="num-field small">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}
