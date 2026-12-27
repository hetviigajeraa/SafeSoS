import { AGENT_LABEL, AUDIENCES, type AgentName, type Audience, type Lang } from '@safesos/shared'
import { Bot, Check, CircleAlert, ExternalLink, Megaphone, Sparkles, Wrench } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button, Dot, Empty, Failed, Load, Loading, PageHead, Panel, Segments, SimTag, Tag } from '../../components/ui/core.tsx'
import { Select } from '../../components/ui/form.tsx'
import { Dialog } from '../../components/ui/overlay.tsx'
import { api } from '../../lib/api.ts'
import { ago, cx, stamp } from '../../lib/format.ts'
import { useAdvisories, useAgentHistory, useAgentRun, useAgentRuns, useApprovals, useOfficialAlerts, useOverview } from '../../lib/live.ts'
import { ApprovalCard, Confidence, Engine, KV, Label, useAct } from './kit.tsx'

/* ------------------------------------------------------------------ agents */
const RUN_STATUS: Record<string, { label: string; tone: 'good' | 'bad' | 'warn' | 'info' | 'neutral' }> = {
  requested: { label: 'Requested', tone: 'neutral' }, running: { label: 'Running', tone: 'info' }, succeeded: { label: 'Completed', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' }, requires_approval: { label: 'Waiting for a person', tone: 'warn' },
}
const RunStatus = ({ s }: { s: string }) => <Tag tone={RUN_STATUS[s]?.tone ?? 'neutral'}>{RUN_STATUS[s]?.label ?? s}</Tag>
const tool = (x: string) => x.replace(/_/g, ' ')
export function Agents() {
  const q = useAgentRuns(), [agent, setAgent] = useState<AgentName>('triage'), runs = useAgentHistory(agent), [open, setOpen] = useState<string | null>(null)
  const info = q.data?.items.find((a) => a.name === agent)
  return (
    <div className="pt-2">
      <PageHead over="Agents" title="Seven agents, every run recorded." note={q.data ? (q.data.ai ? `Language model: ${q.data.ai}. When it fails or times out, agents fall back to fixed rules and say so on each run.` : 'No AI key is configured. Agents run on fixed rules and templates, and every run is labelled that way. Add GEMINI_API_KEY to the API server to enable Gemini.') : undefined} />
      <Load q={q} rows={3}>{(d) => (
        <div role="radiogroup" aria-label="Agent" className="mb-4 grid gap-3 md:grid-cols-3 xl:grid-cols-4">{d.items.map((a) => (
          <button key={a.name} type="button" role="radio" aria-checked={a.name === agent} onClick={() => setAgent(a.name)} className={cx('rounded-lg p-4 text-left transition-colors', a.name === agent ? 'bg-ink text-bg' : 'panel hover:bg-raised')}>
            <span className="flex items-center gap-2"><Bot className="size-4" aria-hidden /><span className="flex-1">{a.label}</span>{a.running > 0 && <Dot color="#a5e5b1" pulse />}</span>
            <span className={cx('mt-3 block text-xs', a.name === agent ? 'text-bg/70' : 'text-faint')}><span className="num">{a.runs}</span> runs{a.failed ? `, ${a.failed} failed` : ''}{a.avgMs != null ? `, ${a.avgMs} ms average` : ''}</span>
            <span className={cx('block text-xs', a.name === agent ? 'text-bg/70' : 'text-faint')}>{a.latest ? `Last ${ago(a.latest.createdAt)}` : 'Not run yet'}</span>
          </button>))}</div>
      )}</Load>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title={AGENT_LABEL[agent]}>{!info ? <Loading rows={3} /> : <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <p className="text-dim">{info.purpose}</p>
          <div><Label>Reads</Label><ul className="flex flex-wrap gap-1.5">{info.inputs.map((x) => <li key={x}><Tag>{x}</Tag></li>)}</ul></div>
          <div><Label>Produces</Label><ul className="flex flex-wrap gap-1.5">{info.outputs.map((x) => <li key={x}><Tag tone="info">{x}</Tag></li>)}</ul></div>
          <div><Label>May do</Label><ul className="grid list-disc gap-1 pl-4 text-[13px] text-dim">{info.permissions.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><Label>Permitted tools</Label><ul className="flex flex-wrap gap-1.5">{info.tools.map((x) => <li key={x}><Tag icon={Wrench}>{tool(x)}</Tag></li>)}</ul><p className="mt-2 text-xs text-faint">The runtime refuses any tool not on this list. Writes go through typed backend functions, never free-form queries.</p></div>
          {info.latest && <div><Label>Latest task</Label><p className="flex flex-wrap items-center gap-2 text-[13px]"><RunStatus s={info.latest.status} /><span className="text-dim">{info.latest.error ?? info.latest.summary}</span></p><p className="mt-1 text-xs text-faint">{info.latest.trigger}, {ago(info.latest.createdAt)}</p></div>}
          <p className="text-xs text-faint">{info.usesAi ? 'Uses the language model when configured, inside fixed limits. Anything consequential goes to a person for approval.' : 'Deterministic. Does not use the language model.'}</p>
        </div>}</Panel>
        <Panel title="Recent runs" bodyClass="-mx-4 -mb-4 overflow-x-auto">
          <Load q={runs} rows={6} empty={<Empty icon={Bot} title="No runs yet">This agent has not been triggered.</Empty>}>{(d) => (
            <table className="w-full min-w-[640px] text-left text-[13px]"><thead className="text-xs text-faint"><tr className="border-b border-line">{['When', 'Trigger', 'Result', 'Tools', 'Engine', 'Confidence', 'Time', ''].map((h, i) => <th key={i} scope="col" className="px-4 py-2.5 font-normal">{h}</th>)}</tr></thead>
              <tbody>{d.items.map((r) => <tr key={r.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 text-dim">{ago(r.createdAt)}</td><td className="px-4 py-2.5">{r.trigger}{r.isSimulated && <span className="ml-2"><SimTag /></span>}</td>
                <td className="px-4 py-2.5"><RunStatus s={r.status} /><span className="block max-w-[34ch] truncate text-xs text-faint">{r.error ?? r.summary}</span></td><td className="num px-4 py-2.5 text-dim">{r.tools?.length ?? 0}{r.tools?.some((x) => !x.ok) && <CircleAlert className="ml-1 inline size-3.5 text-critical" aria-label="A tool call failed" />}</td>
                <td className="px-4 py-2.5"><Engine engine={r.engine} /></td><td className="px-4 py-2.5"><Confidence value={r.confidence} /></td><td className="num px-4 py-2.5 text-dim">{r.durationMs} ms{r.attempts > 1 ? `, ${r.attempts} tries` : ''}</td>
                <td className="px-4 py-2.5"><Button size="sm" look="ghost" onClick={() => setOpen(r.id)}>Inspect</Button></td></tr>)}</tbody></table>
          )}</Load>
        </Panel>
      </div>
      <RunDialog id={open} onClose={() => setOpen(null)} />
    </div>
  )
}
function RunDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useAgentRun(id), r = q.data
  return (
    <Dialog open={!!id} onClose={onClose} wide title={r ? `${AGENT_LABEL[r.agent]} run` : 'Agent run'}>
      {!r ? (q.error ? <Failed error={q.error} retry={() => void q.refetch()} /> : <Loading rows={4} />) : <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <KV rows={[['When', stamp(r.createdAt)], ['Trigger', r.trigger], ['Status', <RunStatus s={r.status} />], ['Engine', <Engine engine={r.engine} />], ['Confidence', <Confidence value={r.confidence} />], ['Duration', `${r.durationMs} ms, ${r.attempts} attempt${r.attempts > 1 ? 's' : ''}`], ['Tokens', r.tokens ?? 'Not used']]} />
        {r.error && <p className="rounded-md bg-critical/12 p-3 text-[13px] text-[#f59a94]">{r.error}</p>}
        <div><Label>Steps, in order</Label>{!r.tools?.length ? <p className="text-[13px] text-faint">No tool trace. Runs before this version did not record one.</p> : (
          <ol className="relative grid gap-0 border-l border-line2 pl-5">{r.tools.map((x, i) => <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="relative py-1.5">
            <span className={cx('absolute top-2.5 -left-[27px] grid size-3.5 place-items-center rounded-full', x.ok ? 'bg-accent text-bg' : 'bg-critical text-bg')}>{x.ok ? <Check className="size-2.5" aria-hidden /> : <CircleAlert className="size-2.5" aria-hidden />}</span>
            <span className="text-[13px]">{tool(x.tool)}</span><span className="num ml-2 text-xs text-faint">{x.ms} ms</span>{x.note && <span className="block text-xs text-dim">{x.note}</span>}</motion.li>)}</ol>)}</div>
        {r.approvalIds?.length > 0 && <p className="rounded-md bg-moderate/10 px-3 py-2 text-[13px]">This run asked a person to decide {r.approvalIds.length} recommendation{r.approvalIds.length > 1 ? 's' : ''}. <Link to="/command/approvals" className="underline underline-offset-2">Open approvals</Link></p>}
        <div><Label>Input</Label><pre className="max-h-60 overflow-auto rounded-md bg-bg p-3 text-xs text-dim">{JSON.stringify(r.input, null, 2)}</pre></div>
        <div><Label>Output</Label><pre className="max-h-80 overflow-auto rounded-md bg-bg p-3 text-xs text-dim">{r.output ? JSON.stringify(r.output, null, 2) : 'No output'}</pre></div>
      </div>}
    </Dialog>
  )
}

/* -------------------------------------------------------------- advisories */
const LN: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी' }
const AUDIENCE_LABEL: Record<Audience, string> = { residents: 'Residents', travellers: 'Travellers', vulnerable: 'Vulnerable people' }
export function Advisories() {
  const q = useAdvisories(), o = useOverview(), approvals = useApprovals(), alerts = useOfficialAlerts(), [hazard, setHazard] = useState(''), [lang, setLang] = useState<Lang>('en')
  const [audience, setAudience] = useState<Audience>('residents'), [langs, setLangs] = useState<Lang[]>(['en', 'hi', 'mr'])
  const draft = useAct(() => api('/advisories/generate', { body: { hazardZoneId: hazard, audience, languages: langs } }), 'Draft written. Review it below before anything is sent.', ['advisories', 'approvals', 'agents'])
  const pending = approvals.data?.items.filter((a) => a.kind === 'public_advisory' && a.status === 'pending') ?? []
  return (
    <div className="pt-2">
      <PageHead over="Advisories" title="Drafted by the agent, sent by a person." note="The advisory agent writes English, Hindi and Marathi text from reviewed safety guidance and the hazard details. Nothing reaches citizens until someone approves it. Official IMD, NDMA and municipal instructions always come first." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <Panel title="Write a new draft">
            {!o.data ? <Loading rows={1} /> : !o.data.hazards.length ? <p className="text-dim">Drafts are written for an active hazard area. Mark one on the Risk screen first.</p> : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
                <Select label="Hazard and geographic scope" value={hazard} onChange={(e) => setHazard(e.target.value)} hint="The message goes to people whose saved home or open report is within 3 km of this hazard area."><option value="">Choose a hazard area</option>{o.data.hazards.map((h) => <option key={h.id} value={h.id}>{h.kind}: {h.name}, severity {h.severity}, {h.verification}{h.isSimulated ? ' (drill)' : ''}</option>)}</Select>
                <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                  <Segments label="Audience" value={audience} onChange={setAudience} options={AUDIENCES.map((a) => ({ value: a, label: AUDIENCE_LABEL[a] }))} />
                  <fieldset><legend className="mb-1.5 text-xs text-dim">Languages</legend><div className="flex gap-1.5">{(['en', 'hi', 'mr'] as Lang[]).map((l) => { const on = langs.includes(l); return <button key={l} type="button" aria-pressed={on} disabled={l === 'en'} title={l === 'en' ? 'English is always included' : undefined} onClick={() => setLangs((x) => on ? x.filter((y) => y !== l) : [...x, l])} className={cx('h-9 rounded-md px-3 text-[13px] transition-colors', on ? 'bg-ink text-bg' : 'bg-raised text-dim hover:text-ink')}>{LN[l]}</button> })}</div></fieldset>
                  <Button look="solid" icon={Sparkles} disabled={!hazard} busy={draft.isPending} onClick={() => draft.mutate()} className="ml-auto">Draft advisory</Button>
                </div>
                <p className="text-xs text-faint">The agent picks reviewed safety steps for the hazard type, may reword only the situation sentence, and checks its own output for added numbers, links and wrong script before it reaches you.</p>
              </div>
            )}
          </Panel>
          {pending.length > 0 && <Panel title="Waiting for approval" aside={<span className="num text-[13px] text-moderate">{pending.length}</span>}><div className="grid grid-cols-[minmax(0,1fr)] gap-3">{pending.map((a) => <ApprovalCard key={a.id} a={a} />)}</div></Panel>}
          <Panel title="All advisories" aside={<Segments label="Language" value={lang} onChange={setLang} options={(['en', 'hi', 'mr'] as Lang[]).map((l) => ({ value: l, label: LN[l] }))} />}>
            <Load q={q} rows={3} empty={<Empty icon={Megaphone} title="No advisories yet" />}>{(d) => (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">{d.items.map((a) => <li key={a.id} className="rounded-lg bg-raised/45 p-4">
                <div className="flex flex-wrap items-center gap-2"><Tag tone={a.status === 'approved' ? 'good' : a.status === 'rejected' ? 'neutral' : 'warn'}>{a.status === 'approved' ? 'Sent' : a.status === 'rejected' ? 'Rejected' : 'Draft'}</Tag><span className="text-[13px] text-dim">{a.hazardKind ? `${a.hazardKind}, ` : ''}{a.area}, severity {a.severity}{a.audience ? `, for ${AUDIENCE_LABEL[a.audience as Audience]?.toLowerCase() ?? a.audience}` : ''}</span>{a.isSimulated && <SimTag />}<span className="ml-auto text-xs text-faint">{ago(a.approvedAt ?? a.createdAt)}</span></div>
                <p lang={lang} className="mt-2 whitespace-pre-line">{a.content[lang] || a.content.en}</p>
                {a.sources.length > 0 && <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-faint">{a.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="hover:text-ink">{s.name}</a>)}</p>}
              </li>)}</ul>
            )}</Load>
          </Panel>
        </div>
        <Panel title="Official warnings in force" aside={<span className="text-xs text-faint">NDMA SACHET</span>}>
          {alerts.isPending ? <Loading rows={3} /> : alerts.error ? <Failed error={alerts.error} retry={() => void alerts.refetch()} /> : <>
            {alerts.data!.status?.lastError && <p className="mb-3 text-[13px] text-moderate">Last fetch failed: {alerts.data!.status.lastError}</p>}
            {!alerts.data!.items.length ? <p className="text-dim">No active warnings were received in the last three days.</p> : (
              <ul className="grid max-h-[720px] gap-3 overflow-y-auto pr-1">{alerts.data!.items.map((a) => <li key={a.id} className={cx('border-l-2 pl-3', a.areaMatch ? 'border-critical' : 'border-line2')}>
                <p className="text-[13px]">{a.headline}</p><p className="mt-1 text-xs text-faint">{[a.sender, a.area, a.severity].filter(Boolean).join(', ')}. {ago(a.issuedAt)}.{a.areaMatch ? ' Covers the operating area.' : ''}</p>
                <a href={a.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-dim hover:text-ink">Original<ExternalLink className="size-3" aria-hidden /></a></li>)}</ul>
            )}
          </>}
        </Panel>
      </div>
    </div>
  )
}
