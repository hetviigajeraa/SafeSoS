import type { Incident } from '@safesos/shared'
import { Check, ChevronRight, CloudOff, FileClock, LoaderCircle, MessageSquare, Phone, RefreshCw, Smartphone, TriangleAlert } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useT } from '../../app/i18n.ts'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Empty, Failed, LinkButton, Loading, PageHead, Panel, PriorityTag, SimTag, StatusTag, Tag } from '../../components/ui/core.tsx'
import { ago, clock, cx, stamp } from '../../lib/format.ts'
import { useIncident, useIncidents, useMe } from '../../lib/live.ts'
import { retryReport, syncNow, useReports } from './queue.ts'
import type { DeliveryState, LocalReport } from './store.ts'

export const refOf = (id: string) => `SOS-${id.slice(0, 6).toUpperCase()}`
const LOOK: Record<DeliveryState, { tone: 'neutral' | 'good' | 'warn' | 'bad' | 'info'; icon: typeof Check }> = { saved: { tone: 'neutral', icon: Smartphone }, queued: { tone: 'warn', icon: CloudOff }, sending: { tone: 'info', icon: LoaderCircle }, submitted: { tone: 'good', icon: Check }, failed: { tone: 'bad', icon: TriangleAlert } }
export const DeliveryTag = ({ state }: { state: DeliveryState }) => { const { t } = useT(); return <Tag tone={LOOK[state].tone} icon={LOOK[state].icon}>{t(state)}</Tag> }

export function ReportRow({ r }: { r: LocalReport }) {
  const { cat } = useT(), live = useIncident(r.incidentId).data?.incident
  return (
    <li><Link to={`/app/reports/${r.key}`} className="flex items-center gap-3 rounded-md bg-raised/55 px-3 py-3 transition-colors hover:bg-raised"><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2">{cat(r.input.category)}{r.input.practice && <SimTag>Practice</SimTag>}</span><span className="num mt-0.5 block text-xs text-faint">{r.incidentId ? refOf(r.incidentId) : 'No reference yet'}, {ago(r.createdAt)}</span></span>{live && r.state === 'submitted' ? <StatusTag status={live.status} /> : <DeliveryTag state={r.state} />}<ChevronRight className="size-4 text-faint" aria-hidden /></Link></li>
  )
}

export function Reports() {
  const { t, cat } = useT(), local = useReports((s) => s.items), mine = useIncidents({ mine: 'true' }), waiting = local.some((r) => r.state === 'queued' || r.state === 'saved')
  const known = new Set(local.map((r) => r.incidentId)), other = (mine.data?.items ?? []).filter((i) => !known.has(i.id))
  return (
    <div className="mx-auto max-w-3xl pt-2">
      <PageHead over={t('reports')} title="From this phone and your account.">{waiting && <Button icon={RefreshCw} onClick={() => void syncNow()}>Send waiting reports</Button>}<LinkButton to="/app/sos" look="danger">{t('sendSos')}</LinkButton></PageHead>
      {!local.length && !other.length ? (mine.isPending ? <Loading rows={3} /> : mine.error ? <Failed error={mine.error} retry={() => void mine.refetch()} /> : <Panel><Empty icon={FileClock} title="You have not sent a report">When you do, you can follow it here from this phone to the responder.</Empty></Panel>) : (
        <ul className="grid gap-2">{local.map((r) => <ReportRow key={r.key} r={r} />)}
          {other.map((i) => <li key={i.id}><Link to={`/app/reports/${i.id}`} className="flex items-center gap-3 rounded-md bg-raised/55 px-3 py-3 hover:bg-raised"><span className="min-w-0 flex-1"><span className="block">{cat(i.category)}</span><span className="num mt-0.5 block text-xs text-faint">{refOf(i.id)}, {ago(i.createdAt)}, sent from another device</span></span><StatusTag status={i.status} /><ChevronRight className="size-4 text-faint" aria-hidden /></Link></li>)}
        </ul>
      )}
    </div>
  )
}

