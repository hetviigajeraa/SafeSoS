import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cx } from '../../lib/format.ts'

const box = 'w-full rounded-md border border-line2 bg-bg px-3 text-ink placeholder:text-faint transition-colors hover:border-ink/30 focus:border-accent focus:outline-none aria-invalid:border-critical'
interface Shared { label: ReactNode; hint?: ReactNode; error?: string; hideLabel?: boolean }
function Wrap({ id, label, hint, error, hideLabel, children, className }: Shared & { id: string; children: ReactNode; className?: string }) {
  return (
    <div className={cx('grid content-start gap-1.5', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-[13px] text-dim'}>{label}</label>
      {children}
      {error ? <p id={`${id}-m`} role="alert" className="text-[13px] text-[#f59a94]">{error}</p> : hint && <p id={`${id}-m`} className="text-xs text-faint">{hint}</p>}
    </div>
  )
}
const aria = (id: string, p: Shared) => ({ id, 'aria-invalid': p.error ? true : undefined, 'aria-describedby': p.error || p.hint ? `${id}-m` : undefined })

export function Input({ label, hint, error, hideLabel, className, ...p }: Shared & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return <Wrap {...{ id, label, hint, error, hideLabel, className }}><input className={cx(box, 'h-11')} {...p} {...aria(id, { label, hint, error })} /></Wrap>
}
export function Textarea({ label, hint, error, hideLabel, className, ...p }: Shared & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return <Wrap {...{ id, label, hint, error, hideLabel, className }}><textarea rows={3} className={cx(box, 'resize-y py-2.5')} {...p} {...aria(id, { label, hint, error })} /></Wrap>
}
export function Select({ label, hint, error, hideLabel, className, children, small, ...p }: Shared & { small?: boolean } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId()
  return <Wrap {...{ id, label, hint, error, hideLabel, className }}><select className={cx(box, small ? 'h-9 text-[13px]' : 'h-11')} {...p} {...aria(id, { label, hint, error })}>{children}</select></Wrap>
}
