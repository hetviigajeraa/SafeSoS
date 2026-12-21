import type { Approval } from '@safesos/shared'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Empty, Load, PageHead, Panel, Segments, Stat, stagger, rise } from '../../components/ui/core.tsx'
import { ago } from '../../lib/format.ts'
import { useApprovals } from '../../lib/live.ts'
import { ApprovalCard, Label } from './kit.tsx'

type View = 'waiting' | 'review' | 'decided'
const KINDS: { value: Approval['kind'] | 'all'; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'responder_assignment', label: 'Dispatch' }, { value: 'critical_escalation', label: 'Escalation' },
  { value: 'public_advisory', label: 'Advisory' }, { value: 'preparedness_action', label: 'Preparedness' },
]

/** Every consequential recommendation the agents make lands here, and nothing happens until a person decides. */
export function Approvals() {
  const q = useApprovals(), [view, setView] = useState<View>('waiting'), [kind, setKind] = useState<Approval['kind'] | 'all'>('all')
  const all = q.data?.items ?? []
  const pending = all.filter((a) => a.status === 'pending'), review = pending.filter((a) => a.reviewRequestedAt), decided = all.filter((a) => a.status !== 'pending')
  const list = (view === 'waiting' ? pending.filter((a) => !a.reviewRequestedAt) : view === 'review' ? review : decided).filter((a) => kind === 'all' || a.kind === kind)
  const oldest = pending.reduce<string | null>((m, a) => (!m || a.createdAt < m ? a.createdAt : m), null)
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="grid grid-cols-[minmax(0,1fr)] gap-5 pt-2">
      <PageHead over="Approvals" title="Agents propose, people decide." note="Dispatches, escalations, public messages and preparedness actions wait here until an authority user approves, rejects or flags them for another officer. Every decision is stored with its note and author." />
      <motion.div variants={rise} className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border border-line bg-surface p-5 sm:grid-cols-4">
        <Stat label="Waiting" value={pending.length - review.length} />
        <Stat label="Flagged for review" value={review.length} />
        <Stat label="Decided, last 100" value={decided.length} note={`${decided.filter((a) => a.status === 'approved').length} approved`} />
        <Stat label="Oldest waiting" value={oldest ? ago(oldest) : '-'} />
      </motion.div>
      <motion.div variants={rise} className="flex flex-wrap items-center gap-3">
        <Segments label="Show" value={view} onChange={setView} options={[{ value: 'waiting', label: `Waiting (${pending.length - review.length})` }, { value: 'review', label: `Flagged (${review.length})` }, { value: 'decided', label: 'Decided' }]} />
        <Segments label="Kind" value={kind} onChange={setKind} options={KINDS} />
      </motion.div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Load q={q} rows={3} empty={null}>{() => list.length
          ? <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">{list.map((a) => <ApprovalCard key={a.id} a={a} />)}</div>
          : <Panel><Empty title={view === 'decided' ? 'No decisions yet' : 'Nothing waiting'}>{view === 'decided' ? 'Approved and rejected requests appear here with their notes.' : 'When an agent proposes a consequential action, it appears here.'}</Empty></Panel>}
        </Load>
        <Panel title="How this works" className="content-start self-start">
          <div className="grid gap-4 text-[13px] text-dim">
            <div><Label>Who proposes</Label><p>The triage agent proposes dispatches and escalations. The risk agent proposes preparedness for areas that could be cut off. The advisory agent drafts public messages.</p></div>
            <div><Label>What approval does</Label><p>Each card lists what happens if you approve. Preparedness actions are recorded and shared with duty officers; nothing is moved automatically.</p></div>
            <div><Label>Asking for review</Label><p>Keeps the request open and flags it with your note, for a second officer to decide.</p></div>
          </div>
        </Panel>
      </div>
    </motion.div>
  )
}
