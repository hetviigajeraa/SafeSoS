import { AGENT_LABEL, CATEGORY_LABEL, PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, VERIFICATION_LABEL, type AgentName, type Approval, type Lang, type Priority, type Responder, type SimEvent, type Verification } from '@safesos/shared'
import { useMutation, useQuery } from '@tanstack/react-query'
import { BadgeCheck, Bot, Check, CirclePause, CirclePlay, Eye, FlaskConical, ImageOff, MapPin, Radar, Route, RotateCcw, ShieldAlert, Users, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Failed, Loading, PriorityTag, Segments, SimTag, StatusTag, Tag, VerificationTag } from '../../components/ui/core.tsx'
import { Select, Textarea } from '../../components/ui/form.tsx'
import { Dialog, toast, toastError } from '../../components/ui/overlay.tsx'
import { api, apiBlob } from '../../lib/api.ts'
import { ago, clock, cx, km, mins, pct, stamp } from '../../lib/format.ts'
import { queryClient, useIncident, useOverview } from '../../lib/live.ts'
import { refOf } from '../sos/Reports.tsx'

export { refOf }

/** A server action with a toast on success, a readable error on failure, and the affected lists refreshed. */
export function useAct<V = void, R = unknown>(fn: (v: V) => Promise<R>, ok: string | ((r: R) => string), keys: string[] = []) {
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => { toast(typeof ok === 'function' ? ok(r) : ok); for (const k of keys) void queryClient.invalidateQueries({ queryKey: [k] }) },
    onError: toastError,
  })
}

/** Small uppercase-free section label used above groups of rows. */
export const Label = ({ children, className }: { children: ReactNode; className?: string }) => <h3 className={cx('mb-2 text-xs text-faint', className)}>{children}</h3>
export const KV = ({ rows }: { rows: [ReactNode, ReactNode][] }) => (
  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[13px]">{rows.map(([k, v], i) => <div key={i} className="contents"><dt className="text-dim">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
)
export const Confidence = ({ value }: { value: number | null | undefined }) => value == null ? <span className="text-faint">-</span> : <span className="num" title="How sure the agent is. It is not a probability of being right.">{pct(value)}</span>
export const Engine = ({ engine }: { engine: string }) => <Tag tone={/gemini/i.test(engine) ? 'info' : 'neutral'} icon={Bot}>{/gemini/i.test(engine) ? engine : /unavailable/i.test(engine) ? 'Rules (AI unavailable)' : 'Rules and templates'}</Tag>

/* ------------------------------------------------------------- approvals */
const KIND: Record<Approval['kind'], { label: string; icon: typeof Users }> = { responder_assignment: { label: 'Responder assignment', icon: Users }, critical_escalation: { label: 'Critical escalation', icon: ShieldAlert }, public_advisory: { label: 'Public advisory', icon: BadgeCheck }, preparedness_action: { label: 'Preparedness action', icon: Radar } }
type Decision = 'approved' | 'rejected' | 'review'
/** Shown when an older request has no stored list. Mirrors the server's list. */
const DEFAULT_CONSEQUENCES: Partial<Record<Approval['kind'], string[]>> = { responder_assignment: ['The responder is marked as assigned and gets the incident on their device.', 'The reporter is told that help is assigned.'], public_advisory: ['The message is sent to citizens near the hazard. A sent message cannot be recalled.'] }

function recommendationText(a: Approval) {
  const r = a.recommendation
  if (a.kind === 'responder_assignment') return r.responderName ? `Send ${r.responderName}${r.team ? `, ${r.team}` : ''}${r.distanceM != null ? `, ${km(r.distanceM)} away` : ''}.` : r.manual ? 'Manual assignment.' : 'No free responder found. Choose one.'
  if (a.kind === 'critical_escalation') return `Treat ${r.reportCount} related reports as one confirmed ${r.priority} situation.`
  if (a.kind === 'preparedness_action') return r.action ?? 'Preparedness action.'
  return `Send a severity ${r.severity} message to people near ${r.area}.`
}

