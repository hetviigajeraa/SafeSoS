import type { LatLng } from '@safesos/shared'
import { ALERT_SEVERITIES, BroadcastInput, DISASTER_LABEL, DISASTER_TYPES, SEVERITY_LABEL, SEVERITY_MEANS, STARTER_INSTRUCTIONS, type AlertSeverity, type Broadcast, type BroadcastStatus, type DisasterType } from '@safesos/shared/broadcast'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CloudOff, FileSignature, RadioTower, Send, Trash2, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Empty, Load, PageHead, Panel, Segments, SimTag, Tag } from '../../components/ui/core.tsx'
import { Input, Select, Textarea } from '../../components/ui/form.tsx'
import { Dialog, toast, toastError } from '../../components/ui/overlay.tsx'
import { api, ApiFailure } from '../../lib/api.ts'
import { ago, km, stamp } from '../../lib/format.ts'
import { queryClient } from '../../lib/live.ts'
import { MeshDemo } from '../broadcast/Mesh.tsx'
import type { Outgoing } from '../broadcast/store.ts'
import { discardOutgoing, prepareBroadcast, syncWarnings, useWarnings } from '../broadcast/sync.ts'
import { AlertCard, SEVERITY_COLOR } from '../broadcast/Warning.tsx'
import { useAct } from './kit.tsx'

const STATUS: Record<BroadcastStatus, [string, 'good' | 'warn' | 'bad' | 'neutral']> = { awaiting_confirmation: ['Not sent. Needs confirmation', 'warn'], active: ['Active', 'good'], expired: ['Expired', 'neutral'], cancelled: ['Cancelled', 'neutral'], discarded: ['Discarded', 'neutral'] }
const COUNTS = [['pending', 'Pending', 'Matched, but no device has collected it yet'], ['sent', 'Sent', 'Handed to a device that has not confirmed yet'], ['delivered', 'Delivered', 'A device stored it, checked it and confirmed'], ['expired', 'Expired', 'The alert ended before any device confirmed']] as const
type Reply = { items: Broadcast[]; withoutLocation: number; canSend: boolean; twoPerson: boolean; cachedAt?: string }

export function BroadcastCentre() {
  const [tab, setTab] = useState<'alerts' | 'mesh'>('alerts'), [writing, setWriting] = useState(false), [review, setReview] = useState<Broadcast | null>(null), [stop, setStop] = useState<Broadcast | null>(null)
  const q = useQuery({ queryKey: ['broadcasts'], queryFn: () => api<Reply>('/broadcasts', { offline: true }), refetchInterval: 30_000 }), outgoing = useWarnings((s) => s.outgoing)
  return (
    <div className="pt-2">
      <PageHead over="Emergency Broadcast Centre" title="Warn people in one area." note="Alerts go to registered SafeSOS users whose saved home, or current position, is inside the area. They arrive while SafeSOS is open and connected. This is not SMS, push or cell broadcast.">{tab === 'alerts' && <Button look="solid" icon={RadioTower} onClick={() => setWriting(true)}>Create alert</Button>}</PageHead>
      <Segments label="Section" value={tab} onChange={setTab} options={[{ value: 'alerts', label: 'Alerts' }, { value: 'mesh', label: 'Offline SOS mesh (simulation)' }]} className="mb-4" />
      {tab === 'mesh' ? <MeshDemo /> : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {q.data?.canSend === false && <p role="alert" className="rounded-md bg-critical/12 p-3 text-[13px] text-[#f59a94]">This server has no signing key, so alerts can be written but not sent. An administrator must set BROADCAST_SIGNING_KEY.</p>}
          {outgoing.length > 0 && <Waiting items={outgoing} />}
          <Load q={q} rows={3} isEmpty={(d) => !d.items.length} empty={<Panel><Empty icon={RadioTower} title="No alerts yet">Create one, check the preview, then confirm it. Nothing is sent until you confirm.</Empty></Panel>}>{(d) => <>
            {d.cachedAt && <p className="flex items-center gap-2 text-[13px] text-moderate"><WifiOff className="size-4" aria-hidden />The server cannot be reached. These figures are from {ago(d.cachedAt)}.</p>}
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">{d.items.map((a) => <Row key={a.id} a={a} onReview={() => setReview(a)} onStop={() => setStop(a)} />)}</ul>
            <Panel title="How to read the figures"><dl className="grid gap-2 text-[13px] sm:grid-cols-2">{COUNTS.map(([k, label, means]) => <div key={k}><dt>{label}</dt><dd className="text-dim">{means}.</dd></div>)}</dl>{d.withoutLocation > 0 && <p className="mt-3 text-[13px] text-dim">{d.withoutLocation} registered {d.withoutLocation === 1 ? 'account has' : 'accounts have'} no saved home. An alert reaches them only if SafeSOS already knows their position while they are inside the area.</p>}</Panel>
          </>}</Load>
        </div>
      )}
      {writing && <Compose onClose={() => setWriting(false)} onSaved={(a) => { setWriting(false); if (a) setReview(a) }} />}
      {review && <Review a={review} twoPerson={!!q.data?.twoPerson} onClose={() => setReview(null)} />}
      {stop && <Stop a={stop} onClose={() => setStop(null)} />}
    </div>
  )
}

