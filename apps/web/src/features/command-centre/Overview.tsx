import { AGENT_LABEL, CATEGORY_LABEL, type AgentName, type Category } from '@safesos/shared'
import { ArrowUpRight, CircleCheck, Map as MapIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DotField, HourBars, Pulse, Rows } from '../../components/charts/index.tsx'
import { Legend, OpsMap } from '../../components/map/OpsMap.tsx'
import { Empty, Failed, LinkButton, Loading, PageHead, Panel, PriorityTag, rise, SimTag, Skeleton, Stat, StatusTag, stagger } from '../../components/ui/core.tsx'
import { ago, compact, mins, riskColor } from '../../lib/format.ts'
import { useAnalytics, useApprovals, useClusters, useIncidents, useMe, useOverview, useResponders, useShelters } from '../../lib/live.ts'
import { ApprovalCard, IncidentDrawer, refOf, SimPanel } from './kit.tsx'

export function Overview() {
  const me = useMe(), a = useAnalytics(), o = useOverview(), approvals = useApprovals(), open = useIncidents({ open: 'true', pageSize: 200, sort: 'priority', order: 'asc' })
  const clusters = useClusters(), shelters = useShelters(), responders = useResponders(), [pick, setPick] = useState<string | null>(null)
  const t = a.data?.totals, ops = a.data?.ops, pending = approvals.data?.items.filter((x) => x.status === 'pending') ?? []
  const urgent = (open.data?.items ?? []).slice(0, 7)
  const hour = new Date().getHours(), greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="pt-2">
      <PageHead over={`${greeting}, ${me.profile.fullName.split(' ')[0]}.`} title={t ? (t.critical ? `${t.critical} critical incident${t.critical > 1 ? 's' : ''} open.` : t.active ? `${t.active} incident${t.active > 1 ? 's' : ''} open, none critical.` : 'No open incidents.') : 'Loading the picture.'}
        note={a.data && `Computed from live records ${ago(a.data.computedAt)}. Priorities marked by the triage agent are recommendations until a person confirms them.`}>
        <LinkButton to="/command/map" icon={MapIcon}>Open live map</LinkButton>
      </PageHead>

      <motion.section variants={rise} aria-label="Key figures" className="panel mb-4 grid grid-cols-2 gap-x-6 gap-y-5 p-5 md:grid-cols-3 xl:grid-cols-6">
        {!a.data ? (a.error ? <div className="col-span-full"><Failed error={a.error} retry={() => void a.refetch()} /></div> : Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)) : <>
          <Stat label="Open incidents" value={t.active} note={`${t.today} reported in 24 h`} />
          <Stat label="Critical, open" value={t.critical} tone={t.critical ? '#e65c55' : '#a5e5b1'} note={t.critical ? 'Needs attention' : 'None now'} />
          <Stat label="Waiting for a decision" value={ops.pendingApprovals} tone={ops.pendingApprovals ? '#e5c66b' : '#a5e5b1'} note="AI recommendations" />
          <Stat label="Median time to acknowledge" value={t.medianResponseS == null ? '-' : mins(t.medianResponseS)} note="From report to first review" />
          <Stat label="Responders free" value={`${ops.available}/${ops.responders}`} note={`${ops.moving} moving, ${ops.onSite} on site`} />
          <Stat label="Shelter places used" value={ops.capacity ? `${Math.round((ops.occupied / ops.capacity) * 100)}%` : '-'} note={`${compact(ops.occupied ?? 0)} of ${compact(ops.capacity ?? 0)}`} />
        </>}
      </motion.section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <motion.div variants={rise} className="relative h-[440px] overflow-hidden rounded-lg">
            <OpsMap label="Operating area: incidents, report groups, hazards, shelters and responders" className="absolute inset-0" zoom={13.5} places zones={o.data?.zones} hazards={o.data?.hazards} incidents={open.data?.items} clusters={clusters.data?.items} shelters={shelters.data?.items} responders={responders.data?.items} onSelect={(s) => s.kind === 'incident' && setPick(s.id)} />
            <div className="pointer-events-none absolute top-3 left-3 z-(--z-map-ui) rounded-md bg-bg/85 p-3 backdrop-blur"><Legend places /></div>
            <Link to="/command/map" className="absolute top-3 right-3 z-(--z-map-ui) inline-flex h-8 items-center gap-1.5 rounded-md bg-bg/85 px-3 text-[13px] backdrop-blur hover:bg-bg">Full map<ArrowUpRight className="size-3.5" aria-hidden /></Link>
          </motion.div>

          <motion.div variants={rise}><Panel title="Most urgent open incidents" aside={<Link to="/command/incidents" className="text-[13px] text-dim hover:text-ink">All incidents</Link>}>
            {open.isPending ? <Loading rows={4} className="h-12" /> : open.error ? <Failed error={open.error} retry={() => void open.refetch()} /> : !urgent.length ? <Empty icon={CircleCheck} title="Nothing open">New reports appear here as they arrive.</Empty> : (
              <ul className="-mx-2 grid grid-cols-[minmax(0,1fr)]">{urgent.map((i) => <li key={i.id}><button type="button" onClick={() => setPick(i.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-raised">
                <PriorityTag priority={i.priority} confirmed={i.priorityConfirmed} /><span className="min-w-0 flex-1"><span className="block truncate">{CATEGORY_LABEL[i.category]}, {i.area}</span><span className="num block text-xs text-faint">{refOf(i.id)}, {ago(i.createdAt)}{i.peopleCount > 1 ? `, ${i.peopleCount} people` : ''}</span></span>{i.isSimulated && <SimTag />}<StatusTag status={i.status} /></button></li>)}</ul>
            )}
          </Panel></motion.div>

          <motion.div variants={rise} className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            <Panel title="Reports per hour" aside={<span className="text-xs text-faint">Red: mostly P1 and P2</span>}>{a.data ? <HourBars data={a.data.hours} height={84} /> : <Skeleton className="h-24" />}</Panel>
            <Panel title="Report intensity, last 12 hours" aside={<span className="text-xs text-faint">Drag the markers</span>}>{a.data ? <Pulse data={a.data.pulse} minutesPer={15} /> : <Skeleton className="h-20" />}</Panel>
          </motion.div>
          <motion.div variants={rise} className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel title="Areas by risk and open reports">{a.data ? <DotField places={a.data.zones.map((z: any) => ({ name: z.name, lat: z.lat, lng: z.lng, score: z.score, reports: a.data.area.find((x: any) => x.key === z.name)?.n ?? 0 }))} points={(open.data?.items ?? []).map((i) => ({ lat: i.location.lat, lng: i.location.lng, weight: i.priority === 'P1' ? 0.9 : i.priority === 'P2' ? 0.6 : 0.3 }))} color={riskColor} /> : <Skeleton className="h-40" />}</Panel>
            <Panel title="What people report">{a.data ? (a.data.category.length ? <Rows data={a.data.category.map((c: any) => ({ label: CATEGORY_LABEL[c.key as Category] ?? c.key, value: c.n }))} /> : <p className="text-dim">No reports yet.</p>) : <Skeleton className="h-40" />}</Panel>
          </motion.div>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <motion.div variants={rise}><Panel title="Waiting for your decision" aside={pending.length > 0 && <span className="num text-[13px] text-moderate">{pending.length}</span>}>
            {approvals.isPending ? <Loading rows={2} className="h-32" /> : approvals.error ? <Failed error={approvals.error} retry={() => void approvals.refetch()} /> : !pending.length ? <Empty icon={CircleCheck} title="Nothing waiting">Agents ask here before assigning a responder, escalating a group of reports or sending a public message.</Empty>
              : <div className="grid max-h-[760px] gap-3 overflow-y-auto pr-1">{pending.slice(0, 8).map((x) => <ApprovalCard key={x.id} a={x} />)}</div>}
          </Panel></motion.div>
          <motion.div variants={rise}><Panel title="Bandra flood drill"><SimPanel /></Panel></motion.div>
          <motion.div variants={rise}><Panel title="Agents, last 7 days" aside={<Link to="/command/agents" className="text-[13px] text-dim hover:text-ink">Details</Link>}>
            {a.data ? (a.data.engines.length ? <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{a.data.engines.map((e: any) => <li key={e.agent} className="flex items-center justify-between gap-3 text-[13px]"><span>{AGENT_LABEL[e.agent as AgentName] ?? e.agent}</span><span className="num text-dim">{e.n} runs{e.failed ? <span className="text-high">, {e.failed} failed</span> : ''}{e.avgMs != null ? `, ${e.avgMs} ms` : ''}</span></li>)}</ul> : <p className="text-dim">No agent has run yet.</p>) : <Skeleton className="h-24" />}
          </Panel></motion.div>
        </div>
      </div>
      <IncidentDrawer id={pick} onClose={() => setPick(null)} />
    </motion.div>
  )
}
