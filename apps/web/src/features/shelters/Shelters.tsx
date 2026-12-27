import type { Shelter } from '@safesos/shared'
import { Accessibility, Search, SearchX, Stethoscope, Tent } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useT } from '../../app/i18n.ts'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Empty, LinkButton, Load, Meter, PageHead, Segments, SimTag, Tag } from '../../components/ui/core.tsx'
import { Input } from '../../components/ui/form.tsx'
import { ago, cx, km } from '../../lib/format.ts'
import { useOverview, useShelters } from '../../lib/live.ts'
import { RealPlaces } from './RealPlaces.tsx'
import { LocationBar, usePlace } from '../citizen/Home.tsx'

export type ShelterFilter = 'all' | 'open' | 'access' | 'medical'
export const filterShelters = (list: Shelter[], q: string, f: ShelterFilter) => {
  const needle = q.trim().toLowerCase()
  return list.filter((s) => (!needle || `${s.name} ${s.address}`.toLowerCase().includes(needle)) && (f === 'all' || (f === 'open' ? s.status === 'open' && s.available > 0 : f === 'access' ? s.accessibility.some((a) => /step-free|accessible/i.test(a)) : s.accessibility.some((a) => /medical/i.test(a)))))
}
export function ShelterStatus({ s }: { s: Shelter }) { return <Tag tone={s.status === 'open' ? 'good' : s.status === 'full' ? 'warn' : 'neutral'}>{s.status === 'open' ? 'Open' : s.status === 'full' ? 'Full' : 'Closed'}</Tag> }

export function Shelters() {
  const { t } = useT(), place = usePlace(), at = place ? { lat: place.at.lat, lng: place.at.lng } : null, q = useShelters(at), o = useOverview(at), [params, setParams] = useSearchParams(), [text, setText] = useState(''), [f, setF] = useState<ShelterFilter>('all')
  const id = params.get('id'), list = useMemo(() => filterShelters(q.data?.items ?? [], text, f), [q.data, text, f]), chosen = list.find((s) => s.id === id)
  const select = (next: string | null) => setParams(next ? { id: next } : {}, { replace: true })
  return (
    <div className="pt-2">
      <PageHead over={t('shelters')} title="Places with room for you."><LocationBar /></PageHead>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 sm:max-w-xs"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden /><Input label="Search shelters" hideLabel type="search" placeholder="Name or street" value={text} onChange={(e) => setText(e.target.value)} className="[&_input]:pl-9" /></div>
        <Segments label="Filter shelters" value={f} onChange={setF} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'Has space' }, { value: 'access', label: 'Step-free' }, { value: 'medical', label: 'Medical room' }]} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
        <OpsMap label="Shelter map" className="h-[38dvh] min-h-64 rounded-lg lg:sticky lg:top-20 lg:order-2 lg:h-[calc(100dvh-270px)]" zoom={13.5} surface places zones={o.data?.zones} hazards={o.data?.hazards} shelters={list} me={at} selected={chosen ? { kind: 'shelter', id: chosen.id } : null} center={at ? [at.lat, at.lng] : undefined} focus={chosen?.location ?? at} onSelect={(s) => s.kind === 'shelter' && select(s.id)} />
        <Load q={q} rows={5} empty={<Empty icon={Tent} title="No shelters are registered near you">Call 112 to ask where to go.</Empty>}>
          {(d) => list.length === 0 ? <Empty icon={SearchX} title="No shelter matches" action={<Button size="sm" onClick={() => { setText(''); setF('all') }}>Clear filters</Button>}>Try another street, or remove a filter.</Empty> : (
            <ul className="grid content-start gap-2">
              {d.cachedAt && <li className="text-[13px] text-moderate">Saved list from {ago(d.cachedAt)}. Places free may have changed.</li>}
              {list.map((s) => { const on = s.id === chosen?.id; return (
                <li key={s.id} className={cx('rounded-lg transition-colors', on ? 'bg-raised' : 'bg-raised/45 hover:bg-raised/80')}>
                  <button type="button" aria-expanded={on} onClick={() => select(on ? null : s.id)} className="w-full rounded-lg p-4 text-left">
                    <span className="flex items-start justify-between gap-3"><span><span className="block text-[15px]">{s.name}</span><span className="text-[13px] text-dim">{s.address}{s.distanceM !== undefined && `, ${km(s.distanceM)} straight line`}</span></span><ShelterStatus s={s} /></span>
                    <span className="mt-3 flex items-baseline justify-between text-[13px]"><span className="text-dim"><span className="num text-ink">{s.available}</span> of <span className="num">{s.capacity}</span> places free</span><span className="text-xs text-faint">Updated {ago(s.updatedAt)}</span></span>
                    <span className="mt-2 block"><Meter value={1 - s.available / s.capacity} label={`${s.name} occupancy`} color={s.available / s.capacity < 0.15 ? 'var(--color-high)' : undefined} /></span>
                  </button>
                  <AnimatePresence initial={false}>{on && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"><div className="grid gap-3 px-4 pb-4">
                    <ul className="flex flex-wrap gap-2">{s.accessibility.map((a) => <li key={a}><Tag icon={/medical/i.test(a) ? Stethoscope : Accessibility}>{a}</Tag></li>)}</ul>
                    <p className="flex flex-wrap items-center gap-2 text-[13px] text-dim">{s.isSimulated ? <><SimTag>Demo shelter</SimTag>Not a real place to go.</> : `Checked by: ${s.verification}`}</p><LinkButton to="/app/evacuate" look="solid" size="sm" className="justify-self-start">{t('findWay')}</LinkButton>
                  </div></motion.div>}</AnimatePresence>
                </li>
              ) })}
            </ul>
          )}
        </Load>
      </div>
      <RealPlaces at={at} />
    </div>
  )
}
