import { LayoutGrid, LifeBuoy, RadioTower, Truck } from 'lucide-react'
import { NavLink } from 'react-router'
import { isAdmin, useSession } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'

const AREAS = [{ to: '/admin', label: 'Admin', icon: LayoutGrid }, { to: '/command', label: 'Command', icon: RadioTower }, { to: '/app', label: 'Citizen', icon: LifeBuoy }, { to: '/responder', label: 'Responder', icon: Truck }]

/** Moves between every part of SafeSOS. Administrators only; the server still checks every request. */
export function AreaSwitch({ className }: { className?: string }) {
  const me = useSession((s) => s.me)
  if (!isAdmin(me)) return null
  const areas = AREAS.filter((a) => a.to !== '/responder' || me!.roles.includes('RESPONDER'))
  return (
    <nav aria-label="Parts of SafeSOS" className={cx('gap-1 rounded-lg bg-raised/60 p-1', className)}>
      {areas.map((a) => <NavLink key={a.to} to={a.to} className={({ isActive }) => cx('flex h-8 flex-1 items-center justify-center gap-2 rounded-md px-3 text-[13px] whitespace-nowrap transition-colors', isActive ? 'bg-ink text-bg' : 'text-dim hover:text-ink')}><a.icon className="hidden size-3.5 sm:block" aria-hidden />{a.label}</NavLink>)}
    </nav>
  )
}
