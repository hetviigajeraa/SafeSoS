import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Database, ExternalLink, FileSearch, Upload } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import { Button, Dot, Empty, Load, PageHead, Panel, Tag } from '../../components/ui/core.tsx'
import { Select } from '../../components/ui/form.tsx'
import { toast } from '../../components/ui/overlay.tsx'
import { api, useSession } from '../../lib/api.ts'
import { ago, cx, stamp } from '../../lib/format.ts'
import { useDatasets, useIntegrations, useMe } from '../../lib/live.ts'
import { KV, SimPanel, useAct } from './kit.tsx'

const STATE = { live: { tone: 'good', label: 'Working', c: '#a5e5b1' }, configured: { tone: 'info', label: 'Configured', c: '#6fb6d6' }, needs_setup: { tone: 'warn', label: 'Needs setup', c: '#e5c66b' }, error: { tone: 'bad', label: 'Failing', c: '#e65c55' }, off: { tone: 'neutral', label: 'Off', c: '#828e85' } } as const
const KIND_LABEL: Record<string, string> = { historical: 'Historical record', reanalysis: 'Model reanalysis', current: 'Current observation', forecast: 'Forecast' }

/* ------------------------------------------------------------ data sources */
export function DataSources() {
  const ints = useIntegrations(), ds = useDatasets(), imports = useQuery({ queryKey: ['imports'], queryFn: () => api<{ items: any[] }>('/datasets/imports') })
  const file = useRef<HTMLInputElement>(null), [target, setTarget] = useState<string | null>(null)
  const run = useAct((v: { resourceKey: string; csv?: string }) => api<any>('/datasets/import', { body: v }), (r) => `Import finished: ${r?.rowsWritten ?? 0} rows written${r?.rowsRejected ? `, ${r.rowsRejected} rejected` : ''}`, ['datasets', 'imports', 'risk', 'analytics'])
  const upload = async (f: File | undefined) => {
    if (!f || !target) return
    if (f.size > 3_400_000) return toast('That file is larger than 3.4 MB. Split it first.', 'error')
    run.mutate({ resourceKey: target, csv: await f.text() })
  }
  return (
    <div className="pt-2">
      <PageHead over="Data sources" title="What the picture is built from." note="Every source is labelled as a historical record, a model reanalysis, a current observation or a citizen report. Historical rainfall is context, never a live reading." />
      <Panel title="Live feeds and services" className="mb-4">
        <Load q={ints} rows={4}>{(d) => (
          <ul className="grid gap-x-6 gap-y-3 md:grid-cols-2">{d.items.map((i) => <li key={i.key} className="flex items-start gap-3 rounded-md bg-raised/40 p-3"><span className="mt-1.5"><Dot color={STATE[i.state].c} pulse={i.state === 'live'} /></span>
            <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2">{i.name}<Tag tone={STATE[i.state].tone}>{STATE[i.state].label}</Tag></span><span className="mt-0.5 block text-[13px] text-dim">{i.detail}</span>{i.lastOkAt && <span className="block text-xs text-faint">Last success {ago(i.lastOkAt)}</span>}</span></li>)}</ul>
        )}</Load>
      </Panel>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Datasets" aside={ds.data && <Tag tone={ds.data.dataGovKey ? 'good' : 'warn'}>{ds.data.dataGovKey ? 'data.gov.in key set' : 'No data.gov.in key: CSV upload only'}</Tag>}>
          <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
          <Load q={ds} rows={3} empty={<Empty icon={Database} title="No datasets registered" />}>{(d) => (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">{d.items.map((r: any) => <li key={r.id} className="rounded-lg bg-raised/45 p-4">
              <div className="flex flex-wrap items-start gap-2"><span className="min-w-0 flex-1"><span className="block text-[15px]">{r.title}</span><span className="text-[13px] text-dim">{r.publisher ?? r.source}, {r.coverage}</span></span><Tag tone={r.kind === 'historical' ? 'neutral' : r.kind === 'reanalysis' ? 'info' : 'good'}>{KIND_LABEL[r.kind] ?? r.kind}</Tag></div>
              <div className="mt-3"><KV rows={[['Period', r.periodStart && r.periodEnd ? `${r.periodStart} to ${r.periodEnd}` : '-'], ['Records', r.recordCount ?? 0], ['Last import', r.lastImportedAt ? `${stamp(r.lastImportedAt)}` : 'Never'], ['Licence', r.licence ?? '-']]} /></div>
              {r.limitations && <p className="mt-2 text-xs text-faint">{r.limitations}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {r.access !== 'csv' && <Button size="sm" disabled={r.source === 'data.gov.in' && !d.dataGovKey} busy={run.isPending && run.variables?.resourceKey === r.resourceKey && !run.variables?.csv} onClick={() => run.mutate({ resourceKey: r.resourceKey })}>Import from API</Button>}
                {r.access !== 'api' && <Button size="sm" look="ghost" icon={Upload} busy={run.isPending && run.variables?.resourceKey === r.resourceKey && !!run.variables?.csv} onClick={() => { setTarget(r.resourceKey); file.current?.click() }}>Upload CSV</Button>}
                <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 px-2 text-[13px] text-dim hover:text-ink">Source<ExternalLink className="size-3.5" aria-hidden /></a>
              </div></li>)}</ul>
          )}</Load>
        </Panel>
        <Panel title="Import history">
          <Load q={imports} rows={3} empty={<p className="text-dim">Nothing imported yet.</p>}>{(d) => (
            <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{d.items.map((l) => <li key={l.id} className="rounded-md bg-raised/40 p-3 text-[13px]"><span className="flex items-center justify-between gap-2"><span className="truncate">{l.title}</span><Tag tone={l.status === 'succeeded' ? 'good' : l.status === 'failed' ? 'bad' : 'warn'}>{l.status}</Tag></span>
              <span className="mt-1 block text-xs text-faint">{l.method}, {l.rowsWritten} written, {l.rowsRejected} rejected, {ago(l.startedAt)}</span>{l.error && <span className="mt-1 block text-xs text-[#f59a94]">{l.error}</span>}</li>)}</ul>
          )}</Load>
        </Panel>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------- audit */
const ENTITIES = ['incident', 'approval', 'responder_assignment', 'public_advisory', 'critical_escalation', 'shelter', 'hazard', 'cluster', 'responder', 'dataset', 'simulation', 'profile']
export function Audit() {
  const [page, setPage] = useState(1), [entity, setEntity] = useState(''), [open, setOpen] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['audit', page, entity], placeholderData: (p) => p, queryFn: () => api<{ items: any[]; total: number }>(`/audit?page=${page}&pageSize=30${entity ? `&entity=${entity}` : ''}`) })
  const total = q.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / 30))
  return (
    <div className="pt-2">
      <PageHead over="Audit log" title="Who did what, and when." note="Every decision, override, import and drill action is written here by the server. Entries cannot be edited from the interface.">
        <Select label="Kind of record" hideLabel small value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1) }} className="w-56"><option value="">All records</option>{ENTITIES.map((e) => <option key={e} value={e}>{e.replace(/_/g, ' ')}</option>)}</Select>
      </PageHead>
      <Panel bodyClass="-mx-4 -mb-4 overflow-x-auto">
        <Load q={q} rows={10} empty={<Empty icon={FileSearch} title="No entries" />}>{(d) => (
          <table className="w-full min-w-[720px] text-left text-[13px]"><thead className="text-xs text-faint"><tr className="border-b border-line">{['When', 'Role', 'Action', 'Record', ''].map((h, i) => <th key={i} scope="col" className="px-4 py-2.5 font-normal">{h}</th>)}</tr></thead>
            <tbody>{d.items.map((r) => <Fragment key={r.id}>
              <tr className="border-b border-line"><td className="num px-4 py-2.5 text-dim" title={stamp(r.createdAt)}>{stamp(r.createdAt)}</td><td className="px-4 py-2.5">{r.actorRole ?? 'system'}</td><td className="px-4 py-2.5">{r.action}</td><td className="num px-4 py-2.5 text-dim">{r.entity}{r.entityId ? ` ${String(r.entityId).slice(0, 8)}` : ''}</td>
                <td className="px-4 py-2.5 text-right">{r.detail && Object.keys(r.detail).length > 0 && <Button size="sm" look="ghost" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Hide' : 'Details'}</Button>}</td></tr>
              {open === r.id && <tr className="border-b border-line"><td colSpan={5} className="px-4 pb-3"><pre className="overflow-auto rounded-md bg-bg p-3 text-xs text-dim">{JSON.stringify(r.detail, null, 2)}</pre></td></tr>}
            </Fragment>)}</tbody></table>
        )}</Load>
      </Panel>
      {total > 30 && <nav aria-label="Pages" className="mt-3 flex items-center justify-end gap-2 text-[13px] text-dim"><span className="num">Page {page} of {pages}</span><Button size="sm" look="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button><Button size="sm" look="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older<ChevronRight className="size-4" aria-hidden /></Button></nav>}
    </div>
  )
}

