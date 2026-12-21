import { cx } from '../../lib/format.ts'

/** Two rings closing on a point: a report and the response reaching it. */
export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={cx('size-7', className)} fill="none" aria-hidden="true"><path d="M16 4a12 12 0 0 1 12 12" stroke="#e65c55" strokeWidth="2.6" strokeLinecap="round" /><path d="M28 16A12 12 0 1 1 16 4" stroke="#a5e5b1" strokeWidth="2.6" strokeLinecap="round" opacity=".55" /><path d="M16 10.500a5.500 5.500 0 1 0 5.500 5.500" stroke="#a5e5b1" strokeWidth="2.600" strokeLinecap="round" /><circle cx="16" cy="16" r="2" fill="#f1f3ef" /></svg>
)
export const Logo = ({ className }: { className?: string }) => <span className={cx('inline-flex items-center gap-2.5', className)}><Mark /><span className="font-display text-[17px] tracking-tight">SafeSOS</span></span>
