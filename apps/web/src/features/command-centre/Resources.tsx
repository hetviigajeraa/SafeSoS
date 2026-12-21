import { CATEGORY_LABEL, type Category, type Priority, type Shelter } from '@safesos/shared'
import { Pencil, Tent, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Load, Meter, PageHead, Panel, PriorityTag, Segments, SimTag, Stat, Tag } from '../../components/ui/core.tsx'
import { Input, Select } from '../../components/ui/form.tsx'
import { Dialog } from '../../components/ui/overlay.tsx'
import { api } from '../../lib/api.ts'
import { ago, cx } from '../../lib/format.ts'
import { useDeployments, useOverview, useResponders, useShelters } from '../../lib/live.ts'
import { ShelterStatus } from '../shelters/Shelters.tsx'
import { IncidentDrawer, refOf, useAct } from './kit.tsx'

/* ---------------------------------------------------------------- shelters */
export function CommandShelters() {
  const q = useShelters(), o = useOverview(), [sel, setSel] = useState<string | null>(null), [edit, setEdit] = useState<Shelter | null>(null)
  const list = q.data?.items ?? [], cap = list.filter((s) => s.status !== 'closed').reduce((n, s) => n + s.capacity, 0), free = list.filter((s) => s.status === 'open').reduce((n, s) => n + s.available, 0)
  const chosen = list.find((s) => s.id === sel)
  return (
    <div className="pt-2">
      <PageHead over="Shelters" title="Capacity, kept current." note="Citizens see these numbers and the escape agent only routes to open shelters with places free. Update them whenever a shelter reports in." />
      <section className="panel mb-4 grid grid-cols-2 gap-5 p-5 md:grid-cols-4">
        <Stat label="Shelters" value={list.length} note={`${list.filter((s) => s.status === 'open').length} open`} />
        <Stat label="Places free" value={free} note={`of ${cap} in open shelters`} />
        <Stat label="Full" value={list.filter((s) => s.status === 'full').length} tone="#f07848" note="No places left" />
        <Stat label="Oldest update" value={list.length ? ago(list.reduce((a, s) => (s.updatedAt < a ? s.updatedAt : a), list[0].updatedAt)) : '-'} />
      </section>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Load q={q} rows={6} empty={<Panel><Empty icon={Tent} title="No shelters registered" /></Panel>}>{() => (
          <ul className="grid grid-cols-[minmax(0,1fr)] content-start gap-2">{[...list].sort((a, b) => a.available / a.capacity - b.available / b.capacity).map((s) => (
            <li key={s.id} className={cx('rounded-lg p-4 transition-colors', s.id === sel ? 'bg-raised' : 'bg-raised/45 hover:bg-raised/75')}>
              <div className="flex items-start gap-3"><button type="button" onClick={() => setSel(s.id)} className="min-w-0 flex-1 text-left"><span className="flex flex-wrap items-center gap-2 text-[15px]">{s.name}{s.isSimulated && <SimTag />}</span><span className="block text-[13px] text-dim">{s.address}</span></button><ShelterStatus s={s} /><Button size="sm" look="ghost" icon={Pencil} onClick={() => setEdit(s)}>Update</Button></div>
              <div className="mt-3 flex items-baseline justify-between text-[13px]"><span className="text-dim"><span className="num text-ink">{s.available}</span> of <span className="num">{s.capacity}</span> free</span><span className="text-xs text-faint">Updated {ago(s.updatedAt)}</span></div>
              <div className="mt-2"><Meter value={1 - s.available / s.capacity} label={`${s.name} occupancy`} color={s.available / s.capacity < 0.15 ? 'var(--color-high)' : undefined} /></div>
              {s.accessibility.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{s.accessibility.map((a) => <li key={a}><Tag>{a}</Tag></li>)}</ul>}
            </li>))}</ul>
        )}</Load>
        <div className="relative h-[60dvh] min-h-[400px] overflow-hidden rounded-lg lg:sticky lg:top-20"><OpsMap label="Shelters" className="absolute inset-0" zoom={13.5} hazards={o.data?.hazards} shelters={list} selected={chosen ? { kind: 'shelter', id: chosen.id } : null} focus={chosen?.location ?? null} onSelect={(s) => s.kind === 'shelter' && setSel(s.id)} /></div>
      </div>
      {edit && <ShelterDialog s={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}
function ShelterDialog({ s, onClose }: { s: Shelter; onClose: () => void }) {
  const [available, setAvailable] = useState(String(s.available)), [status, setStatus] = useState<'open' | 'closed'>(s.status === 'closed' ? 'closed' : 'open'), n = Number(available)
  const save = useAct(() => api(`/shelters/${s.id}`, { method: 'PATCH', body: { available: n, status } }), 'Shelter updated', ['shelters', 'analytics'])
  const bad = !Number.isInteger(n) || n < 0 || n > s.capacity
  return (
    <Dialog open onClose={onClose} title={`Update ${s.name}`} footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look="solid" disabled={bad} busy={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })}>Save</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Input label="Places free" type="number" inputMode="numeric" min={0} max={s.capacity} value={available} onChange={(e) => setAvailable(e.target.value)} error={bad ? `Enter a whole number from 0 to ${s.capacity}` : undefined} hint={`Capacity ${s.capacity}. At 0 the shelter shows as full.`} />
        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as 'open' | 'closed')}><option value="open">Open</option><option value="closed">Closed</option></Select>
      </div>
    </Dialog>
  )
}

