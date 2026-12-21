import { PRIORITY_LABEL, STATUS_LABEL, VERIFICATION_LABEL, type IncidentStatus, type Priority, type Verification } from '@safesos/shared'
import { AlertTriangle, BadgeCheck, CircleSlash, FlaskConical, HelpCircle, LoaderCircle, RotateCcw, type LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiFailure } from '../../lib/api.ts'
import { cx, PRIORITY_COLOR } from '../../lib/format.ts'

/* ----------------------------------------------------------------- buttons */
type Look = 'solid' | 'soft' | 'ghost' | 'danger' | 'accent'
const LOOK: Record<Look, string> = {
  solid: 'bg-ink text-bg hover:bg-white', accent: 'bg-accent text-bg hover:brightness-110', soft: 'bg-raised text-ink hover:bg-[#2b392f]',
  ghost: 'text-dim hover:text-ink hover:bg-raised', danger: 'bg-critical text-[#1b0b0a] hover:brightness-110',
}
const button = (look: Look, size: 'sm' | 'md' | 'lg', extra?: string) => cx('inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-[background,color,filter,transform] active:scale-[0.98] disabled:opacity-45 disabled:active:scale-100',
  size === 'sm' ? 'h-8 px-3 text-[13px]' : size === 'lg' ? 'h-12 px-5 text-[15px]' : 'h-10 px-4', LOOK[look], extra)
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { look?: Look; size?: 'sm' | 'md' | 'lg'; busy?: boolean; icon?: LucideIcon }
export function Button({ look = 'soft', size = 'md', busy, icon: Icon, className, children, disabled, type = 'button', ...p }: BtnProps) {
  return (
    <button type={type} className={button(look, size, className)} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}{children}
    </button>
  )
}
export function LinkButton({ to, look = 'soft', size = 'md', icon: Icon, className, children }: { to: string; look?: Look; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon; className?: string; children: ReactNode }) {
  return <Link to={to} className={button(look, size, className)}>{Icon && <Icon className="size-4" aria-hidden />}{children}</Link>
}
export function IconButton({ label, icon: Icon, active, className, badge, ...p }: { label: string; icon: LucideIcon; active?: boolean; badge?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={badge ? `${label}, ${badge} new` : label} title={label} aria-pressed={active} className={cx('relative grid size-10 shrink-0 place-items-center rounded-md transition-colors', active ? 'bg-ink text-bg' : 'bg-raised/80 text-dim hover:text-ink', className)} {...p}>
      <Icon className="size-[18px]" strokeWidth={1.7} aria-hidden />
      {!!badge && <span className="num absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-critical px-1 text-[10px] font-semibold text-[#1b0b0a]">{badge > 9 ? '9+' : badge}</span>}
    </button>
  )
}

/* ------------------------------------------------------------------ badges */
export const Dot = ({ color, pulse }: { color: string; pulse?: boolean }) => (
  <span className="relative inline-flex size-1.5 shrink-0" aria-hidden>{pulse && <span className="absolute inset-0 animate-ping rounded-full motion-reduce:hidden" style={{ background: color }} />}<span className="relative size-1.5 rounded-full" style={{ background: color }} /></span>
)
export const Tag = ({ children, tone = 'neutral', icon: Icon }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info'; icon?: LucideIcon }) => (
  <span className={cx('inline-flex h-[22px] items-center gap-1.5 rounded-sm px-2 text-xs whitespace-nowrap', { neutral: 'bg-raised text-dim', good: 'bg-accent/13 text-accent', warn: 'bg-moderate/13 text-moderate', bad: 'bg-critical/16 text-[#f59a94]', info: 'bg-water/14 text-[#a4d3e8]' }[tone])}>{Icon && <Icon className="size-3" aria-hidden />}{children}</span>
)
export const PriorityTag = ({ priority, confirmed }: { priority: Priority | null; confirmed?: boolean }) => priority
  ? <span className="inline-flex h-[22px] items-center gap-1.5 rounded-sm px-2 text-xs whitespace-nowrap" style={{ background: `${PRIORITY_COLOR[priority]}26` }} title={confirmed ? 'Set or confirmed by a person' : 'Recommended by the triage agent'}><Dot color={PRIORITY_COLOR[priority]} /><span className="num font-medium">{priority}</span>{PRIORITY_LABEL[priority]}</span>
  : <Tag>Not assessed</Tag>
const STATUS_TONE: Record<IncidentStatus, 'neutral' | 'good' | 'warn' | 'bad' | 'info'> = { submitted: 'warn', triaged: 'warn', acknowledged: 'info', assigned: 'info', en_route: 'info', on_site: 'good', resolved: 'good', rejected: 'neutral' }
export const StatusTag = ({ status }: { status: IncidentStatus }) => <Tag tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Tag>
export const VerificationTag = ({ value }: { value: Verification }) => <Tag tone={value === 'verified' ? 'good' : value === 'false_report' ? 'bad' : 'neutral'} icon={value === 'verified' ? BadgeCheck : value === 'false_report' ? CircleSlash : HelpCircle}>{VERIFICATION_LABEL[value]}</Tag>
/** Simulated data always carries this. It must never look like a real emergency. */
export const SimTag = ({ children = 'Simulated' }: { children?: ReactNode }) => <span className="inline-flex h-[22px] items-center gap-1.5 rounded-sm border border-dashed border-moderate/55 px-2 text-xs whitespace-nowrap text-moderate"><FlaskConical className="size-3" aria-hidden />{children}</span>

