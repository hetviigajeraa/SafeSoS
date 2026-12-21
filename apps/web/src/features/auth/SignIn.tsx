import { zodResolver } from '@hookform/resolvers/zod'
import { SignInInput, SignUpInput, type Me } from '@safesos/shared'
import { ArrowRight, LifeBuoy } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { Unreachable } from '../../app/router.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { Button, Segments, SimTag } from '../../components/ui/core.tsx'
import { Input } from '../../components/ui/form.tsx'
import { ApiFailure, homeFor, recover, resetPassword, signIn, signInDemo, signUp, useSession } from '../../lib/api.ts'

const Frame = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <main className="grid min-h-dvh place-items-center p-4 sm:p-6"><div className="frame w-full max-w-[440px] rounded-xl p-6 shadow-float sm:p-8"><Link to="/" aria-label="SafeSOS start page" className="inline-block rounded-md"><Logo /></Link><h1 className="headline mt-8 mb-6 text-[34px]">{title}</h1>{children}</div></main>
)
const message = (e: unknown) => (e instanceof ApiFailure ? e.message : 'Something went wrong. Try again.')
const Problem = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-md bg-critical/14 px-3 py-2.5 text-[#f7b0ab]">{children}</p>

export function SignIn() {
  const { me, config, ready } = useSession(), go = useNavigate(), from = (useLocation().state as { from?: string } | null)?.from, [params] = useSearchParams()
  const [mode, setMode] = useState<'in' | 'up'>(params.get('new') ? 'up' : 'in'), [forgot, setForgot] = useState(false), [problem, setProblem] = useState<string | null>(null), [note, setNote] = useState<string | null>(null), [busy, setBusy] = useState<string | null>(null)
  if (ready && !config && !me) return <Unreachable />
  if (me) return <Navigate to={from ?? homeFor(me)} replace />
  const enter = (m: Me) => go(from ?? homeFor(m), { replace: true })
  const attempt = async (key: string, fn: () => Promise<void>) => { setProblem(null); setNote(null); setBusy(key); try { await fn() } catch (e) { setProblem(message(e)) } finally { setBusy(null) } }
  if (forgot) return <Forgot back={() => setForgot(false)} />
  return (
    <Frame title={mode === 'in' ? <>Welcome back.<br /><span className="text-ink/45">Sign in to SafeSOS.</span></> : <>One account,<br /><span className="text-ink/45">ready before you need it.</span></>}>
      <Segments label="Sign in or create an account" value={mode} onChange={(v) => { setMode(v); setProblem(null) }} options={[{ value: 'in', label: 'Sign in' }, { value: 'up', label: 'Create account' }]} className="mb-5" />
      {problem && <div className="mb-4"><Problem>{problem}</Problem></div>}
      {note && <p role="status" className="mb-4 rounded-md bg-accent/12 px-3 py-2.5 text-accent">{note}</p>}
      {mode === 'in' ? <InForm busy={busy === 'in'} onForgot={() => setForgot(true)} onSubmit={(v) => attempt('in', async () => enter(await signIn(v.email, v.password)))} />
        : <UpForm busy={busy === 'up'} onSubmit={(v) => attempt('up', async () => { if (await signUp(v)) enter(useSession.getState().me!); else { setNote('Check your email and confirm the address, then sign in.'); setMode('in') } })} />}
      {config?.demo && (
        <section className="mt-7 border-t border-line pt-5">
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-[15px]">Look around first</h2><SimTag>Demo account</SimTag></div>
          <button type="button" disabled={!!busy} onClick={() => void attempt('demo', async () => enter(await signInDemo()))} className="group flex w-full items-center gap-3 rounded-md bg-raised/70 p-3 text-left transition-colors hover:bg-raised disabled:opacity-50">
            <span className="grid size-9 place-items-center rounded-md bg-bg text-accent"><LifeBuoy className="size-[18px]" strokeWidth={1.7} aria-hidden /></span><span className="flex-1"><span className="block font-medium">Citizen</span><span className="block text-[13px] text-dim">Send an SOS and find shelter</span></span><ArrowRight className="size-4 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
          </button>
        </section>
      )}
      <p className="mt-6 text-[13px] text-dim">In danger now? Do not wait for an account. Call <a href="tel:112" className="text-ink underline underline-offset-2">112</a>.</p>
      <Link to="/admin/signin" className="mt-3 inline-block text-[13px] text-faint underline-offset-2 hover:text-ink hover:underline">Administrator sign in</Link>
    </Frame>
  )
}

function InForm({ onSubmit, busy, onForgot }: { onSubmit: (v: z.output<typeof SignInInput>) => void; busy: boolean; onForgot: () => void }) {
  const { register, handleSubmit, formState: { errors: e } } = useForm({ resolver: zodResolver(SignInInput), defaultValues: { email: '', password: '' } })
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
      <Input label="Email" type="email" autoComplete="email" {...register('email')} error={e.email && 'Enter your email address'} />
      <Input label="Password" type="password" autoComplete="current-password" {...register('password')} error={e.password && 'Enter your password'} />
      <Button type="submit" look="solid" size="lg" busy={busy}>Sign in</Button>
      <button type="button" onClick={onForgot} className="justify-self-center rounded-sm text-[13px] text-dim underline-offset-2 hover:text-ink hover:underline">Forgot your password?</button>
    </form>
  )
}
function UpForm({ onSubmit, busy }: { onSubmit: (v: z.output<typeof SignUpInput>) => void; busy: boolean }) {
  const { register, handleSubmit, formState: { errors: e } } = useForm({ resolver: zodResolver(SignUpInput), defaultValues: { email: '', password: '', fullName: '' } })
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
      <Input label="Full name" autoComplete="name" {...register('fullName')} error={e.fullName && 'Enter your name, 2 to 80 characters'} />
      <Input label="Email" type="email" autoComplete="email" {...register('email')} error={e.email && 'Enter a valid email address'} />
      <Input label="Password" type="password" autoComplete="new-password" hint="At least 10 characters" {...register('password')} error={e.password?.message} />
      <Button type="submit" look="solid" size="lg" busy={busy}>Create account</Button>
      <p className="text-xs text-faint">New accounts are citizen accounts. An administrator grants authority and responder access.</p>
    </form>
  )
}
function Forgot({ back }: { back: () => void }) {
  const [sent, setSent] = useState(false), [problem, setProblem] = useState<string | null>(null), local = useSession((s) => s.config?.mode === 'local')
  const { register, handleSubmit, formState: { errors: e, isSubmitting } } = useForm({ resolver: zodResolver(z.object({ email: z.email() })), defaultValues: { email: '' } })
  return (
    <Frame title={<>Reset your<br /><span className="text-ink/45">password.</span></>}>
      {sent ? <p role="status" className="text-dim">If that email has an account, a reset link is on its way. It works for 30 minutes.{local && ' This development server sends no email. The link is printed in the API terminal.'}</p> : (
        <form noValidate onSubmit={handleSubmit(async (v) => { setProblem(null); try { await recover(v.email); setSent(true) } catch (x) { setProblem(message(x)) } })} className="grid gap-4">
          {problem && <Problem>{problem}</Problem>}
          <Input label="Email" type="email" autoComplete="email" {...register('email')} error={e.email && 'Enter your email address'} /><Button type="submit" look="solid" size="lg" busy={isSubmitting}>Send reset link</Button>
        </form>
      )}
      <Button look="ghost" onClick={back} className="mt-4 -ml-4">Back to sign in</Button>
    </Frame>
  )
}
export function Reset() {
  const [params] = useSearchParams(), go = useNavigate(), [problem, setProblem] = useState<string | null>(null)
  const { register, handleSubmit, formState: { errors: e, isSubmitting } } = useForm({ resolver: zodResolver(SignUpInput.pick({ password: true })), defaultValues: { password: '' } })
  return (
    <Frame title={<>Choose a<br /><span className="text-ink/45">new password.</span></>}>
      <form noValidate onSubmit={handleSubmit(async (v) => { setProblem(null); try { await resetPassword(v.password, params.get('token')); const m = useSession.getState().me; go(m ? homeFor(m) : '/signin', { replace: true }) } catch (x) { setProblem(message(x)) } })} className="grid gap-4">
        {problem && <Problem>{problem}</Problem>}
        <Input label="New password" type="password" autoComplete="new-password" hint="At least 10 characters" {...register('password')} error={e.password?.message} /><Button type="submit" look="solid" size="lg" busy={isSubmitting}>Save and sign in</Button>
      </form>
    </Frame>
  )
}
