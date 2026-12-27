import type { OfficialAlert } from '@safesos/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BellOff, CheckCheck, ExternalLink, Landmark } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useT } from '../../app/i18n.ts'
import { Button, Dot, Empty, Load, PageHead, Segments, SimTag, Tag } from '../../components/ui/core.tsx'
import { toastError } from '../../components/ui/overlay.tsx'
import { api } from '../../lib/api.ts'
import { ago, cx, stamp } from '../../lib/format.ts'
import { useNotifications, useOfficialAlerts } from '../../lib/live.ts'
import { usePlace } from '../citizen/Home.tsx'
import { WarningList } from '../broadcast/Warning.tsx'
import { isActive, useWarnings } from '../broadcast/sync.ts'

export const OfficialRow = ({ a }: { a: OfficialAlert }) => (
  <li className="rounded-lg bg-raised/50 p-4">
    <div className="mb-2 flex flex-wrap items-center gap-2"><Tag icon={Landmark} tone="info">Official</Tag>{a.event && <Tag>{a.event}</Tag>}{a.severity && <Tag tone={/severe|extreme/i.test(a.severity) ? 'bad' : 'warn'}>{a.severity}</Tag>}{a.areaMatch && <Tag tone="good">Your region</Tag>}</div>
    <p lang={a.language?.slice(0, 2)} className="break-words">{a.headline}</p>{a.instruction && <p className="mt-2 text-[13px] text-dim">{a.instruction}</p>}
    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint"><span>{a.sender ?? a.source}</span><span>Issued {stamp(a.issuedAt)}</span>{a.expiresAt && <span>Until {stamp(a.expiresAt)}</span>}<a href={a.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-dim underline-offset-2 hover:text-ink hover:underline">Original<ExternalLink className="size-3" aria-hidden /></a></p>
  </li>
)

export function Alerts() {
  const { t } = useT(), [tab, setTab] = useState<'you' | 'emergency' | 'official'>(() => (useWarnings.getState().items.some((w) => isActive(w)) ? 'emergency' : 'you')), emergencies = useWarnings((s) => s.items.filter((w) => isActive(w)).length), mine = useNotifications(), official = useOfficialAlerts(usePlace()?.at ?? null), qc = useQueryClient()
  const read = useMutation({ mutationFn: () => api('/notifications/read', { body: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }), onError: toastError }), unread = mine.data?.items.filter((n) => !n.readAt).length ?? 0
  return (
    <div className="mx-auto max-w-3xl pt-2">
      <PageHead over={t('alerts')} title="For you, and across India.">{tab === 'you' && unread > 0 && <Button icon={CheckCheck} busy={read.isPending} onClick={() => read.mutate()}>Mark all read</Button>}</PageHead>
      <Segments label="Alert source" value={tab} onChange={setTab} options={[{ value: 'you', label: 'For you', count: unread }, { value: 'emergency', label: 'Emergency', count: emergencies }, { value: 'official', label: 'Official warnings', count: official.data?.items.length }]} className="mb-4" />
      {tab === 'emergency' ? <><WarningList /><Link to="/app/mesh" className="mt-4 inline-block text-[13px] text-dim underline-offset-2 hover:text-ink hover:underline">How phones could pass on a warning without a network (simulation)</Link></> : tab === 'you' ? (
        <Load q={mine} rows={4} empty={<Empty icon={BellOff} title="Nothing for you yet">Updates about your reports and approved local warnings arrive here.</Empty>}>
          {(d) => <ul className="grid gap-2">{d.items.map((n) => <li key={n.id} className={cx('rounded-lg p-4', n.readAt ? 'bg-raised/35' : 'bg-raised/80')}><div className="flex items-start gap-3"><span className="mt-2">{!n.readAt && <Dot color="#a5e5b1" />}</span><div className="min-w-0 flex-1"><p className="font-medium">{n.title}</p><p className="mt-1 text-dim">{n.body}</p><p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-faint">{ago(n.createdAt)}{n.isSimulated && <SimTag />}{n.incidentId && <Link to={`/app/reports/${n.incidentId}`} className="text-dim underline-offset-2 hover:text-ink hover:underline">Open report</Link>}</p></div></div></li>)}</ul>}
        </Load>
      ) : (
        <Load q={official} rows={4} empty={<Empty icon={BellOff} title="No official warnings in force">SafeSOS checks the NDMA SACHET feed every ten minutes.</Empty>}>{(d) => <><p className="mb-3 text-[13px] text-dim">From NDMA SACHET, the national warning feed. SafeSOS shows these as issued and does not edit them.{d.cachedAt && ` Saved copy from ${ago(d.cachedAt)}.`}</p><ul className="grid gap-2">{d.items.map((a) => <OfficialRow key={a.id} a={a} />)}</ul></>}</Load>
      )}
    </div>
  )
}