/* -------------------------------------------------------------- structure */
export function Panel({ title, aside, children, className, bodyClass }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('panel p-4', className)}>
      {(title || aside) && <header className="mb-3 flex min-h-7 items-center justify-between gap-3">{title && <h2 className="text-[15px]">{title}</h2>}{aside}</header>}
      <div className={bodyClass}>{children}</div>
    </section>
  )
}
export const Stat = ({ label, value, unit, note, tone }: { label: string; value: ReactNode; unit?: string; note?: ReactNode; tone?: string }) => (
  <div className="min-w-0">
    <div className="text-xs text-dim">{label}</div>
    <div className="mt-1.5 flex items-baseline gap-1.5"><span className="figure text-[28px]">{value}</span>{unit && <span className="text-xs text-faint">{unit}</span>}</div>
    {note && <div className="mt-1.5 flex items-center gap-1.5 text-xs text-dim">{tone && <Dot color={tone} />}{note}</div>}
  </div>
)
export const Meter = ({ value, color = 'var(--color-accent)', label }: { value: number; color?: string; label: string }) => (
  <div role="meter" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1 overflow-hidden rounded-full bg-ink/12">
    <motion.div className="h-full rounded-full" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} transition={{ duration: 0.7, ease: [0.2, 0.75, 0.2, 1] }} />
  </div>
)
export function PageHead({ over, title, children, note }: { over: string; title: string; children?: ReactNode; note?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      <div><h1 className="headline text-[34px] sm:text-[40px]">{over}<br /><span className="text-ink/45">{title}</span></h1>{note && <p className="mt-3 max-w-[62ch] text-dim">{note}</p>}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}

/** White active pill from the reference. Arrow keys move between options. */
export function Segments<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; label: string; className?: string }) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none]', className)}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
        if (!step) return
        e.preventDefault()
        const next = options[(options.findIndex((o) => o.value === value) + step + options.length) % options.length]
        onChange(next.value); (e.currentTarget.querySelector(`[data-v="${next.value}"]`) as HTMLElement | null)?.focus()
      }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" data-v={o.value} aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange(o.value)} className={cx('relative h-9 shrink-0 rounded-md px-3.5 text-[13px] transition-colors', o.value === value ? 'text-bg' : 'bg-raised/70 text-dim hover:text-ink')}>
          {o.value === value && <motion.span layoutId={id} className="absolute inset-0 rounded-md bg-ink" transition={{ type: 'spring', bounce: 0.12, duration: 0.45 }} />}
          <span className="relative">{o.label}{o.count !== undefined && <span className="num ml-1.5 opacity-60">{o.count}</span>}</span>
        </button>
      ))}
    </div>
  )
}
export const Switch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cx('relative h-6 w-10 shrink-0 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-ink/20')}><span className={cx('absolute top-1 left-1 size-4 rounded-full transition-transform', checked ? 'translate-x-4 bg-bg' : 'bg-ink')} /></button>
)

/* ------------------------------------------------------------------ states */
export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skeleton', className)} aria-hidden />
export const Loading = ({ rows = 4, className = 'h-14' }: { rows?: number; className?: string }) => <div role="status" className="grid gap-2"><span className="sr-only">Loading</span>{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={className} />)}</div>
export const Empty = ({ icon: Icon = CircleSlash, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="grid justify-items-center gap-2 px-6 py-10 text-center"><Icon className="size-6 text-faint" strokeWidth={1.4} aria-hidden /><p className="font-medium">{title}</p>{children && <p className="max-w-[44ch] text-[13px] text-dim">{children}</p>}{action && <div className="mt-2">{action}</div>}</div>
)
export const Failed = ({ error, retry }: { error: unknown; retry?: () => void }) => (
  <div role="alert" className="grid justify-items-center gap-2 px-6 py-10 text-center"><AlertTriangle className="size-6 text-high" strokeWidth={1.5} aria-hidden /><p className="font-medium">This did not load</p><p className="max-w-[44ch] text-[13px] text-dim">{error instanceof ApiFailure ? error.message : 'Something unexpected happened.'}</p>{retry && <Button size="sm" icon={RotateCcw} onClick={retry} className="mt-2">Try again</Button>}</div>
)
interface Q<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Loading, error and empty handling in one place, so no screen can forget one of them. */
export function Load<T>({ q, rows, skeleton, empty, isEmpty, children }: { q: Q<T>; rows?: number; skeleton?: ReactNode; empty?: ReactNode; isEmpty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return empty && (isEmpty ? isEmpty(q.data) : (q.data as { items?: unknown[] }).items?.length === 0) ? empty : children(q.data)
  if (q.error) return <Failed error={q.error} retry={() => void q.refetch()} />
  return skeleton ?? <Loading rows={rows} />
}

/* ------------------------------------------------------------------ motion */
export const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.05 } } }
export const rise = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.2, 0.75, 0.2, 1] as const } } }
