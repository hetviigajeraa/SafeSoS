import { LANGS, type Lang } from '@safesos/shared'
import { Bell, Eye, FileClock, House, LifeBuoy, LogOut, Navigation, Phone, ShieldCheck, Tent, User, Wifi, WifiOff, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useT, type Key } from '../../app/i18n.ts'
import { setLang, useUi } from '../../app/ui.ts'
import { AreaSwitch } from '../../components/ui/areas.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { Dot, SimTag } from '../../components/ui/core.tsx'
import { Confirm } from '../../components/ui/overlay.tsx'
import { signOut, useNet } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'
import { useLive, useMe, useNotifications, useOverview } from '../../lib/live.ts'
import { ActiveStrip } from '../broadcast/Warning.tsx'
import { startSync, useReports } from '../sos/queue.ts'

const NAV: { to: string; key: Key; icon: LucideIcon; end?: boolean }[] = [
  { to: '/app', key: 'escapePlan', icon: Navigation, end: true }, { to: '/app/shelters', key: 'shelters', icon: Tent }, { to: '/app/sos', key: 'sos', icon: LifeBuoy }, { to: '/app/area', key: 'myArea', icon: House }, { to: '/app/safety', key: 'safety', icon: ShieldCheck },
]
const MORE: typeof NAV = [{ to: '/vision', key: 'vision', icon: Eye }, { to: '/app/reports', key: 'reports', icon: FileClock }, { to: '/app/alerts', key: 'alerts', icon: Bell }, { to: '/app/profile', key: 'profile', icon: User }]

export function useConnection() {
  const n = useNet(), live = useLive((s) => s.connected), { t } = useT()
  const up = n.online && n.reachable && !n.simulatedOutage
  return { up, live, simulated: n.simulatedOutage, label: up ? t('online') : t('offline') }
}
export function ConnectionPill() {
  const c = useConnection(), waiting = useReports((s) => s.items.filter((r) => r.state !== 'submitted' && r.state !== 'failed').length)
  return (
    <span role="status" title={c.up ? (c.live ? 'Connected. Updates arrive as they happen.' : 'Connected. Live updates are reconnecting.') : c.simulated ? 'The simulation has switched this device to offline.' : 'No connection. Saved information is shown.'} className={cx('inline-flex h-8 items-center gap-2 rounded-md px-3 text-[13px]', c.up ? 'bg-raised/70 text-dim' : 'bg-moderate/15 text-moderate')}>
      {c.up ? <Dot color={c.live ? '#a5e5b1' : '#e5c66b'} /> : <WifiOff className="size-3.5" aria-hidden />}{c.label}{waiting > 0 && <span className="num">· {waiting}</span>}
    </span>
  )
}
const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी' }
export const LangPicker = ({ className }: { className?: string }) => { const lang = useUi((s) => s.lang); return <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as Lang)} className={cx('h-8 rounded-md border border-line2 bg-bg px-2 text-[13px]', className)}>{LANGS.map((l) => <option key={l} value={l} lang={l}>{LANG_NAME[l]}</option>)}</select> }