/* ---------------------------------------------------------------- settings */
export function Settings() {
  const me = useMe(), config = useSession((s) => s.config), ints = useIntegrations()
  return (
    <div className="pt-2">
      <PageHead over="Settings" title="Drill, account and system." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Panel title="Bandra flood drill" className="lg:row-span-2"><SimPanel full /></Panel>
        <Panel title="Your account"><KV rows={[['Name', me.profile.fullName], ['Email', me.email], ['Roles', me.roles.join(', ')]]} /><p className="mt-3 text-xs text-faint">Roles are granted on the server. The interface cannot change them.</p></Panel>
        <Panel title="System">
          <KV rows={[['Database and sign-in', config?.mode === 'supabase' ? 'Supabase' : 'Embedded PostgreSQL with local accounts'], ['Language model', config?.ai ?? 'Not configured: rules and templates'], ['Demo accounts', config?.demo ? 'Enabled' : 'Disabled']]} />
          {ints.data && <ul className="mt-4 grid gap-1.5 border-t border-line pt-3">{ints.data.items.map((i) => <li key={i.key} className={cx('flex items-center gap-2 text-[13px]')}><Dot color={STATE[i.state].c} /><span className="flex-1 truncate">{i.name}</span><span className="text-xs text-faint">{STATE[i.state].label}</span></li>)}</ul>}
        </Panel>
      </div>
    </div>
  )
}