const DELIVERY: DeliveryState[] = ['saved', 'sending', 'submitted']
export function Report() {
  const { id = '' } = useParams(), { t, cat, status } = useT(), me = useMe(), local = useReports((s) => s.items.find((r) => r.key === id || r.incidentId === id)), [sms, setSms] = useState(false)
  const incidentId = local ? local.incidentId : id, q = useIncident(incidentId), i: Incident | undefined = q.data?.incident
  if (!local && !i) return <div className="mx-auto max-w-3xl pt-2">{q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />}</div>
  const category = i?.category ?? local!.input.category, at = i?.location ?? local!.input.location, waiting = local && local.state !== 'submitted', contacts = me.profile.contacts ?? []
  const smsText = encodeURIComponent(`SOS: ${cat(category)}. ${local?.input.peopleCount ?? 1} people. Location: https://maps.google.com/?q=${at.lat},${at.lng} ${local?.input.description ?? ''}`.trim())
  const doing = !i ? null : ['assigned', 'en_route', 'on_site'].includes(i.status) ? i.responderName : null
  return (
    <div className="mx-auto grid max-w-5xl gap-4 pt-2 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="lg:col-span-2"><p className="num text-dim">{incidentId ? refOf(incidentId) : 'Reference comes when the server confirms'}</p><h1 className="headline mt-2 text-[34px] sm:text-[44px]">{cat(category)}.<br /><span className="text-ink/45">{waiting ? t(local.state) : i ? status(i.status) : t('submitted')}.</span></h1></div>
      <div className="grid content-start gap-4">
        {local && waiting && (
          <section role="status" className={cx('rounded-lg p-4', local.state === 'failed' ? 'bg-critical/14' : 'bg-moderate/12')}>
            <p className="text-base">{t('notSentYet')}</p>
            <p className="mt-1 text-dim">{local.error ?? (local.state === 'sending' ? 'Sending now. Keep the app open.' : 'It is safe on this phone and will be sent as soon as there is a connection. Keep the app open if you can.')}</p>
            <div className="mt-4 flex flex-wrap gap-2"><a href="tel:112" className="inline-flex h-10 items-center gap-2 rounded-md bg-critical px-4 font-medium text-[#1b0b0a]"><Phone className="size-4" aria-hidden />{t('call112')}</a>{local.state !== 'sending' && <Button icon={RefreshCw} onClick={() => void retryReport(local.key)}>Try now</Button>}
              {contacts.length > 0 ? <a href={`sms:${contacts.map((c) => c.phone.replace(/[^+\d]/g, '')).join(',')}?body=${smsText}`} onClick={() => setSms(true)} className="inline-flex h-10 items-center gap-2 rounded-md bg-raised px-4 font-medium"><MessageSquare className="size-4" aria-hidden />Text my contacts</a> : <LinkButton to="/app/profile" look="ghost">Add contacts to text</LinkButton>}</div>
            {sms && <p className="mt-3 text-[13px] text-dim">Your messages app has the text ready. SafeSOS cannot see whether you sent it, and it does not reach the authorities.</p>}
          </section>
        )}
        <Panel title="Progress">
          <ol className="relative grid gap-0">
            {(local ? DELIVERY.filter((d) => d !== 'sending' || local.state === 'sending') : []).map((d) => { const h = local!.history.find((x) => x.state === d); return <Step key={d} done={!!h} title={t(d)} at={h?.at} note={d === 'submitted' && !h ? t('notSentYet') : undefined} /> })}
            {q.data?.history.filter((h) => h.status !== 'submitted' || !local).map((h) => <Step key={h.createdAt + h.status} done title={status(h.status)} at={h.createdAt} note={h.note} />)}
            {i && !['resolved', 'rejected', 'on_site'].includes(i.status) && <Step title={i.status === 'submitted' || i.status === 'triaged' ? 'An officer reviews your report' : i.status === 'acknowledged' ? 'A responder is assigned' : i.status === 'assigned' ? 'The responder sets off' : 'The responder arrives'} />}
          </ol>
          {q.data?.cachedAt && <p className="mt-3 text-xs text-moderate">Saved copy from {clock(q.data.cachedAt)}. It updates when you reconnect.</p>}
        </Panel>
      </div>
      <div className="grid content-start gap-4">
        {doing && <Panel title="Who is coming"><p className="text-lg">{doing}</p><p className="mt-1 text-dim">Stay where you are if it is safe. Keep your phone on.</p></Panel>}
        <Panel title="What you sent">
          <OpsMap label="Where you asked for help" className="mb-3 h-44 rounded-md" center={[at.lat, at.lng]} zoom={15} pin={at} still />
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2"><dt className="text-dim">Sent</dt><dd>{stamp(i?.createdAt ?? local!.createdAt)}</dd><dt className="text-dim">People</dt><dd>{i?.peopleCount ?? local!.input.peopleCount}{(i?.medicalNeed ?? local?.input.medicalNeed) && ', medical care needed'}</dd>
            {i?.priority && <><dt className="text-dim">Priority</dt><dd><PriorityTag priority={i.priority} /></dd></>}
            {(i?.description || local?.input.description) && <><dt className="text-dim">Details</dt><dd className="break-words">{i?.description || local?.input.description}</dd></>}
            {(local?.photoState || !!q.data?.evidence.length) && <><dt className="text-dim">Photo</dt><dd>{local?.photoState === 'waiting' ? 'Waiting to be sent' : local?.photoState === 'refused' ? 'Not accepted by the server' : 'Delivered'}</dd></>}</dl>
          {(i?.isSimulated || local?.input.practice) && <div className="mt-3"><SimTag>Practice report</SimTag></div>}
        </Panel>
        <LinkButton to={`/app/evacuate`} look="soft">{t('findWay')}</LinkButton>
      </div>
    </div>
  )
}
const Step = ({ title, at, note, done }: { title: string; at?: string; note?: string | null; done?: boolean }) => (
  <motion.li layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className="group flex gap-3.5 pb-5 last:pb-0"><span className="relative flex flex-col items-center"><span className={cx('grid size-6 shrink-0 place-items-center rounded-full', done ? 'bg-accent text-bg' : 'border border-dashed border-ink/35')}>{done && <Check className="size-3.5" strokeWidth={3} aria-hidden />}</span><span className="absolute top-7 bottom-[-16px] w-px bg-line2 group-last:hidden" /></span><span className="min-w-0 flex-1"><span className={done ? '' : 'text-dim'}>{title}</span>{note && <span className="block text-[13px] text-dim">{note}</span>}</span>{at && <time dateTime={at} className="num text-xs text-faint">{clock(at)}</time>}</motion.li>
)
