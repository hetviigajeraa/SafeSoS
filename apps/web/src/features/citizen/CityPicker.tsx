import { CITIES, type City } from '@safesos/shared'
import { useState } from 'react'
import { Select } from '../../components/ui/form.tsx'

const STATES = [...new Set(CITIES.map((c) => c.state))]
/** Jumps to a city anywhere in India. `all` adds a way back to the whole country. */
export function CityPicker({ onPick, all, className }: { onPick: (c: City | null) => void; all?: boolean; className?: string }) {
  const [name, setName] = useState('')
  return (
    <Select small label="Go to a city" hideLabel className={className} value={name} onChange={(e) => { setName(e.target.value); onPick(CITIES.find((c) => c.name === e.target.value) ?? null) }}>
      <option value="" disabled={!all}>{all ? 'All India' : 'Choose a city'}</option>
      {STATES.map((s) => <optgroup key={s} label={s}>{CITIES.filter((c) => c.state === s).map((c) => <option key={c.name}>{c.name}</option>)}</optgroup>)}
    </Select>
  )
}