/** One recommendation waiting for a person. Nothing it proposes happens until someone approves it here. */
export function ApprovalCard({ a, compact }: { a: Approval; compact?: boolean }) {
  const [deciding, setDeciding] = useState<Decision | null>(null), K = KIND[a.kind] ?? KIND.critical_escalation
  const consequences = a.consequences?.length ? a.consequences : DEFAULT_CONSEQUENCES[a.kind] ?? []
  return (
    <motion.article layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cx('rounded-lg border p-4', a.status === 'pending' ? 'border-moderate/35 bg-moderate/[0.06]' : 'border-line bg-raised/40')}>
      <header className="flex flex-wrap items-center gap-2"><Tag icon={K.icon}>{K.label}</Tag>{a.isSimulated && <SimTag />}{a.affectedArea && <Tag icon={MapPin}>{a.affectedArea}</Tag>}{a.status === 'pending' && a.reviewRequestedAt && <Tag tone="warn" icon={Eye}>Further review asked</Tag>}<span className="ml-auto text-xs text-faint">{AGENT_LABEL[a.agent as AgentName] ?? a.agent} agent, {ago(a.createdAt)}</span></header>
      <p className="mt-3 text-[15px]">{a.title}</p>
      <p className="mt-1 text-dim">{recommendationText(a)}</p>
      {!compact && <>
        <p className="mt-2 text-[13px] text-dim">{a.reason}</p>
        {a.evidence.length > 0 && <div className="mt-3"><Label className="mb-1">Why the agent proposes it</Label><ul className="grid gap-1 text-[13px] text-dim">{a.evidence.slice(0, 6).map((e, i) => <li key={i} className="flex gap-2"><span className="text-faint">·</span>{e}</li>)}</ul></div>}
        {a.status === 'pending' && consequences.length > 0 && <div className="mt-3"><Label className="mb-1">If you approve</Label><ul className="grid gap-1 text-[13px] text-dim">{consequences.map((e, i) => <li key={i} className="flex gap-2"><span className="text-faint">·</span>{e}</li>)}</ul></div>}
        {a.status === 'pending' && a.reviewNote && <p className="mt-3 rounded-md bg-moderate/10 px-3 py-2 text-[13px]">Review asked {a.reviewRequestedAt && ago(a.reviewRequestedAt)}: {a.reviewNote}</p>}
      </>}
      <footer className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3 text-xs text-faint">
        <span>Confidence <Confidence value={a.confidence} /></span><span>Data from {ago(a.dataFreshness)}</span>
        {a.status === 'pending' ? <span className="ml-auto flex flex-wrap gap-2"><Button size="sm" look="ghost" icon={X} onClick={() => setDeciding('rejected')}>Reject</Button>{!compact && <Button size="sm" look="ghost" icon={Eye} onClick={() => setDeciding('review')}>Ask for review</Button>}<Button size="sm" look="accent" icon={Check} onClick={() => setDeciding('approved')}>Review and approve</Button></span>
          : <span className="ml-auto"><Tag tone={a.status === 'approved' ? 'good' : 'neutral'}>{a.status === 'approved' ? 'Approved' : 'Rejected'}{a.decidedAt && `, ${ago(a.decidedAt)}`}</Tag></span>}
      </footer>
      {a.decisionNote && <p className="mt-2 text-[13px] text-dim">Note: {a.decisionNote}</p>}
      <DecisionDialog a={a} decision={deciding} onClose={() => setDeciding(null)} />
    </motion.article>
  )
}

