import type { Role } from '@safesos/shared'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, Outlet, ScrollRestoration, useLocation, useRouteError } from 'react-router'
import { Button, LinkButton, Loading } from '../components/ui/core.tsx'
import { Warnings } from '../features/broadcast/Warning.tsx'
import { homeFor, start, useSession } from '../lib/api.ts'
import { queryClient, startLive } from '../lib/live.ts'

const page = (load: () => Promise<Record<string, any>>, name: string) => async () => ({ Component: (await load())[name] })

function Root() { return <><div className="ambient" aria-hidden /><Outlet /><ScrollRestoration /></> }
const Center = ({ children }: { children: ReactNode }) => <main className="grid min-h-dvh place-items-center p-6"><div className="panel grid w-full max-w-md justify-items-center gap-3 p-8 text-center">{children}</div></main>

export function Unreachable() {
  const error = useSession((s) => s.error)
  return <Center><AlertTriangle className="size-6 text-high" aria-hidden /><h1 className="text-xl">SafeSOS is not reachable</h1><p className="text-dim">{error}</p><p className="text-dim">In danger now? Call <a className="text-ink underline" href="tel:112">112</a>.</p><Button icon={RotateCcw} onClick={() => void start()}>Try again</Button></Center>
}
/** The server enforces every permission. This guard only decides which screens to offer. */
function Guard({ roles, door = '/signin' }: { roles?: Role[]; door?: string }) {
  const { me, ready, config } = useSession(), here = useLocation(), id = me?.id
  useEffect(() => { if (!id) return; const stop = startLive(); return () => { stop(); queryClient.clear() } }, [id])
  if (!ready) return <main className="mx-auto w-full max-w-md p-8"><Loading rows={4} /></main>
  if (!config && !me) return <Unreachable />
  if (!me) return <Navigate to={door} state={{ from: here.pathname + here.search }} replace />
  if (roles && !roles.some((r) => me.roles.includes(r))) return <Navigate to={homeFor(me)} replace />
  return <><Outlet /><Warnings /></>
}
function Crash() {
  const e = useRouteError() as { status?: number; message?: string } | undefined
  const stale = /dynamically imported module|Importing a module/.test(e?.message ?? '')
  if (import.meta.env.DEV) console.error(e)
  return <Center><AlertTriangle className="size-6 text-high" aria-hidden /><h1 className="text-xl">{stale ? 'This screen is not saved on your device' : 'This screen stopped working'}</h1><p className="text-dim">{stale ? 'Reconnect once to load it. Reports you wrote are safe on this device.' : 'Reports you wrote are safe on this device. Reload to continue.'}</p><p className="text-dim">In danger now? Call <a className="text-ink underline" href="tel:112">112</a>.</p><Button icon={RotateCcw} onClick={() => location.reload()}>Reload</Button></Center>
}
const Missing = () => <Center><p className="figure text-5xl">404</p><h1 className="text-xl">There is no page here</h1><p className="text-dim">The link may be old or mistyped.</p><LinkButton to="/">Go to the start page</LinkButton></Center>

const citizen = () => import('../features/citizen/index.ts'), command = () => import('../features/command-centre/index.ts')
export const router = createBrowserRouter([{
  element: <Root />, errorElement: <Crash />, hydrateFallbackElement: <main className="mx-auto w-full max-w-md p-8"><Loading rows={4} /></main>,
  children: [
    { path: '/', lazy: page(() => import('../features/landing/Landing.tsx'), 'Landing') },
    { path: '/signin', lazy: page(() => import('../features/auth/SignIn.tsx'), 'SignIn') },
    { path: '/reset', lazy: page(() => import('../features/auth/SignIn.tsx'), 'Reset') },
    { path: '/admin/signin', lazy: page(() => import('../features/admin/Admin.tsx'), 'AdminSignIn') },
    { element: <Guard roles={['ADMIN']} door="/admin/signin" />, children: [{ path: '/admin', lazy: page(() => import('../features/admin/Admin.tsx'), 'AdminPage') }, { path: '/admin/people', lazy: page(() => import('../features/admin/People.tsx'), 'PeoplePage') }] },
    { element: <Guard />, children: [{ path: '/app', lazy: page(citizen, 'CitizenShell'), children: [
      { index: true, lazy: page(citizen, 'EscapePlan') }, { path: 'area', lazy: page(citizen, 'Home') }, { path: 'sos', lazy: page(citizen, 'Sos') }, { path: 'reports', lazy: page(citizen, 'Reports') }, { path: 'reports/:id', lazy: page(citizen, 'Report') },
      { path: 'evacuate', lazy: page(citizen, 'EscapePlan') }, { path: 'shelters', lazy: page(citizen, 'Shelters') }, { path: 'safety', lazy: page(citizen, 'Safety') }, { path: 'alerts', lazy: page(citizen, 'Alerts') }, { path: 'profile', lazy: page(citizen, 'Profile') }, { path: 'mesh', lazy: page(() => import('../features/broadcast/Mesh.tsx'), 'MeshPage') },
    ] }, { path: '/vision', lazy: page(() => import('../features/vision/Vision.tsx'), 'Vision') }] },
    { element: <Guard roles={['RESPONDER']} />, children: [{ path: '/responder', lazy: page(() => import('../features/responders/ResponderHome.tsx'), 'ResponderHome') }] },
    { element: <Guard roles={['AUTHORITY', 'ADMIN']} />, children: [{ path: '/command', lazy: page(command, 'CommandShell'), children: [
      { index: true, lazy: page(command, 'Overview') }, { path: 'approvals', lazy: page(command, 'Approvals') }, { path: 'map', lazy: page(command, 'LiveMap') }, { path: 'incidents', lazy: page(command, 'Incidents') }, { path: 'crowd', lazy: page(command, 'Crowd') }, { path: 'risk', lazy: page(command, 'Risk') },
      { path: 'evacuation', lazy: page(command, 'Evacuation') }, { path: 'shelters', lazy: page(command, 'CommandShelters') }, { path: 'buildings', lazy: page(command, 'Buildings') }, { path: 'responders', lazy: page(command, 'Responders') }, { path: 'agents', lazy: page(command, 'Agents') },
      { path: 'broadcast', lazy: page(command, 'BroadcastCentre') }, { path: 'advisories', lazy: page(command, 'Advisories') }, { path: 'data', lazy: page(command, 'DataSources') }, { path: 'audit', lazy: page(command, 'Audit') }, { path: 'settings', lazy: page(command, 'Settings') },
    ] }] },
    { path: '*', element: <Missing /> },
  ],
}])
