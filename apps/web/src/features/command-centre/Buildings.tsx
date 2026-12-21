import { BuildingInput, EXIT_KINDS, EXIT_STATUSES, type Building } from '@safesos/shared/vision'
import { useQuery } from '@tanstack/react-query'
import { Building2, DoorOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Empty, IconButton, Load, PageHead, Panel, SimTag, Tag } from '../../components/ui/core.tsx'
import { Input, Select, Textarea } from '../../components/ui/form.tsx'
import { Dialog, toast, toastError } from '../../components/ui/overlay.tsx'
import { api } from '../../lib/api.ts'
import { ago } from '../../lib/format.ts'
import { queryClient } from '../../lib/live.ts'
import { useAct } from './kit.tsx'

const KIND: Record<(typeof EXIT_KINDS)[number], string> = { primary: 'Main exit', secondary: 'Other exit', fire_door: 'Fire door', emergency_stair: 'Emergency stairs' }
const STATUS: Record<(typeof EXIT_STATUSES)[number], string> = { open: 'Open', obstructed: 'Obstructed', restricted: 'Restricted, never offered', unknown: 'Condition unknown' }
const uid = () => crypto.randomUUID().slice(0, 8)

/** The only source of indoor exits. What a camera sees never changes these records. */
export function Buildings() {
  const q = useQuery({ queryKey: ['buildings'], queryFn: () => api<{ items: Building[] }>('/buildings') }), [edit, setEdit] = useState<Building | 'new' | null>(null)
  return (
    <div className="pt-2">
      <PageHead over="Buildings" title="Exits people can rely on." note="The Vision copilot reads exits from here and nowhere else. Enter only what someone has checked on site, and mark a door obstructed as soon as you hear of it."><Button look="solid" icon={Plus} onClick={() => setEdit('new')}>Add building</Button></PageHead>
      <Load q={q} rows={4} isEmpty={(d) => !d.items.length} empty={<Panel><Empty icon={Building2} title="No buildings registered">Until a building is added, the copilot tells people it does not know where the exits are.</Empty></Panel>}>{(d) => (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">{d.items.map((b) => (
          <li key={b.id} className="panel p-4">
            <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 text-[15px]">{b.name}{b.isSimulated && <SimTag>Drill</SimTag>}<Tag tone={b.verification === 'verified' ? 'good' : 'warn'}>{b.verification === 'verified' ? 'Verified' : 'Not verified'}</Tag></p><p className="text-[13px] text-dim">{b.address || 'No address'}. Updated {ago(b.updatedAt)}</p></div><Button size="sm" look="ghost" icon={Pencil} onClick={() => setEdit(b)}>Edit</Button></div>
            <ul className="mt-3 grid gap-1.5 text-[13px]">{b.exits.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-2"><DoorOpen className="size-4 text-faint" aria-hidden />{e.name}<span className="text-faint">{b.floors.find((f) => f.id === e.floor)?.label}{e.leadsTo && `, to ${e.leadsTo}`}</span>{e.status !== 'open' && <Tag tone={e.status === 'unknown' ? 'warn' : 'bad'}>{STATUS[e.status]}</Tag>}{e.accessible && <Tag>Step-free</Tag>}</li>)}{!b.exits.length && <li className="text-faint">No exits entered</li>}</ul>
            <p className="mt-3 text-xs text-faint">{b.floors.length} floors, {b.plans.length} floor plans, {b.assemblyPoints.length} assembly points</p>
          </li>))}</ul>
      )}</Load>
      {edit && <Editor b={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

const BLANK: Omit<BuildingInput, 'location'> = { name: '', address: '', floors: [{ id: 'G', label: 'Ground floor', rooms: [], stairs: [], corridors: [] }], exits: [], assemblyPoints: [], restrictedAreas: [], accessibility: '', verification: 'unverified' }
const Group = ({ title, add, children }: { title: string; add: () => void; children: ReactNode }) => <fieldset className="grid gap-2 rounded-lg bg-raised/50 p-3"><legend className="px-1 text-[13px] text-dim">{title}</legend>{children}<div><Button size="sm" icon={Plus} onClick={add}>Add</Button></div></fieldset>

function Editor({ b, onClose }: { b: Building | null; onClose: () => void }) {
  const [v, set] = useState<Omit<BuildingInput, 'location'> & { location: BuildingInput['location'] | null }>(b ? { name: b.name, address: b.address, floors: b.floors, exits: b.exits, assemblyPoints: b.assemblyPoints, restrictedAreas: b.restrictedAreas, accessibility: b.accessibility, verification: b.verification, location: b.location } : { ...BLANK, location: null })
  const [plans, setPlans] = useState(b?.plans ?? []), [error, setError] = useState<string | null>(null), [shown, setShown] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShown(true), 400); return () => clearTimeout(t) }, [])      // a map measured while the dialog slides in would misplace clicks
  const save = useAct((body: BuildingInput) => api<Building>(b ? `/buildings/${b.id}` : '/buildings', { method: b ? 'PUT' : 'POST', body }), 'Building saved', ['buildings'])
  const change = <K extends 'floors' | 'exits' | 'assemblyPoints' | 'restrictedAreas'>(k: K, i: number, patch: Partial<BuildingInput[K][number]>) => set({ ...v, [k]: v[k].map((x, n) => (n === i ? { ...x, ...patch } : x)) })
  const drop = (k: 'floors' | 'exits' | 'assemblyPoints' | 'restrictedAreas', i: number) => set({ ...v, [k]: (v[k] as unknown[]).filter((_, n) => n !== i) })
  const submit = () => {
    const r = BuildingInput.safeParse({ ...v, address: v.address || null, accessibility: v.accessibility || null })
    if (!v.location) return setError('Click the map to place the building.')
    if (!r.success) { const x = r.error.issues[0]; return setError(`${x.path.join(' ')}: ${x.message}`) }
    setError(null); save.mutate(r.data, { onSuccess: onClose })
  }
  const upload = async (floor: string, f?: File) => {
    if (!f || !b) return
    try { await api(`/buildings/${b.id}/plans/${encodeURIComponent(floor)}`, { method: 'PUT', raw: f }); setPlans([...new Set([...plans, floor])]); void queryClient.invalidateQueries({ queryKey: ['buildings'] }); toast('Floor plan saved') } catch (e) { toastError(e) }
  }
  const floorPick = (value: string, onChange: (id: string) => void) => <Select label="Floor" hideLabel value={value} onChange={(e) => onChange(e.target.value)}>{v.floors.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</Select>
  return (
    <Dialog open onClose={onClose} wide title={b ? `Edit ${b.name}` : 'Add building'} footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look="solid" busy={save.isPending} onClick={submit}>Save building</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {error && <p role="alert" className="rounded-md bg-critical/12 p-3 text-[13px] text-[#f59a94]">{error}</p>}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2"><Input label="Name" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /><Input label="Address" value={v.address ?? ''} onChange={(e) => set({ ...v, address: e.target.value })} /></div>
        <div><p className="mb-1.5 text-[13px] text-dim">Position. Click the map to set it.</p><div className="relative h-56 overflow-hidden rounded-lg bg-bg">{shown && <OpsMap label="Building position" className="absolute inset-0" zoom={16} center={v.location ? [v.location.lat, v.location.lng] : undefined} me={v.location} onMapClick={(p) => set({ ...v, location: p })} />}</div></div>
        <Group title="Floors" add={() => set({ ...v, floors: [...v.floors, { id: uid(), label: `Floor ${v.floors.length}`, rooms: [], stairs: [], corridors: [] }] })}>
          {v.floors.map((f, i) => (
            <div key={f.id} className="flex flex-wrap items-end gap-2"><Input className="min-w-36 flex-1" label="Floor name" value={f.label} onChange={(e) => change('floors', i, { label: e.target.value })} />
              <Input className="min-w-36 flex-1" label="Stairs, separated by commas" value={f.stairs.map((s) => s.name).join(',')} onChange={(e) => change('floors', i, { stairs: e.target.value ? e.target.value.split(',').map((name, n) => ({ id: f.stairs[n]?.id ?? uid(), accessible: f.stairs[n]?.accessible ?? false, servesFloors: f.stairs[n]?.servesFloors ?? [], name })) : [] })} />
              {b && <label className="flex h-11 cursor-pointer items-center gap-2 rounded-md border border-line2 px-3 text-[13px] hover:bg-raised"><Upload className="size-4" aria-hidden />{plans.includes(f.id) ? 'Replace plan' : 'Upload plan'}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => void upload(f.id, e.target.files?.[0])} /></label>}
              <IconButton label={`Remove ${f.label}`} icon={Trash2} disabled={v.floors.length < 2} onClick={() => drop('floors', i)} /></div>))}
          {!b && <p className="text-xs text-faint">Save the building first, then edit it to add floor plan images.</p>}
        </Group>
        <Group title="Exits" add={() => set({ ...v, exits: [...v.exits, { id: uid(), name: '', floor: v.floors[0].id, kind: 'primary', leadsTo: '', accessible: false, status: 'unknown' }] })}>
          {v.exits.map((e, i) => (
            <div key={e.id} className="grid gap-2 border-b border-line pb-3 last:border-0 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Input label="Exit name" hideLabel placeholder="Exit name" value={e.name} onChange={(x) => change('exits', i, { name: x.target.value })} />{floorPick(e.floor, (floor) => change('exits', i, { floor }))}
              <Input label="Leads to" hideLabel placeholder="Leads to" value={e.leadsTo} onChange={(x) => change('exits', i, { leadsTo: x.target.value })} /><IconButton label={`Remove ${e.name || 'exit'}`} icon={Trash2} onClick={() => drop('exits', i)} />
              <Select label="Kind" hideLabel value={e.kind} onChange={(x) => change('exits', i, { kind: x.target.value as typeof e.kind })}>{EXIT_KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select>
              <Select label="Condition" hideLabel value={e.status} onChange={(x) => change('exits', i, { status: x.target.value as typeof e.status })}>{EXIT_STATUSES.map((k) => <option key={k} value={k}>{STATUS[k]}</option>)}</Select>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={e.accessible} onChange={(x) => change('exits', i, { accessible: x.target.checked })} />Step-free</label>
            </div>))}
        </Group>
        <Group title="Assembly points" add={() => set({ ...v, assemblyPoints: [...v.assemblyPoints, { id: uid(), name: '' }] })}>
          {v.assemblyPoints.map((a, i) => <div key={a.id} className="flex gap-2"><Input className="flex-1" label="Assembly point" hideLabel placeholder="Name" value={a.name} onChange={(e) => change('assemblyPoints', i, { name: e.target.value })} /><IconButton label="Remove assembly point" icon={Trash2} onClick={() => drop('assemblyPoints', i)} /></div>)}
        </Group>
        <Group title="Areas nobody should enter" add={() => set({ ...v, restrictedAreas: [...v.restrictedAreas, { id: uid(), floor: v.floors[0].id, name: '', reason: '' }] })}>
          {v.restrictedAreas.map((a, i) => <div key={a.id} className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]"><Input label="Area" hideLabel placeholder="Area" value={a.name} onChange={(e) => change('restrictedAreas', i, { name: e.target.value })} />{floorPick(a.floor, (floor) => change('restrictedAreas', i, { floor }))}<Input label="Reason" hideLabel placeholder="Reason" value={a.reason} onChange={(e) => change('restrictedAreas', i, { reason: e.target.value })} /><IconButton label="Remove area" icon={Trash2} onClick={() => drop('restrictedAreas', i)} /></div>)}
        </Group>
        <Textarea label="Accessibility notes" value={v.accessibility ?? ''} onChange={(e) => set({ ...v, accessibility: e.target.value })} />
        <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={v.verification === 'verified'} onChange={(e) => set({ ...v, verification: e.target.checked ? 'verified' : 'unverified' })} />These exits were checked on site. People are told the record is not verified until this is ticked.</label>
      </div>
    </Dialog>
  )
}