const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'Hindi', mr: 'Marathi' }
function DecisionDialog({ a, decision, onClose }: { a: Approval; decision: Decision | null; onClose: () => void }) {
  const [note, setNote] = useState(''), [responderId, setResponderId] = useState<string>(a.recommendation.responderId ?? ''), [lang, setLang] = useState<Lang>('en')
  const [content, setContent] = useState<Record<Lang, string>>(a.recommendation.content ?? { en: '', hi: '', mr: '' })
  const free = useQuery({ queryKey: ['responders', 'available', a.subjectId], enabled: decision === 'approved' && a.kind === 'responder_assignment', queryFn: () => api<{ items: Responder[] }>(`/responders/available?incidentId=${a.subjectId}`) })
  useEffect(() => { if (decision) setNote('') }, [decision])
  const act = useAct(() => api(`/approvals/${a.id}/${decision === 'approved' ? 'approve' : decision === 'review' ? 'review' : 'reject'}`, decision === 'review' ? { body: { note } } : { body: { note, ...(a.kind === 'responder_assignment' && decision === 'approved' && responderId ? { responderId } : {}), ...(a.kind === 'public_advisory' && decision === 'approved' ? { content } : {}) } }),
    decision === 'approved' ? (a.kind === 'public_advisory' ? 'Advisory approved. It is being sent.' : 'Approved and recorded') : decision === 'review' ? 'Flagged for further review' : 'Rejected and recorded', ['approvals', 'incidents', 'responders', 'advisories', 'clusters', 'analytics'])
  const ok = note.trim().length >= 3 && (decision !== 'approved' || a.kind !== 'responder_assignment' || !!responderId) && (decision !== 'approved' || a.kind !== 'public_advisory' || (content.en.trim().length >= 10 && content.hi.trim().length >= 5 && content.mr.trim().length >= 5))
  return (
    <Dialog open={!!decision} onClose={onClose} wide={a.kind === 'public_advisory'} title={decision === 'approved' ? 'Approve this recommendation' : decision === 'review' ? 'Ask for further review' : 'Reject this recommendation'}
      footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look={decision === 'approved' ? 'accent' : decision === 'review' ? 'solid' : 'danger'} disabled={!ok} busy={act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onClose })}>{decision === 'approved' ? 'Approve' : decision === 'review' ? 'Flag for review' : 'Reject'}</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="text-dim">{a.title}. {recommendationText(a)} {decision === 'review' ? 'The request stays open and is flagged for another officer. ' : ''}Your name, the time and your note go into the audit log.</p>
        {decision === 'approved' && a.kind === 'responder_assignment' && (free.isPending ? <Loading rows={2} className="h-11" /> : free.error ? <Failed error={free.error} retry={() => void free.refetch()} />
          : <Select label="Responder" value={responderId} onChange={(e) => setResponderId(e.target.value)} hint={free.data?.items.length ? 'Sorted by distance from the incident.' : 'Nobody is free right now. Set someone available first.'}>
            <option value="">Choose a responder</option>{free.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}{r.team ? `, ${r.team}` : ''}{r.distanceM != null ? `, ${km(r.distanceM)}` : ''}{r.id === a.recommendation.responderId ? ' (recommended)' : ''}</option>)}
          </Select>)}
        {decision === 'approved' && a.kind === 'public_advisory' && <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <Segments label="Language" value={lang} onChange={setLang} options={(['en', 'hi', 'mr'] as Lang[]).map((l) => ({ value: l, label: LANG_NAME[l] }))} />
          <Textarea label={`Message in ${LANG_NAME[lang]}`} lang={lang} rows={6} value={content[lang]} onChange={(e) => setContent((c) => ({ ...c, [lang]: e.target.value }))} hint="Check every language. Official instructions from the IMD, NDMA or the municipal corporation take precedence over this text." />
        </div>}
        <Textarea label="Note for the record" value={note} onChange={(e) => setNote(e.target.value)} placeholder={decision === 'approved' ? 'For example: confirmed by phone with the caller' : decision === 'review' ? 'What needs checking, and by whom' : 'Why this should not go ahead'} maxLength={500} />
      </div>
    </Dialog>
  )
}

/* -------------------------------------------------------------- incident */
function Photo({ incidentId, id }: { incidentId: string; id: string }) {
  const q = useQuery({ queryKey: ['photo', id], queryFn: async () => URL.createObjectURL(await apiBlob(`/incidents/${incidentId}/evidence/${id}`)), staleTime: Infinity })
  return q.data ? <a href={q.data} target="_blank" rel="noreferrer"><img src={q.data} alt="Photo sent with the report" className="aspect-[4/3] w-full rounded-md object-cover" /></a> : <div className="grid aspect-[4/3] place-items-center rounded-md bg-raised text-faint">{q.error ? <ImageOff className="size-5" aria-label="Photo did not load" /> : <span className="skeleton size-full" />}</div>
}

