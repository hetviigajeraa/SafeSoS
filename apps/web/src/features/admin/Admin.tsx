import { zodResolver } from '@hookform/resolvers/zod'
import { SignInInput } from '@safesos/shared'
import { BadgeCheck, Bell, Bot, Building2, Database, Eye, FileClock, FileSearch, Gauge, House, KeyRound, LifeBuoy, LogOut, Map as MapIcon, Megaphone, Navigation, RadioTower, Route, Settings, ShieldCheck, Siren, Smartphone, Tent, Truck, User, Users, Waypoints, LayoutGrid, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate } from 'react-router'
import { AreaSwitch } from '../../components/ui/areas.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { Button, Failed, Loading, PageHead, Panel, Stat } from '../../components/ui/core.tsx'
import { Input } from '../../components/ui/form.tsx'
import { Confirm } from '../../components/ui/overlay.tsx'
import { ApiFailure, isAdmin, signIn, signOut, useSession } from '../../lib/api.ts'
import { useAnalytics } from '../../lib/live.ts'
import { ConnectionPill } from '../citizen/Shell.tsx'

/** The door to the admin page. It checks nothing itself: the server holds the password and the role. */
export function AdminSignIn() {
  const me = useSession((s) => s.me), ready = useSession((s) => s.ready), [problem, setProblem] = useState<string | null>(null)
  const { register, handleSubmit, formState: { errors: e, isSubmitting } } = useForm({ resolver: zodResolver(SignInInput), defaultValues: { email: '', password: '' } })
  if (ready && isAdmin(me)) return <Navigate to="/admin" replace />
  const enter = async (v: { email: string; password: string }) => {
    setProblem(null)
    try { if (!isAdmin(await signIn(v.email, v.password))) { await signOut(); setProblem('This is not an administrator account.') } } catch (x) { setProblem(x instanceof ApiFailure ? x.message : 'Something went wrong. Try again.') }
  }
  return (
    <main className="grid min-h-dvh place-items-center p-4 sm:p-6"><div className="frame w-full max-w-[440px] rounded-xl p-6 shadow-float sm:p-8">
      <Link to="/" aria-label="SafeSOS start page" className="inline-block rounded-md"><Logo /></Link>
      <h1 className="headline mt-8 mb-6 text-[34px]">Administrator<br /><span className="text-ink/45">sign in.</span></h1>
      <form noValidate onSubmit={handleSubmit(enter)} className="grid gap-4">
        {problem && <p role="alert" className="rounded-md bg-critical/14 px-3 py-2.5 text-[#f7b0ab]">{problem}</p>}
        <Input label="Admin ID" type="email" autoComplete="username" {...register('email')} error={e.email && 'Enter the admin ID. It looks like an email address.'} />
        <Input label="Password" type="password" autoComplete="current-password" {...register('password')} error={e.password && 'Enter the password'} />
        <Button type="submit" look="solid" size="lg" busy={isSubmitting}>Sign in</Button>
      </form>
      <Link to="/signin" className="mt-6 inline-block text-[13px] text-dim underline-offset-2 hover:text-ink hover:underline">Not an administrator? Use the normal sign-in</Link>
    </div></main>
  )
}

