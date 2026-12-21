import { CATEGORY_LABEL, STATUS_LABEL, type Incident, type Responder } from '@safesos/shared'
import { useQuery } from '@tanstack/react-query'
import { Bell, CircleCheck, LocateFixed, LogOut, MapPin, Navigation, Phone } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { locate, useGeo } from '../../app/ui.ts'
import { AreaSwitch } from '../../components/ui/areas.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { Button, Empty, Failed, Loading, PageHead, Panel, PriorityTag, SimTag, StatusTag, Switch, Tag } from '../../components/ui/core.tsx'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Confirm, toast } from '../../components/ui/overlay.tsx'
import { api, signOut } from '../../lib/api.ts'
import { ago, cx } from '../../lib/format.ts'
import { useIncident, useMe, useNotifications, useOverview } from '../../lib/live.ts'
import { ConnectionPill } from '../citizen/Shell.tsx'
import { refOf, useAct } from '../command-centre/kit.tsx'

const useMine = () => useQuery({ queryKey: ['me-responder'], queryFn: () => api<{ responder: Responder; incidents: Incident[] }>('/responders/me'), refetchInterval: 60_000 })

function Assignment({ id, me }: { id: string; me: Responder }) {
  const q = useIncident(id), d = q.data, i = d?.incident, [note, setNote] = useState('')
  const move = useAct((status: string) => api(`/incidents/${id}/status`, { method: 'PATCH', body: { status, ...(note.trim() && { note: note.trim() }) } }), 'Status sent. The command centre and the reporter see it.', ['incidents', 'me-responder'])
  if (!d) return q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading rows={3} />
  const open = !['resolved', 'rejected'].includes(i!.status)
  return (
    <motion.article layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="panel grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_320px]">
      <div className="grid content-start gap-3">
        <div className="flex flex-wrap items-center gap-2"><span className="num text-[13px] text-dim">{refOf(i!.id)}</span><PriorityTag priority={i!.priority} confirmed={i!.priorityConfirmed} /><StatusTag status={i!.status} />{i!.isSimulated && <SimTag>Drill</SimTag>}</div>
        <h2 className="text-2xl">{CATEGORY_LABEL[i!.category]}, {i!.area}</h2>
        <p className="break-words text-dim">{i!.description || 'No description was given.'}</p>
        <p className="text-[13px]">{i!.peopleCount} {i!.peopleCount === 1 ? 'person' : 'people'}{i!.medicalNeed && <span className="text-high">, needs medical care</span>}. Reported {ago(i!.createdAt)}.</p>
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${i!.location.lat},${i!.location.lng}`} target="_blank" rel="noreferrer" className="inline-flex h-10 w-fit items-center gap-2 rounded-md bg-raised px-4 text-[13px] hover:bg-[#2b392f]"><Navigation className="size-4" aria-hidden />Directions in maps app</a>
        {open && d.nextStatuses.length > 0 && <div className="grid gap-2 border-t border-line pt-3">
          <p className="text-xs text-faint">Update your status</p>
          <div className="flex flex-wrap gap-2">{d.nextStatuses.map((s) => <Button key={s} look={s === 'resolved' ? 'accent' : 'solid'} size="lg" busy={move.isPending && move.variables === s} onClick={() => move.mutate(s)}>{STATUS_LABEL[s]}</Button>)}</div>
          <input aria-label="Note for the command centre" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional note: what you found, what you need" className="h-10 rounded-md border border-line2 bg-bg px-3 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" />
        </div>}
      </div>
      <OpsMap label="Incident location" className="h-60 rounded-md md:h-full" center={[i!.location.lat, i!.location.lng]} zoom={15} incidents={[i!]} me={me.location} fit={me.location ? [[me.location.lat, me.location.lng], [i!.location.lat, i!.location.lng]] : undefined} />
    </motion.article>
  )
}

export function ResponderHome() {
  const me = useMe(), q = useMine(), o = useOverview(), notes = useNotifications(), geo = useGeo(), [leaving, setLeaving] = useState(false)
  const r = q.data?.responder, open = (q.data?.incidents ?? []).filter((i) => !['resolved', 'rejected'].includes(i.status)), done = (q.data?.incidents ?? []).filter((i) => i.status === 'resolved')
  const avail = useAct((availability: 'available' | 'off_duty') => api(`/responders/${r!.id}/availability`, { method: 'PATCH', body: { availability } }), 'Availability updated', ['me-responder'])
  const share = async () => {
    const g = await locate()
    if (!g.at) return toast('Your device could not share its location. Allow location for this site.', 'error')
    try { await api(`/responders/${r!.id}/location`, { method: 'PATCH', body: { lat: g.at.lat, lng: g.at.lng } }); toast('Position shared with the command centre'); void q.refetch() } catch (e) { toast(e instanceof Error ? e.message : 'Position not sent', 'error') }
  }
  return (
    <div className="lg:p-3">
      <div className="frame min-h-dvh lg:min-h-[calc(100dvh-1.5rem)] lg:rounded-xl">
        <header className="sticky top-0 z-(--z-nav) flex h-16 items-center gap-2 bg-bg/86 px-4 backdrop-blur-md sm:px-6 lg:rounded-t-xl lg:px-8">
          <span className="mr-auto flex items-center gap-3"><Logo /><span className="hidden text-xs text-faint sm:inline">Responder</span><AreaSwitch className="hidden lg:flex" /></span>
          <ConnectionPill /><button type="button" onClick={() => setLeaving(true)} aria-label="Sign out" className="grid size-9 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"><LogOut className="size-4" aria-hidden /></button>
        </header>
        <AreaSwitch className="mx-4 mb-4 flex sm:mx-6 lg:hidden" />
        <main id="main" className="mx-auto max-w-6xl px-4 pt-2 pb-12 sm:px-6 lg:px-8">
          <PageHead over={`${me.profile.fullName.split(' ')[0]},`} title={!r ? 'loading your assignments.' : open.length ? `${open.length} assignment${open.length > 1 ? 's' : ''} open.` : r.availability === 'available' ? 'you are free for the next call.' : 'you are off duty.'} />
          {q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : !r ? <Loading rows={4} /> : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="grid content-start gap-4">
                {open.length ? open.map((i) => <Assignment key={i.id} id={i.id} me={r} />) : <Panel><Empty icon={CircleCheck} title="No open assignments">The command centre assigns you after reviewing an incident. You get a notification here.</Empty></Panel>}
                {done.length > 0 && <Panel title="Resolved recently"><ul className="grid gap-1.5">{done.slice(0, 6).map((i) => <li key={i.id} className="flex items-center gap-3 text-[13px]"><span className="num text-dim">{refOf(i.id)}</span><span className="flex-1 truncate">{CATEGORY_LABEL[i.category]}, {i.area}</span><span className="text-xs text-faint">{ago(i.resolvedAt ?? i.updatedAt)}</span></li>)}</ul></Panel>}
              </div>
              <div className="grid content-start gap-4">
                <Panel title={r.name} aside={r.isSimulated && <SimTag />}>
                  <p className="text-[13px] text-dim">{r.team ?? 'No team'}, {r.role}</p>
                  <div className="mt-4 flex items-center justify-between gap-3"><span>Available for calls</span>{r.availability === 'assigned' ? <Tag tone="warn">On assignment</Tag> : <Switch checked={r.availability === 'available'} onChange={(v) => avail.mutate(v ? 'available' : 'off_duty')} label="Available for calls" />}</div>
                  <div className="mt-4 border-t border-line pt-4"><p className="flex items-center gap-2 text-[13px] text-dim"><MapPin className="size-4 text-accent" aria-hidden />{r.locationAt ? `Position shared ${ago(r.locationAt)}` : 'Position not shared yet'}</p>
                    <Button icon={LocateFixed} className="mt-3 w-full" busy={geo.state === 'asking'} onClick={() => void share()}>Share my position</Button></div>
                </Panel>
                <div className="relative h-64 overflow-hidden rounded-lg"><OpsMap label="Hazards around you" className="absolute inset-0" zoom={13.5} hazards={o.data?.hazards} incidents={open} me={r.location} focus={r.location} /></div>
                <Panel title="Notifications" aside={<Bell className="size-4 text-faint" aria-hidden />}>
                  {notes.isPending ? <Loading rows={2} /> : !notes.data?.items.length ? <p className="text-dim">Nothing yet.</p> : <ul className="grid gap-2">{notes.data.items.slice(0, 5).map((n) => <li key={n.id} className={cx('border-l-2 pl-3 text-[13px]', n.readAt ? 'border-line2' : 'border-accent')}><p>{n.title}</p><p className="text-xs text-faint">{n.body} {ago(n.createdAt)}</p></li>)}</ul>}
                </Panel>
                <a href="tel:112" className="flex h-11 items-center gap-3 rounded-md bg-critical/14 px-3 text-[#f7b0ab] hover:bg-critical/22"><Phone className="size-4" aria-hidden />Call 112</a>
                <p className="text-xs text-faint">Location is shared only when you press the button, never in the background.</p>
              </div>
            </div>
          )}
        </main>
      </div>
      <Confirm open={leaving} onClose={() => setLeaving(false)} onConfirm={() => void signOut()} title="Sign out?" action="Sign out">You will stop receiving assignments on this device until you sign in again.</Confirm>
    </div>
  )
}