const Title = ({ type, severity }: { type: DisasterType; severity: AlertSeverity }) => <span className="flex items-center gap-2 text-[15px]"><span className="h-4 w-1 rounded-full" style={{ background: SEVERITY_COLOR[severity] }} aria-hidden />{DISASTER_LABEL[type]}: {SEVERITY_LABEL[severity]}</span>

function Row({ a, onReview, onStop }: { a: Broadcast; onReview: () => void; onStop: () => void }) {
  const c = a.content, [label, tone] = STATUS[a.status], waiting = a.status === 'awaiting_confirmation'
  return (
    <li className="panel p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2"><Title type={c.disasterType} severity={c.severity} /><Tag tone={tone}>{label}</Tag>{c.drill && <SimTag>Drill</SimTag>}{a.queuedOffline && <Tag icon={CloudOff}>Written offline</Tag>}{a.signed && <Tag icon={FileSignature}>Signed</Tag>}</p><p className="mt-1 text-[13px] text-dim">{c.areaName}, within {km(c.radiusM)}</p></div>
        {waiting ? <div className="flex gap-2"><Button size="sm" look="ghost" onClick={onStop}>Discard</Button><Button size="sm" look="solid" onClick={onReview}>Review and send</Button></div> : a.status === 'active' && <Button size="sm" onClick={onStop}>Cancel alert</Button>}
      </div>
      <p className="mt-3 break-words">{c.message}</p>
      {!waiting && <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md bg-line sm:grid-cols-4">{COUNTS.map(([k, name, means]) => <div key={k} title={means} className="bg-surface px-3 py-2.5"><dt className="text-xs text-dim">{name}</dt><dd className="figure mt-1 text-2xl">{a.counts[k]}</dd></div>)}</dl>}
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-faint">{waiting ? <><span>Written by {a.createdBy}, {ago(a.createdAt)}</span><span>{a.wouldReach} {a.wouldReach === 1 ? 'person' : 'people'} in the area now</span></> : <><span>{a.counts.matched} matched, {a.counts.seen} marked it as read</span><span>Sent by {a.issuedBy}, {a.issuedAt && stamp(a.issuedAt)}</span></>}<span>{a.status === 'expired' ? 'Expired' : 'Expires'} {stamp(c.expiresAt)}</span>{a.cancelReason && <span>Reason: {a.cancelReason}</span>}</p>
    </li>
  )
}

function Waiting({ items }: { items: Outgoing[] }) {
  return <Panel title="On this device only" aside={<Button size="sm" onClick={() => void syncWarnings()}>Try now</Button>}>
    <p className="mb-3 text-[13px] text-dim">Nobody has received these. They go to the server when the connection returns, and you confirm them there before they are sent.</p>
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{items.map((o) => <li key={o.key} className="flex flex-wrap items-center gap-3 rounded-md bg-raised/60 p-3"><span className="min-w-0 flex-1"><Title type={o.input.disasterType} severity={o.input.severity} /><span className="block text-[13px] text-dim">{o.input.areaName}, written {ago(o.createdAt)}. Expires {stamp(o.input.expiresAt)}</span>{o.error && <span role="alert" className="block text-[13px] text-[#f59a94]">{o.error}</span>}</span><Tag tone={o.state === 'refused' ? 'bad' : 'warn'}>{o.state === 'refused' ? 'Not accepted' : 'Waiting for a connection'}</Tag><Button size="sm" look="ghost" icon={Trash2} onClick={() => void discardOutgoing(o.key)}>Delete</Button></li>)}</ul>
  </Panel>
}

const LASTS: [number, string][] = [[30, '30 minutes'], [60, '1 hour'], [180, '3 hours'], [360, '6 hours'], [720, '12 hours'], [1440, '24 hours'], [2880, '48 hours']]
function Compose({ onClose, onSaved }: { onClose: () => void; onSaved: (a: Broadcast | null) => void }) {
  const [v, set] = useState({ disasterType: 'flood' as DisasterType, severity: 'warning' as AlertSeverity, areaName: '', center: null as LatLng | null, radiusM: 2000, message: '', instructions: STARTER_INSTRUCTIONS.flood.join('\n'), lasts: 180, drill: false })
  const [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [shown, setShown] = useState(false), [key] = useState(() => crypto.randomUUID())
  useEffect(() => { const t = setTimeout(() => setShown(true), 400); return () => clearTimeout(t) }, [])      // a map measured while the dialog slides in would misplace clicks
  const type = (disasterType: DisasterType) => set({ ...v, disasterType, instructions: v.instructions === STARTER_INSTRUCTIONS[v.disasterType].join('\n') ? STARTER_INSTRUCTIONS[disasterType].join('\n') : v.instructions })
  const submit = async () => {
    const { lasts, center, ...rest } = v
    const r = BroadcastInput.safeParse({ ...rest, idempotencyKey: key, center: center ?? undefined, instructions: v.instructions.split('\n').map((x) => x.trim()).filter(Boolean), expiresAt: new Date(Date.now() + lasts * 60_000).toISOString() })
    if (!r.success) { const e: Record<string, string> = {}; for (const i of r.error.issues) e[String(i.path[0])] ??= i.path[0] === 'center' ? 'Click the map to set the centre of the area.' : i.message; return setErrors(e) }
    setErrors({}); setBusy(true)
    try { const a = await prepareBroadcast(r.data); if (!a) toast('Saved on this device. Nobody has received it yet.', 'info'); void queryClient.invalidateQueries({ queryKey: ['broadcasts'] }); onSaved(a) }
    catch (e) { if (e instanceof ApiFailure && Object.keys(e.fields).length) setErrors(e.fields); else toastError(e) } finally { setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} wide title="Create emergency alert" footer={<><Button look="ghost" onClick={onClose}>Close</Button><Button look="solid" busy={busy} onClick={() => void submit()}>Continue to preview</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <Select label="Disaster type" value={v.disasterType} onChange={(e) => type(e.target.value as DisasterType)}>{DISASTER_TYPES.map((t) => <option key={t} value={t}>{DISASTER_LABEL[t]}</option>)}</Select>
          <Select label="Severity" value={v.severity} onChange={(e) => set({ ...v, severity: e.target.value as AlertSeverity })}>{ALERT_SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}: {SEVERITY_MEANS[s].toLowerCase()}</option>)}</Select>
          <Input label="Affected area" placeholder="Bandra East, near the Mithi river" value={v.areaName} error={errors.areaName} onChange={(e) => set({ ...v, areaName: e.target.value })} />
          <Select label="Expires after" value={v.lasts} error={errors.expiresAt} onChange={(e) => set({ ...v, lasts: +e.target.value })}>{LASTS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</Select>
        </div>
        <div><p className="mb-1.5 text-[13px] text-dim">Click the map to set the centre of the area.</p><div className="relative h-56 overflow-hidden rounded-lg bg-bg">{shown && <OpsMap label="Affected area" className="absolute inset-0" zoom={12.5} pin={v.center} pinRadiusM={v.radiusM} onPin={(center) => set({ ...v, center })} onMapClick={(center) => set({ ...v, center })} />}</div>
          {errors.center && <p role="alert" className="mt-1.5 text-[13px] text-[#f59a94]">{errors.center}</p>}
          <label className="mt-3 grid gap-1.5 text-[13px] text-dim"><span className="flex justify-between">Distance from the centre<span className="text-ink">{km(v.radiusM)}</span></span><input type="range" min={200} max={25_000} step={100} value={v.radiusM} onChange={(e) => set({ ...v, radiusM: +e.target.value })} /></label></div>
        <Textarea label="Message" maxLength={600} value={v.message} error={errors.message} hint={`${v.message.length} of 600. Say what is happening and where. Links are not allowed.`} onChange={(e) => set({ ...v, message: e.target.value })} />
        <Textarea label="Safety instructions, one per line" rows={5} value={v.instructions} error={errors.instructions} hint="Suggested for this disaster type. Check that each one fits the situation." onChange={(e) => set({ ...v, instructions: e.target.value })} />
        <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" className="mt-0.5" checked={v.drill} onChange={(e) => set({ ...v, drill: e.target.checked })} />This is a drill. The alert is marked as practice on every phone.</label>
      </div>
    </Dialog>
  )
}

function Review({ a, twoPerson, onClose }: { a: Broadcast; twoPerson: boolean; onClose: () => void }) {
  const [typed, setTyped] = useState(''), blocked = twoPerson && a.mine
  const send = useMutation({ mutationFn: () => api<Broadcast>(`/broadcasts/${a.id}/confirm`, { body: { areaName: typed } }), onSuccess: (r) => { toast(`Alert is active. ${r.counts.matched} matched.`); void queryClient.invalidateQueries({ queryKey: ['broadcasts'] }); onClose() }, onError: toastError })
  return (
    <Dialog open onClose={onClose} wide title="Check, then send" footer={<><Button look="ghost" onClick={onClose}>Send later</Button><Button look="danger" icon={Send} busy={send.isPending} disabled={blocked || typed.trim().toLowerCase() !== a.content.areaName.toLowerCase()} onClick={() => send.mutate()}>{a.content.drill ? 'Send drill alert' : 'Send official alert'}</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="text-dim">This is what people will see. {a.wouldReach} registered {a.wouldReach === 1 ? 'person has a saved home' : 'people have a saved home'} inside the area now.</p>
        <AlertCard c={a.content} lang="en" />
        {!a.content.drill && <p className="text-[13px] text-moderate">This is not marked as a drill. People will treat it as a real emergency.</p>}
        {blocked ? <p role="alert" className="text-[13px] text-moderate">Another authorised officer must confirm an alert that you wrote.</p> : <Input label={`To confirm, type the affected area: ${a.content.areaName}`} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />}
      </div>
    </Dialog>
  )
}

function Stop({ a, onClose }: { a: Broadcast; onClose: () => void }) {
  const [reason, setReason] = useState(''), active = a.status === 'active'
  const act = useAct(() => api(`/broadcasts/${a.id}/cancel`, { body: { reason } }), active ? 'Alert cancelled' : 'Alert discarded', ['broadcasts'])
  return (
    <Dialog open onClose={onClose} title={active ? 'Cancel this alert?' : 'Discard this alert?'} footer={<><Button look="ghost" onClick={onClose}>Keep it</Button><Button look="danger" busy={act.isPending} disabled={reason.trim().length < 5} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>{active ? 'Cancel alert' : 'Discard alert'}</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4"><p className="text-dim">{active ? 'Devices that have it show it as cancelled the next time they connect. A phone that stays offline keeps showing it until it expires.' : 'It was never sent, so nobody will notice.'}</p><Textarea label="Reason" hint={active ? 'People will see this.' : 'Kept in the audit log.'} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
    </Dialog>
  )
}
