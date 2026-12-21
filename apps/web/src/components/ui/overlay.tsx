import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { ApiFailure } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'
import { Button } from './core.tsx'

/** A native dialog: the browser traps focus, handles Escape and returns focus to the control that opened it. */
export function Dialog({ open, onClose, title, side, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; side?: boolean; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} aria-labelledby={id} className={side ? 'side' : 'modal'} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      {open && (
        <div className={cx('flex flex-col border-line2 bg-bg2 shadow-float', side ? 'h-full w-[min(480px,100vw)] border-l' : cx('max-h-[88dvh] w-screen rounded-t-xl border sm:rounded-xl', wide ? 'sm:w-[min(720px,94vw)]' : 'sm:w-[min(480px,94vw)]'))}>
          <header className="flex items-start justify-between gap-4 px-5 pt-5 pb-3"><h2 id={id} className="text-xl">{title}</h2><button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-md text-dim hover:bg-raised hover:text-ink"><X className="size-4" aria-hidden /></button></header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</footer>}
        </div>
      )}
    </dialog>
  )
}

export function Confirm({ open, onClose, onConfirm, title, children, action, busy, danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: ReactNode; action: string; busy?: boolean; danger?: boolean }) {
  return <Dialog open={open} onClose={onClose} title={title} footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look={danger ? 'danger' : 'solid'} busy={busy} onClick={onConfirm}>{action}</Button></>}><div className="text-dim">{children}</div></Dialog>
}

/* ------------------------------------------------------------------ toasts */
interface Toast { id: number; kind: 'ok' | 'info' | 'error'; text: string }
const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }))
let next = 0
export function toast(text: string, kind: Toast['kind'] = 'ok') {
  const id = ++next
  useToasts.setState((s) => ({ items: [...s.items.filter((t) => t.text !== text), { id, kind, text }].slice(-3) }))
  setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), kind === 'error' ? 8000 : 4500)
}
export const toastError = (e: unknown) => toast(e instanceof ApiFailure ? Object.values(e.fields)[0] ?? e.message : 'Something went wrong. Try again.', 'error')
const ICON = { ok: CheckCircle2, info: Info, error: TriangleAlert }
export function Toasts() {
  const items = useToasts((s) => s.items)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+var(--tabbar,0px))] z-(--z-toast) grid justify-items-center gap-2 px-4" aria-live="polite">
      <AnimatePresence>
        {items.map((t) => { const Icon = ICON[t.kind]; return (
          <motion.div key={t.id} layout initial={{ opacity: 0, y: 18, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} role={t.kind === 'error' ? 'alert' : 'status'} className="pointer-events-auto flex max-w-md items-center gap-3 rounded-lg border border-line2 bg-surface px-4 py-3 shadow-float">
            <Icon className={cx('size-4 shrink-0', t.kind === 'error' ? 'text-critical' : t.kind === 'ok' ? 'text-accent' : 'text-water')} aria-hidden /><span>{t.text}</span>
          </motion.div>
        ) })}
      </AnimatePresence>
    </div>
  )
}
