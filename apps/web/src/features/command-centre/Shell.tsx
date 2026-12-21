import { Activity, BadgeCheck, Bot, Building2, RadioTower, Database, FileSearch, Gauge, LayoutGrid, LogOut, Map as MapIcon, Megaphone, Route, Settings as Cog, ShieldAlert, Siren, Tent, Users, Waypoints, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { setCrisis } from '../../app/ui.ts'
import { AreaSwitch } from '../../components/ui/areas.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { SimTag } from '../../components/ui/core.tsx'
import { Confirm } from '../../components/ui/overlay.tsx'
import { signOut } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'
import { useAnalytics, useApprovals, useMe, useOverview } from '../../lib/live.ts'
import { ConnectionPill } from '../citizen/Shell.tsx'

const NAV: { group: string; items: { to: string; label: string; icon: LucideIcon; end?: boolean }[] }[] = [
  { group: 'Operate', items: [
    { to: '/command', label: 'Overview', icon: LayoutGrid, end: true }, { to: '/command/approvals', label: 'Approvals', icon: BadgeCheck }, { to: '/command/broadcast', label: 'Broadcast', icon: RadioTower }, { to: '/command/map', label: 'Live map', icon: MapIcon }, { to: '/command/incidents', label: 'Incidents', icon: Siren },
    { to: '/command/crowd', label: 'Crowd intelligence', icon: Waypoints }, { to: '/command/risk', label: 'Risk', icon: Gauge }, { to: '/command/evacuation', label: 'Evacuation', icon: Route },
    { to: '/command/shelters', label: 'Shelters', icon: Tent }, { to: '/command/buildings', label: 'Buildings', icon: Building2 }, { to: '/command/responders', label: 'Responders', icon: Users },
  ] },
  { group: 'Intelligence', items: [{ to: '/command/agents', label: 'Agents', icon: Bot }, { to: '/command/advisories', label: 'Advisories', icon: Megaphone }, { to: '/command/data', label: 'Data sources', icon: Database }] },
  { group: 'Records', items: [{ to: '/command/audit', label: 'Audit log', icon: FileSearch }, { to: '/command/settings', label: 'Settings and drill', icon: Cog }] },
]

export function CommandShell() {
  const me = useMe(), here = useLocation(), [leaving, setLeaving] = useState(false)
  const sim = useOverview().data?.simulation, approvals = useApprovals().data?.items.filter((a) => a.status === 'pending').length ?? 0, critical = useAnalytics().data?.totals?.critical ?? 0
  useEffect(() => { setCrisis(critical > 0); return () => setCrisis(false) }, [critical])
  return (
    <div className="lg:p-3">
      <div className="frame min-h-dvh lg:grid lg:min-h-[calc(100dvh-1.5rem)] lg:grid-cols-[232px_minmax(0,1fr)] lg:rounded-xl">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--z-toast) focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-bg">Skip to content</a>
        <aside className="hidden border-r border-line lg:block">
          <div className="sticky top-3 flex h-[calc(100dvh-1.5rem)] flex-col overflow-y-auto p-4">
            <Link to="/command" className="mb-1 rounded-md px-2 pt-2" aria-label="Command centre overview"><Logo /></Link>
            <p className="mb-6 px-2 text-xs text-faint">Command centre</p>
            <nav aria-label="Command centre" className="grid grid-cols-[minmax(0,1fr)] gap-5">
              {NAV.map((g) => <div key={g.group}><p className="mb-1.5 px-3 text-xs text-faint">{g.group}</p><div className="grid grid-cols-[minmax(0,1fr)] gap-0.5">{g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] transition-colors', isActive ? 'bg-ink text-bg' : 'text-dim hover:bg-raised hover:text-ink')}>
                  <n.icon className="size-4" strokeWidth={1.7} aria-hidden /><span className="flex-1">{n.label}</span>
                  {n.to === '/command/approvals' && approvals > 0 && <span className="num rounded-sm bg-moderate px-1.5 text-[11px] text-bg" title={`${approvals} decisions waiting`}>{approvals}</span>}
                </NavLink>))}</div></div>)}
            </nav>
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-line px-1 pt-4"><span className="min-w-0"><span className="block truncate text-[13px]">{me.profile.fullName}</span><span className="block text-xs text-faint">{me.roles.includes('ADMIN') ? 'Administrator' : 'Authority'}</span></span><button type="button" onClick={() => setLeaving(true)} aria-label="Sign out" className="grid size-8 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"><LogOut className="size-4" aria-hidden /></button></div>
          </div>
        </aside>
        <div className="min-w-0 pb-10">
          <header className="sticky top-0 z-(--z-nav) bg-bg/86 backdrop-blur-md lg:rounded-tr-xl">
            <div className="flex h-16 items-center gap-2 px-4 sm:px-6 lg:px-8">
              <Link to="/command" className="mr-auto rounded-md lg:hidden" aria-label="Command centre overview"><Logo /></Link>
              <div className="hidden flex-1 lg:block"><AreaSwitch className="inline-flex" /></div>
              {approvals > 0 && <Link to="/command/approvals" className="hidden h-8 items-center gap-2 rounded-md bg-moderate/14 px-3 text-[13px] text-moderate hover:bg-moderate/22 sm:inline-flex"><ShieldAlert className="size-3.5" aria-hidden />{approvals} waiting for a decision</Link>}
              {critical > 0 && <span className="hidden h-8 items-center gap-2 rounded-md bg-critical/16 px-3 text-[13px] text-[#f7b0ab] sm:inline-flex"><Activity className="size-3.5" aria-hidden />{critical} critical open</span>}
              <ConnectionPill />
              <button type="button" onClick={() => setLeaving(true)} aria-label="Sign out" className="grid size-9 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink lg:hidden"><LogOut className="size-4" aria-hidden /></button>
            </div>
            <AreaSwitch className="mx-4 mb-2 flex sm:mx-6 lg:hidden" />
            <nav aria-label="Command centre" className="flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:px-6 lg:hidden">
              {NAV.flatMap((g) => g.items).map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex h-8 shrink-0 items-center gap-2 rounded-md px-3 text-[13px]', isActive ? 'bg-ink text-bg' : 'bg-raised/60 text-dim')}><n.icon className="size-3.5" aria-hidden />{n.label}</NavLink>)}
            </nav>
          </header>
          {sim && <div role="status" className="mx-4 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-dashed border-moderate/50 px-3 py-2 text-[13px] text-dim sm:mx-6 lg:mx-8"><SimTag>Drill {sim.status}</SimTag>Bandra flood exercise. Simulated items carry this tag everywhere. <Link to="/command/settings" className="text-ink underline-offset-2 hover:underline">Drill controls</Link></div>}
          <main id="main" className="px-4 sm:px-6 lg:px-8">
            <AnimatePresence mode="wait"><motion.div key={here.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26 }}><Outlet /></motion.div></AnimatePresence>
          </main>
        </div>
      </div>
      <Confirm open={leaving} onClose={() => setLeaving(false)} onConfirm={() => void signOut()} title="Sign out?" action="Sign out">You will need to sign in again to see incidents and approvals.</Confirm>
    </div>
  )
}