const GROUPS: { title: string; note: string; items: [string, string, string, LucideIcon][] }[] = [
  { title: 'Administration', note: 'Only for you', items: [['/admin/people', 'People and access', 'Make someone an officer or responder', KeyRound]] },
  { title: 'Command centre', note: 'For officers', items: [['/command', 'Overview', 'What is happening now', LayoutGrid], ['/command/broadcast', 'Broadcast', 'Send emergency alerts', RadioTower], ['/command/approvals', 'Approvals', 'Decisions waiting for a person', BadgeCheck], ['/command/map', 'Live map', 'Everything on one map', MapIcon], ['/command/incidents', 'Incidents', 'All SOS reports', Siren], ['/command/crowd', 'Crowd intelligence', 'Related reports', Waypoints], ['/command/risk', 'Risk', 'Risk by area', Gauge], ['/command/evacuation', 'Evacuation', 'Escape routes', Route], ['/command/shelters', 'Shelters', 'Places and status', Tent], ['/command/buildings', 'Buildings', 'Exits and floor plans', Building2], ['/command/responders', 'Responders', 'Teams and availability', Users], ['/command/agents', 'Agents', 'What each AI agent did', Bot], ['/command/advisories', 'Advisories', 'Local safety advice', Megaphone], ['/command/data', 'Data sources', 'Datasets and imports', Database], ['/command/audit', 'Audit log', 'Who did what', FileSearch], ['/command/settings', 'Settings and drill', 'Connections and practice mode', Settings]] },
  { title: 'Citizen app', note: 'For the public', items: [['/app', 'Escape plan', 'Route to a shelter', Navigation], ['/app/sos', 'SOS', 'Ask for help', LifeBuoy], ['/vision', 'Vision copilot', 'Camera and voice help', Eye], ['/app/shelters', 'Shelters', 'Places nearby', Tent], ['/app/area', 'My area', 'Local risk', House], ['/app/safety', 'Safety', 'What to do', ShieldCheck], ['/app/alerts', 'Alerts', 'Warnings received', Bell], ['/app/reports', 'My reports', 'SOS history', FileClock], ['/app/mesh', 'Offline mesh', 'Simulation', Smartphone], ['/app/profile', 'Profile', 'Home and contacts', User]] },
  { title: 'Responder', note: 'For rescue teams', items: [['/responder', 'Assignments', 'Accept and update calls', Truck]] },
]

export function AdminFrame({ children }: { children: ReactNode }) {
  const [leaving, setLeaving] = useState(false)
  return (
    <div className="lg:p-3">
      <div className="frame min-h-dvh lg:min-h-[calc(100dvh-1.5rem)] lg:rounded-xl">
        <header className="sticky top-0 z-(--z-nav) flex h-16 items-center gap-3 bg-bg/86 px-4 backdrop-blur-md sm:px-6 lg:rounded-t-xl lg:px-8">
          <Logo /><div className="flex-1"><AreaSwitch className="hidden lg:inline-flex" /></div><ConnectionPill />
          <button type="button" onClick={() => setLeaving(true)} aria-label="Sign out" className="grid size-9 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"><LogOut className="size-4" aria-hidden /></button>
        </header>
        <AreaSwitch className="mx-4 mb-4 flex sm:mx-6 lg:hidden" />
        <main id="main" className="mx-auto max-w-7xl px-4 pt-2 pb-12 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
      <Confirm open={leaving} onClose={() => setLeaving(false)} onConfirm={() => void signOut()} title="Sign out?" action="Sign out">You will need the admin ID and password to come back.</Confirm>
    </div>
  )
}

export function AdminPage() {
  const me = useSession((s) => s.me)!, a = useAnalytics(), t = a.data?.totals, ops = a.data?.ops
  return (
    <AdminFrame>
      <PageHead over="Admin" title="Everything in one place." note={`Signed in as ${me.email}. Decisions and changes are kept in the audit log.`} />
      <Panel className="mb-6">{a.error ? <Failed error={a.error} retry={() => void a.refetch()} /> : !t || !ops ? <Loading rows={1} /> : <div className="grid grid-cols-2 gap-4 lg:grid-cols-4"><Stat label="Open incidents" value={t.active} /><Stat label="Critical, open" value={t.critical} tone={t.critical ? '#e65c55' : '#a5e5b1'} /><Stat label="Waiting for a decision" value={ops.pendingApprovals} tone={ops.pendingApprovals ? '#e5c66b' : '#a5e5b1'} /><Stat label="Responders free" value={`${ops.available}/${ops.responders}`} /></div>}</Panel>
      <div className="grid gap-8">{GROUPS.map((g) => (
        <section key={g.title}><h2 className="mb-3 text-xl">{g.title} <span className="text-[13px] text-faint">{g.note}</span></h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{g.items.map(([to, label, note, Icon]) => (
            <li key={to}><Link to={to} className="flex h-full items-center gap-3 rounded-md bg-raised/60 p-3 transition-colors hover:bg-raised"><span className="grid size-9 shrink-0 place-items-center rounded-md bg-bg text-accent"><Icon className="size-[18px]" strokeWidth={1.7} aria-hidden /></span><span className="min-w-0"><span className="block font-medium">{label}</span><span className="block text-[13px] text-dim">{note}</span></span></Link></li>))}</ul>
        </section>))}</div>
    </AdminFrame>
  )
}