export function CitizenShell() {
  const { t } = useT(), here = useLocation(), me = useMe(), c = useConnection(), [leaving, setLeaving] = useState(false)
  const sim = useOverview().data?.simulation, unread = useNotifications().data?.items.filter((n) => !n.readAt).length ?? 0
  useEffect(startSync, [])
  useEffect(() => { useNet.setState({ simulatedOutage: sim?.connectivityOk === false }); return () => useNet.setState({ simulatedOutage: false }) }, [sim?.connectivityOk])
  const link = (n: (typeof NAV)[number]) => (
    <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex h-11 items-center gap-3 rounded-md px-3 transition-colors', isActive ? 'bg-ink text-bg' : 'text-dim hover:bg-raised hover:text-ink')}>
      <n.icon className="size-[18px]" strokeWidth={1.7} aria-hidden /><span className="flex-1">{t(n.key)}</span>{n.key === 'alerts' && unread > 0 && <span className="num rounded-sm bg-critical px-1.5 text-xs text-[#1b0b0a]">{unread}</span>}
    </NavLink>
  )
  return (
    <div className="lg:p-3" style={{ '--tabbar': '72px' } as React.CSSProperties}>
      <div className="frame min-h-dvh lg:grid lg:min-h-[calc(100dvh-1.5rem)] lg:grid-cols-[228px_minmax(0,1fr)] lg:rounded-xl">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-(--z-toast) focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-bg">Skip to content</a>
        <aside className="hidden border-r border-line lg:block">
          <div className="sticky top-3 flex h-[calc(100dvh-1.5rem)] flex-col p-4">
            <Link to="/app" className="mb-7 rounded-md px-2 pt-2" aria-label="SafeSOS home"><Logo /></Link>
            <nav aria-label="Main" className="grid gap-1">{NAV.map(link)}<div className="my-2 border-t border-line" />{MORE.map(link)}</nav>
            <div className="mt-auto grid gap-3"><a href="tel:112" className="flex h-11 items-center gap-3 rounded-md bg-critical/14 px-3 text-[#f7b0ab] hover:bg-critical/22"><Phone className="size-4" aria-hidden />{t('call112')}</a>
              <div className="flex items-center justify-between gap-2 px-1"><span className="truncate text-[13px] text-dim">{me.profile.fullName}</span><button type="button" onClick={() => setLeaving(true)} aria-label="Sign out" className="grid size-8 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"><LogOut className="size-4" aria-hidden /></button></div></div>
          </div>
        </aside>
        <div className="min-w-0 pb-[calc(92px+env(safe-area-inset-bottom))] lg:pb-10">
          <header className="sticky top-0 z-(--z-nav) flex h-16 items-center gap-2 bg-bg/86 px-4 backdrop-blur-md sm:px-6 lg:rounded-tr-xl lg:px-8">
            <Link to="/app" className="mr-auto rounded-md lg:hidden" aria-label="SafeSOS home"><Logo /></Link>
            <div className="hidden flex-1 lg:block"><AreaSwitch className="inline-flex" /></div>
            <ConnectionPill /><LangPicker className="hidden sm:block" />
            <Link to="/app/alerts" aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'} className="relative grid size-10 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink lg:hidden"><Bell className="size-[18px]" aria-hidden />{unread > 0 && <span className="num absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[10px] text-[#1b0b0a]">{unread}</span>}</Link>
            <Link to="/app/profile" aria-label="Profile" className="grid size-10 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink lg:hidden"><User className="size-[18px]" aria-hidden /></Link>
          </header>
          <AreaSwitch className="mx-4 mb-4 flex sm:mx-6 lg:hidden" />
          {sim && <div role="status" className="mx-4 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-dashed border-moderate/50 px-3 py-2 text-[13px] text-dim sm:mx-6 lg:mx-8"><SimTag>Exercise running</SimTag>The flood in Bandra is a drill, not a real emergency. A normal SOS is still treated as real.</div>}
          {!c.up && <div role="status" className="mx-4 mb-4 flex items-center gap-3 rounded-md bg-moderate/12 px-3 py-2.5 text-[13px] text-moderate sm:mx-6 lg:mx-8"><Wifi className="size-4 shrink-0" aria-hidden /><span>{c.simulated ? 'The drill has cut the connection. ' : 'No connection. '}You can still send an SOS. It waits on this phone and goes out when the connection returns.</span></div>}
          <ActiveStrip />
          <main id="main" className="px-4 sm:px-6 lg:px-8"><AnimatePresence mode="wait"><motion.div key={here.pathname} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}><Outlet /></motion.div></AnimatePresence></main>
        </div>
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-(--z-nav) grid grid-cols-5 items-end border-t border-line bg-bg/94 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('grid justify-items-center gap-1 rounded-md py-1 text-[11px]', n.key === 'sos' ? 'text-ink' : isActive ? 'text-ink' : 'text-faint')}>{({ isActive }) => <><span className={cx('grid place-items-center rounded-lg transition-colors', n.key === 'sos' ? '-mt-7 size-14 rounded-full bg-critical text-[#1b0b0a] shadow-float' : cx('h-8 w-12', isActive && 'bg-ink text-bg'))}><n.icon className={n.key === 'sos' ? 'size-6' : 'size-[19px]'} strokeWidth={1.8} aria-hidden /></span>{t(n.key)}</>}</NavLink>)}
        </nav>
      </div>
      <Confirm open={leaving} onClose={() => setLeaving(false)} onConfirm={() => void signOut()} title="Sign out?" action="Sign out">Saved shelters and reports that were delivered are removed from this device. Reports that are still waiting stay here and are sent when you sign in again.</Confirm>
    </div>
  )
}