/* -------------------------------------------------------------- responders */
export function Responders() {
  const q = useResponders(), dep = useDeployments(), o = useOverview(), [show, setShow] = useState<'all' | 'available' | 'assigned' | 'off_duty'>('all'), [sel, setSel] = useState<string | null>(null), [drawer, setDrawer] = useState<string | null>(null)
  const all = q.data?.items ?? [], list = useMemo(() => all.filter((r) => show === 'all' || r.availability === show), [all, show]), chosen = all.find((r) => r.id === sel)
  const avail = useAct((v: { id: string; availability: 'available' | 'off_duty' }) => api(`/responders/${v.id}/availability`, { method: 'PATCH', body: { availability: v.availability } }), 'Availability updated', ['responders', 'analytics'])
  const count = (a: string) => all.filter((r) => r.availability === a).length
  return (
    <div className="pt-2">
      <PageHead over="Responders" title="Who is free, who is moving." note="Assignments are made from an incident or by approving the triage agent's recommendation. Positions are the last one each responder's device reported.">
        <Segments label="Filter responders" value={show} onChange={setShow} options={[{ value: 'all', label: 'All', count: all.length }, { value: 'available', label: 'Free', count: count('available') }, { value: 'assigned', label: 'Assigned', count: count('assigned') }, { value: 'off_duty', label: 'Off duty', count: count('off_duty') }]} />
      </PageHead>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel bodyClass="-mx-4 -mb-4">
          <Load q={q} rows={6} empty={<Empty icon={Users} title="No responders registered" />}>{() => list.length === 0 ? <Empty icon={Users} title="Nobody in this group" /> : (
            <ul>{list.map((r) => <li key={r.id} className={cx('flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0', r.id === sel && 'bg-raised/60')}>
              <Dot color={r.availability === 'available' ? '#6fb6d6' : r.availability === 'assigned' ? '#e5c66b' : '#828e85'} />
              <button type="button" onClick={() => setSel(r.id)} className="min-w-0 flex-1 text-left"><span className="flex flex-wrap items-center gap-2">{r.name}{r.isSimulated && <SimTag />}</span><span className="block text-xs text-faint">{r.team ?? 'No team'}, {r.role}. {r.locationAt ? `Position ${ago(r.locationAt)}` : 'No position yet'}</span></button>
              {r.assignment ? <Button size="sm" onClick={() => setDrawer(r.assignment!.incidentId)}>{refOf(r.assignment.incidentId)}, {r.assignment.status.replace('_', ' ')}</Button>
                : <Button size="sm" look="ghost" busy={avail.isPending && avail.variables?.id === r.id} onClick={() => avail.mutate({ id: r.id, availability: r.availability === 'available' ? 'off_duty' : 'available' })}>{r.availability === 'available' ? 'Set off duty' : 'Set available'}</Button>}
            </li>)}</ul>
          )}</Load>
        </Panel>
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <div className="relative h-[380px] overflow-hidden rounded-lg"><OpsMap label="Responder positions" className="absolute inset-0" zoom={13.5} hazards={o.data?.hazards} responders={all} selected={chosen ? { kind: 'responder', id: chosen.id } : null} focus={chosen?.location ?? null} onSelect={(s) => s.kind === 'responder' && setSel(s.id)} /></div>
          <Panel title="Recent deployments">
            <Load q={dep} rows={4} empty={<p className="text-dim">No responder has been assigned yet.</p>}>{(d) => (
              <ul className="-mx-2 grid max-h-[420px] overflow-y-auto">{d.items.map((x: { id: string; name: string; team: string | null; status: string; incidentId: string; area: string; category: Category; priority: Priority | null; isSimulated: boolean; updatedAt: string }) => <li key={x.id}><button type="button" onClick={() => setDrawer(x.incidentId)} className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-raised">
                <PriorityTag priority={x.priority} /><span className="min-w-0 flex-1"><span className="block truncate">{x.name} to {CATEGORY_LABEL[x.category]}, {x.area}</span><span className="block text-xs text-faint">{x.team}, {x.status.replace('_', ' ')}, {ago(x.updatedAt)}</span></span>{x.isSimulated && <SimTag />}</button></li>)}</ul>
            )}</Load>
          </Panel>
        </div>
      </div>
      <IncidentDrawer id={drawer} onClose={() => setDrawer(null)} />
    </div>
  )
}