/** Everything about one incident, and the decisions a person can take on it. */
export function IncidentDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useIncident(id), d = q.data, i = d?.incident
  const [prio, setPrio] = useState<Priority | ''>(''), [why, setWhy] = useState(''), [ver, setVer] = useState<Verification | ''>(''), [vNote, setVNote] = useState(''), [stNote, setStNote] = useState(''), [who, setWho] = useState('')
  useEffect(() => { setPrio(''); setWhy(''); setVer(''); setVNote(''); setStNote(''); setWho('') }, [id])
  const keys = ['incidents', 'analytics', 'approvals', 'clusters', 'responders']
  const priority = useAct(() => api(`/incidents/${id}/priority`, { method: 'PATCH', body: { priority: prio, reason: why } }), 'Priority changed and recorded', keys)
  const verify = useAct(() => api(`/incidents/${id}/verification`, { method: 'PATCH', body: { verification: ver, note: vNote } }), 'Verification recorded', keys)
  const status = useAct((to: string) => api(`/incidents/${id}/status`, { method: 'PATCH', body: { status: to, ...(stNote.trim() && { note: stNote.trim() }) } }), 'Status updated', keys)
  const free = useQuery({ queryKey: ['responders', 'available', id], enabled: !!i && ['submitted', 'triaged', 'acknowledged'].includes(i.status), queryFn: () => api<{ items: Responder[] }>(`/responders/available?incidentId=${id}`) })
  const assign = useAct(() => api('/responders/assign', { body: { incidentId: id, responderId: who } }), 'Responder assigned. The reporter is told.', keys)
  const plan = useAct(() => api('/evacuation/plan', { body: { origin: i!.location, incidentId: id } }), 'Routes compared. See them below.', ['incidents'])
  const pending = d?.approvals.filter((a) => a.status === 'pending') ?? []
  return (
    <Dialog open={!!id} onClose={onClose} side title={i ? <span className="grid grid-cols-[minmax(0,1fr)] gap-1"><span className="num text-[13px] text-dim">{refOf(i.id)}</span>{CATEGORY_LABEL[i.category]}, {i.area}</span> : 'Incident'}>
      {!d ? (q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading rows={6} />) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <div className="flex flex-wrap gap-2"><PriorityTag priority={i!.priority} confirmed={i!.priorityConfirmed} /><StatusTag status={i!.status} /><VerificationTag value={i!.verification} />{i!.isSimulated && <SimTag />}{i!.duplicateOf && <Tag tone="warn">Possible duplicate of {refOf(i!.duplicateOf)}</Tag>}</div>
          <OpsMap label="Incident location" className="h-44 rounded-md" center={[i!.location.lat, i!.location.lng]} zoom={15.5} incidents={[i!]} routes={d.routes.filter((r) => r.rank === 1)} still />
          <section><p className="text-[15px] break-words">{i!.description || <span className="text-dim">No description was given.</span>}</p>
            <div className="mt-3"><KV rows={[['Reported', `${stamp(i!.createdAt)}, ${ago(i!.createdAt)}`], ['People', `${i!.peopleCount}${i!.medicalNeed ? ', needs medical care' : ''}`], ['Location', <span className="num">{i!.location.lat.toFixed(5)}, {i!.location.lng.toFixed(5)}{i!.accuracyM ? `, within ${km(i!.accuracyM)}` : ''}</span>], ...(i!.responderName ? [['Responder', i!.responderName] as [string, string]] : [])]} /></div></section>

          {d.classification && <section className="rounded-lg bg-raised/50 p-4"><Label>Triage agent</Label>
            <div className="flex flex-wrap items-center gap-2"><PriorityTag priority={d.classification.priority} /><Engine engine={d.classification.engine} /><span className="text-xs text-faint">Floor from fixed rules: {d.classification.ruleFloor}. Confidence <Confidence value={d.classification.confidence} /></span></div>
            <p className="mt-2 text-dim">{d.classification.reason}</p>
            {d.classification.signals.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{d.classification.signals.map((s) => <li key={s}><Tag>{s}</Tag></li>)}</ul>}
            {i!.summary && <p className="mt-2 text-[13px] text-dim">Summary: {i!.summary}</p>}
          </section>}

          {pending.length > 0 && <section><Label>Waiting for your decision</Label><PendingFor ids={pending.map((p) => p.id)} /></section>}

          {free.data && <section><Label>Assign a responder now</Label>
            {free.data.items.length ? <div className="flex flex-wrap items-end gap-2"><Select label="Responder" hideLabel small value={who} onChange={(e) => setWho(e.target.value)} className="min-w-0 flex-1"><option value="">Choose a free responder</option>{free.data.items.map((r) => <option key={r.id} value={r.id}>{r.name}{r.team ? `, ${r.team}` : ''}{r.distanceM != null ? `, ${km(r.distanceM)}` : ''}</option>)}</Select><Button size="sm" look="solid" disabled={!who} busy={assign.isPending} onClick={() => assign.mutate()}>Assign</Button></div>
              : <p className="text-dim">Nobody is free. Responders appear here when they are set available.</p>}
          </section>}

          {d.nextStatuses.length > 0 && <section><Label>Move the incident on</Label>
            <div className="flex flex-wrap gap-2">{d.nextStatuses.map((s) => <Button key={s} size="sm" look={s === 'rejected' ? 'ghost' : 'soft'} busy={status.isPending && status.variables === s} onClick={() => status.mutate(s)}>{STATUS_LABEL[s]}</Button>)}</div>
            <input aria-label="Status note" value={stNote} onChange={(e) => setStNote(e.target.value)} maxLength={500} placeholder="Optional note for the timeline" className="mt-2 h-9 w-full rounded-md border border-line2 bg-bg px-3 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" /></section>}

          <section className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <form className="grid grid-cols-[minmax(0,1fr)] content-start gap-2" onSubmit={(e) => { e.preventDefault(); priority.mutate() }}><Label className="mb-0">Set priority</Label>
              <Select label="Priority" hideLabel small value={prio} onChange={(e) => setPrio(e.target.value as Priority)}><option value="">Choose</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p} {PRIORITY_LABEL[p]}</option>)}</Select>
              <input aria-label="Reason for the change" value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason, at least 5 characters" className="h-9 rounded-md border border-line2 bg-bg px-3 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" />
              <Button type="submit" size="sm" disabled={!prio || why.trim().length < 5} busy={priority.isPending}>Save priority</Button></form>
            <form className="grid grid-cols-[minmax(0,1fr)] content-start gap-2" onSubmit={(e) => { e.preventDefault(); verify.mutate() }}><Label className="mb-0">Verification</Label>
              <Select label="Verification" hideLabel small value={ver} onChange={(e) => setVer(e.target.value as Verification)}><option value="">Choose</option>{(['verified', 'false_report', 'unverified'] as Verification[]).map((v) => <option key={v} value={v}>{VERIFICATION_LABEL[v]}</option>)}</Select>
              <input aria-label="How it was checked" value={vNote} onChange={(e) => setVNote(e.target.value)} placeholder="How it was checked" className="h-9 rounded-md border border-line2 bg-bg px-3 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" />
              <Button type="submit" size="sm" disabled={!ver || vNote.trim().length < 5} busy={verify.isPending}>Save verification</Button></form>
          </section>

          {d.evidence.length > 0 && <section><Label>Photos</Label><div className="grid grid-cols-2 gap-2">{d.evidence.map((e) => <Photo key={e.id} incidentId={i!.id} id={e.id} />)}</div></section>}

          <section><Label>Evacuation from here</Label>
            {d.routes.length ? <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{d.routes.slice(0, 3).map((r) => <li key={r.id} className="rounded-md bg-raised/50 px-3 py-2.5 text-[13px]"><span className="flex justify-between gap-3"><span>{r.rank === 1 ? 'Lowest exposure: ' : ''}{r.shelterName}</span><span className="num text-dim">{km(r.distanceM)}, {mins(r.durationS)}</span></span><span className={cx('block text-xs', r.exposedM > 0 ? 'text-high' : 'text-faint')}>{r.exposedM > 0 ? `${km(r.exposedM)} inside hazard areas` : 'No known hazard crossed'}{r.verified ? '' : '. Direction only, not a road route'}</span></li>)}</ul> : <p className="text-dim">No routes compared yet.</p>}
            <Button size="sm" icon={Route} className="mt-2" busy={plan.isPending} onClick={() => plan.mutate()}>{d.routes.length ? 'Compare again' : 'Compare routes to shelters'}</Button></section>

          {d.related.length > 0 && <section><Label>Related reports nearby</Label><ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">{d.related.map((r) => <li key={r.id} className="flex items-center gap-2 text-[13px]"><Dot color={r.duplicateOf ? '#e5c66b' : '#828e85'} /><span className="num text-dim">{refOf(r.id)}</span><span className="min-w-0 flex-1 truncate">{r.description || CATEGORY_LABEL[r.category]}</span>{r.duplicateOf && <Tag tone="warn">Duplicate?</Tag>}<span className="text-xs text-faint">{ago(r.createdAt)}</span></li>)}</ul></section>}

          <section><Label>Timeline</Label><ol className="grid gap-2 border-l border-line2 pl-4">
            {[...d.history.map((h) => ({ at: h.createdAt, text: STATUS_LABEL[h.status], note: h.note, by: h.actor })), ...d.priorityHistory.map((p) => ({ at: p.createdAt, text: `Priority ${p.from ?? 'none'} to ${p.to}`, note: p.reason, by: '' }))].sort((a, b) => +new Date(a.at) - +new Date(b.at)).map((e, n) => (
              <li key={n} className="relative text-[13px]"><span className="absolute top-1.5 -left-[20.5px] size-2 rounded-full bg-line2" /><span className="flex justify-between gap-3"><span>{e.text}</span><time className="num text-xs text-faint" dateTime={e.at}>{clock(e.at)}</time></span>{(e.note || e.by) && <span className="block text-dim">{[e.by, e.note].filter(Boolean).join(': ')}</span>}</li>))}
          </ol></section>
        </div>
      )}
    </Dialog>
  )
}
function PendingFor({ ids }: { ids: string[] }) {
  const q = useQuery({ queryKey: ['approvals'], queryFn: () => api<{ items: Approval[] }>('/approvals') })
  const list = q.data?.items.filter((a) => ids.includes(a.id)) ?? []
  return q.isPending ? <Loading rows={1} className="h-24" /> : <div className="grid grid-cols-[minmax(0,1fr)] gap-2">{list.map((a) => <ApprovalCard key={a.id} a={a} compact />)}</div>
}

