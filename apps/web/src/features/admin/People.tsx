import type { Person } from '@safesos/shared'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Users } from 'lucide-react'
import { useState } from 'react'
import { Button, Empty, LinkButton, Load, PageHead, Panel, Switch, Tag } from '../../components/ui/core.tsx'
import { Input, Select } from '../../components/ui/form.tsx'
import { Dialog } from '../../components/ui/overlay.tsx'
import { api, useSession } from '../../lib/api.ts'
import { useAct } from '../command-centre/kit.tsx'
import { AdminFrame } from './Admin.tsx'

interface Crew { id: string; name: string; role: string; team: string | null; isSimulated: boolean }
interface PeopleData { people: Person[]; crew: Crew[]; teams: { id: string; name: string; kind: string }[] }
const ROLE_NAME: Record<string, string> = { ADMIN: 'Administrator', AUTHORITY: 'Authority', RESPONDER: 'Responder', CITIZEN: 'Citizen' }

/** Gives real accounts authority or responder access. The server checks that an administrator is asking. */
export function PeoplePage() {
  const me = useSession((s) => s.me)!, q = useQuery({ queryKey: ['people'], queryFn: () => api<PeopleData>('/admin/people') }), [find, setFind] = useState(''), [edit, setEdit] = useState<Person | null>(null)
  const list = (q.data?.people ?? []).filter((p) => `${p.fullName} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <AdminFrame>
      <LinkButton to="/admin" look="ghost" size="sm" icon={ArrowLeft} className="-ml-3">Admin</LinkButton>
      <PageHead over="People" title="Who can open what." note="Everyone who signs up starts as a citizen. Give officers authority access, and link rescue workers to a responder record so they can receive assignments." />
      <Input label="Find a person" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or email" className="mb-4 max-w-md" />
      <Panel bodyClass="-mx-4 -mb-4">
        <Load q={q} rows={5}>{() => list.length === 0 ? <Empty icon={Users} title="Nobody matches" /> : (
          <ul>{list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 last:border-0">
              <span className="min-w-0 flex-1"><span className="block font-medium break-words">{p.fullName}</span><span className="block text-[13px] break-all text-dim">{p.email}</span>{p.responder && <span className="block text-xs text-faint">{p.responder.name}, {p.responder.role}{p.responder.team ? `, ${p.responder.team}` : ''}</span>}</span>
              <span className="flex flex-wrap gap-1.5">{p.roles.map((r) => <Tag key={r} tone={r === 'CITIZEN' ? 'neutral' : 'good'}>{ROLE_NAME[r]}{r === 'AUTHORITY' && p.jurisdiction ? `, ${p.jurisdiction}` : ''}</Tag>)}</span>
              {p.id === me.id || p.roles.includes('ADMIN') ? <span className="text-xs text-faint">Changed from the command line</span> : <Button size="sm" onClick={() => setEdit(p)} aria-label={`Change access for ${p.fullName}`}>Change access</Button>}
            </li>))}</ul>
        )}</Load>
      </Panel>
      {edit && q.data && <AccessDialog key={edit.id} p={edit} d={q.data} onClose={() => setEdit(null)} />}
    </AdminFrame>
  )
}

function AccessDialog({ p, d, onClose }: { p: Person; d: PeopleData; onClose: () => void }) {
  const [authority, setAuthority] = useState(p.roles.includes('AUTHORITY')), [jurisdiction, setJurisdiction] = useState(p.jurisdiction ?? 'Mumbai')
  const [crew, setCrew] = useState(p.responder?.id ?? ''), [name, setName] = useState(p.fullName), [role, setRole] = useState(''), [teamId, setTeamId] = useState(d.teams[0]?.id ?? '')
  const save = useAct(() => api(`/admin/people/${p.id}`, { method: 'PATCH', body: { authority, jurisdiction: authority ? jurisdiction.trim() : null, responder: !crew ? null : crew === 'new' ? { name: name.trim(), role: role.trim(), teamId } : { id: crew } } }), 'Access updated', ['people', 'responders'])
  const bad = (authority && jurisdiction.trim().length < 2) || (crew === 'new' && (name.trim().length < 2 || role.trim().length < 2 || !teamId))
  return (
    <Dialog open onClose={onClose} title={`Access for ${p.fullName}`} footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look="solid" disabled={bad} busy={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })}>Save</Button></>}>
      <div className="grid gap-5">
        <div className="flex items-center justify-between gap-4"><span><span className="block">Authority access</span><span className="block text-[13px] text-dim">Opens the command centre and can send official alerts</span></span><Switch label="Authority access" checked={authority} onChange={setAuthority} /></div>
        {authority && <Input label="Area of authority" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} maxLength={80} error={jurisdiction.trim().length < 2 ? 'Enter the area, for example Mumbai' : undefined} />}
        <Select label="Responder record" value={crew} onChange={(e) => setCrew(e.target.value)} hint="Links this account to the person the command centre dispatches.">
          <option value="">Not a responder</option>
          {p.responder && <option value={p.responder.id}>{p.responder.name} (current)</option>}
          <option value="new">Create a new responder</option>
          {d.crew.map((r) => <option key={r.id} value={r.id}>{r.name}, {r.role}{r.isSimulated ? ' (simulated)' : ''}</option>)}
        </Select>
        {crew === 'new' && <div className="grid gap-4 rounded-lg bg-raised/50 p-4">
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          <Input label="Job" value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} placeholder="Paramedic" />
          <Select label="Team" value={teamId} onChange={(e) => setTeamId(e.target.value)}>{d.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          <p className="text-[13px] text-dim">They start off duty. To be recommended for a call, they must open the responder screen, turn on “Available for calls” and share their position.</p>
        </div>}
      </div>
    </Dialog>
  )
}
