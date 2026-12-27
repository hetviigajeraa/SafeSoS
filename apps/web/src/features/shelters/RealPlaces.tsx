import { metresBetween, type LatLng } from '@safesos/shared'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Empty, Load, Panel, Segments } from '../../components/ui/core.tsx'
import { km } from '../../lib/format.ts'
import { PLACE_KIND, placesIn, usePlaceIndex, type PlaceKind } from './places.ts'

/** Real hospitals, police and fire stations. Kept apart from shelters, because nobody has told us how much room they have. */
export function RealPlaces({ at }: { at: LatLng | null }) {
  const [kind, setKind] = useState<PlaceKind>('hospital'), index = usePlaceIndex()
  const q = useQuery({ queryKey: ['places', at?.lat, at?.lng], enabled: !!at, staleTime: Infinity, queryFn: async () => (await placesIn({ s: at!.lat - 0.4, n: at!.lat + 0.4, w: at!.lng - 0.4, e: at!.lng + 0.4 })).map((p) => ({ ...p, d: metresBetween(at!, p) })).sort((a, b) => a.d - b.d) })
  return (
    <Panel title="Real services nearby" className="mt-4">
      {!at ? <Empty title="Where are you?">Use your location or choose a city to see the nearest hospitals, police and fire stations.</Empty> : <>
        <Segments label="Kind of place" value={kind} onChange={setKind} options={(Object.keys(PLACE_KIND) as PlaceKind[]).map((k) => ({ value: k, label: PLACE_KIND[k] }))} />
        <Load q={q} rows={3}>{(d) => { const list = d.filter((p) => p.kind === kind).slice(0, 6); return list.length ? (
          <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-x-6 md:grid-cols-[repeat(2,minmax(0,1fr))]">{list.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5">
            <span className="min-w-0"><span className="block truncate text-[15px]">{p.name}</span><span className="text-[13px] text-dim">{km(p.d)} straight line</span></span>
            <a href={`https://www.openstreetmap.org/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 text-[13px] text-dim hover:text-ink">Source<ExternalLink className="size-3.5" aria-hidden /></a></li>)}</ul>
        ) : <p className="mt-3 text-dim">None saved near here. That does not mean there are none. Call 112.</p> }}</Load></>}
      {index.data && <p className="mt-3 text-xs text-faint">Real places from OpenStreetMap contributors, as of {index.data.asOf}, for {index.data.cities} cities across India. SafeSOS has not checked opening hours or beds. In an emergency call 112.</p>}
    </Panel>
  )
}