/* ------------------------------------------------------------- simulation */
const EVENTS: { type: SimEvent; label: string }[] = [
  { type: 'add_reports', label: 'Wave of related reports' }, { type: 'add_report', label: 'One citizen report' }, { type: 'add_stranded', label: 'Stranded person' }, { type: 'add_hazard', label: 'Spread the flood zone' },
  { type: 'update_shelter', label: 'Shelter fills up' }, { type: 'add_responder', label: 'Extra responder' }, { type: 'connectivity_loss', label: 'Cut connectivity' }, { type: 'connectivity_restore', label: 'Restore connectivity' },
]
/** The Bandra flood drill. Everything it creates is marked simulated, and reset removes it. */
export function SimPanel({ full }: { full?: boolean }) {
  const sim = useOverview().data?.simulation, keys = ['risk', 'incidents', 'analytics', 'approvals', 'clusters', 'responders', 'shelters']
  const start = useAct(() => api('/simulation/start', { body: {} }), 'Bandra flood drill started', keys)
  const pause = useAct(() => api('/simulation/pause', { body: {} }), 'Drill paused', keys)
  const reset = useAct(() => api('/simulation/reset', { body: {} }), 'Drill data removed', keys)
  const event = useAct((type: SimEvent) => api<{ message: string }>('/simulation/events', { body: { type } }), (r) => r.message, keys)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical className="size-4 text-moderate" aria-hidden /><span className="flex-1">{sim ? (sim.status === 'running' ? `Drill running since ${clock(sim.startedAt)}` : 'Drill paused') : 'No drill running'}</span>
        {sim?.connectivityOk === false && <Tag tone="warn">Citizen connectivity cut</Tag>}
      </div>
      <p className="text-[13px] text-dim">A clearly labelled flood exercise in Bandra, Mumbai. Every report, hazard, shelter change and responder it adds is marked simulated and is never shown as a real emergency.</p>
      <div className="flex flex-wrap gap-2">
        {sim?.status !== 'running' && <Button size="sm" look="accent" icon={CirclePlay} busy={start.isPending} onClick={() => start.mutate()}>{sim ? 'Resume' : 'Start drill'}</Button>}
        {sim?.status === 'running' && <Button size="sm" icon={CirclePause} busy={pause.isPending} onClick={() => pause.mutate()}>Pause</Button>}
        {sim && <Button size="sm" look="ghost" icon={RotateCcw} busy={reset.isPending} onClick={() => reset.mutate()}>End and remove drill data</Button>}
      </div>
      {full && sim?.status === 'running' && <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2">{EVENTS.map((e) => <Button key={e.type} size="sm" className="justify-start" busy={event.isPending && event.variables === e.type} onClick={() => event.mutate(e.type)}>{e.label}</Button>)}</div>}
    </div>
  )
}

export const NoneYet = ({ title, children }: { title: string; children?: ReactNode }) => <Empty title={title}>{children}</Empty>
