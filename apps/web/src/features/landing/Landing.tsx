import { AGENT_LABEL, type AgentName } from '@safesos/shared'
import { ArrowRight, Check, LifeBuoy, Phone, WifiOff } from 'lucide-react'
import { motion } from 'motion/react'
import { useDeferredValue, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Logo } from '../../components/ui/brand.tsx'
import { LinkButton, rise, stagger } from '../../components/ui/core.tsx'
import { homeFor, useSession } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'

const CHAIN: { who: string; what: string; note: string }[] = [
  { who: 'Citizen', what: 'Presses SOS', note: 'The report is stored on the phone before anything is sent, so a dropped connection cannot lose it.' },
  { who: 'Triage agent', what: 'Suggests a priority', note: 'Fixed safety rules set the lowest priority allowed. AI can raise it, never lower it.' },
  { who: 'Authority', what: 'Approves a responder', note: 'An officer sees the evidence and the confidence, then decides. No agent can dispatch anyone.' },
  { who: 'Responder', what: 'Accepts and moves', note: 'The citizen sees each step as it is recorded: assigned, on the way, on site.' },
]
const AGENTS: { name: AgentName; does: string; never: string }[] = [
  { name: 'triage', does: 'Reads each report, suggests a priority and groups reports about the same event.', never: 'Never dispatches a responder' },
  { name: 'escape', does: 'Compares road routes to open shelters by how much known hazard each one crosses.', never: 'Never calls a route safe' },
  { name: 'risk', does: 'Scores each zone from rainfall, active hazards, terrain and exposure, and shows every input.', never: 'Never hides missing data' },
  { name: 'offline', does: 'Matches reports that arrive late with ones already received, so nothing is counted twice.', never: 'Never claims delivery early' },
  { name: 'advisory', does: 'Drafts local advice in English, Hindi and Marathi from reviewed guidance.', never: 'Never publishes on its own' },
]
const KINDS: [string, string, string][] = [
  ['Official', 'Warnings from NDMA SACHET, shown with their issuer and expiry time.', 'bg-accent'], ['Current', 'Open-Meteo model conditions, stamped with the time they were read.', 'bg-water'], ['Historical', 'Rainfall records from data.gov.in and ERA5. Context only, never shown as live.', 'bg-low'],
  ['Citizen', 'Reports from people nearby, unverified until an officer checks them.', 'bg-moderate'], ['AI', 'Recommendations with their reason, confidence and the engine that made them.', 'bg-high'], ['Simulated', 'Practice records. Always labelled and removed when the simulation is reset.', 'border border-dashed border-moderate'],
]
const Section = ({ children, className }: { children: ReactNode; className?: string }) => <motion.section variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.15 }} className={cx('mx-auto w-full max-w-[1320px] px-5 py-20 sm:px-8 sm:py-28', className)}>{children}</motion.section>

export function Landing() {
  const { me, config } = useSession(), [water, setWater] = useState(3), level = useDeferredValue(water)
  const enter = me ? homeFor(me) : '/signin'
  return (
    <div className="p-2 sm:p-3">
      <div className="frame rounded-xl">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-(--z-nav) focus:rounded-md focus:bg-ink focus:px-4 focus:py-2 focus:text-bg">Skip to content</a>
        <section className="relative isolate flex min-h-[calc(100dvh-1.5rem)] flex-col overflow-hidden rounded-xl">
          <div className="absolute inset-0 -z-10">
            <OpsMap label="Terrain around Mumbai with an adjustable water level" center={[19.075, 72.835]} zoom={12} still waterLevelM={level} className="size-full" />
            <div className="pointer-events-none absolute inset-0 z-(--z-map-ui) bg-[linear-gradient(90deg,rgb(16_21_18/0.94)_0%,rgb(16_21_18/0.72)_34%,transparent_68%),linear-gradient(0deg,rgb(16_21_18/0.82),transparent_30%)]" />
          </div>
          <header className="relative z-(--z-nav) flex items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7">
            <Logo /><nav className="flex items-center gap-2" aria-label="Main"><a href="#response" className="hidden h-10 items-center rounded-md px-4 text-dim hover:text-ink sm:flex">How it responds</a><a href="#data" className="hidden h-10 items-center rounded-md px-4 text-dim hover:text-ink md:flex">Data</a><LinkButton to={enter} look="soft">{me ? 'Open SafeSOS' : 'Sign in'}</LinkButton></nav>
          </header>
          <motion.div id="main" variants={stagger} initial="hidden" animate="show" className="relative z-(--z-nav) mt-auto grid gap-8 px-5 pb-8 sm:px-8 sm:pb-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end">
            <div>
              <motion.h1 variants={rise} className="headline text-[clamp(44px,8.2vw,112px)]">Disasters don't wait.<br /><span className="text-ink/50">Neither should response.</span></motion.h1>
              <motion.p variants={rise} className="mt-6 max-w-[52ch] text-base text-ink/80 sm:text-lg">SafeSOS connects people in danger, the officers coordinating help and the teams on the ground. It keeps working when the network does not.</motion.p>
              <motion.div variants={rise} className="mt-8 flex flex-wrap gap-3"><LinkButton to={me ? '/app/sos' : '/signin?new=1'} look="solid" size="lg" icon={LifeBuoy}>Get SafeSOS ready</LinkButton><a href="tel:112" className="inline-flex h-12 items-center gap-2 rounded-md bg-raised/85 px-5 text-[15px] font-medium hover:bg-raised"><Phone className="size-4" aria-hidden />Emergency? Call 112</a></motion.div>
            </div>
            <motion.div variants={rise} className="rounded-lg bg-bg/78 p-4 backdrop-blur-md">
              <div className="flex items-baseline justify-between"><label htmlFor="water" className="text-dim">Water level over Mumbai</label><output htmlFor="water" className="figure text-3xl">{water}<span className="ml-1 text-sm text-dim">m</span></output></div>
              <input id="water" type="range" min={0} max={14} step={1} value={water} onChange={(e) => setWater(+e.target.value)} className="mt-3 w-full" />
              <p className="mt-2 text-xs text-faint">Drag it. This is an illustration from terrain height, not a flood forecast.</p>
            </motion.div>
          </motion.div>
        </section>

        <Section className="scroll-mt-4"><div id="response" />
          <motion.h2 variants={rise} className="headline max-w-[18ch] text-[clamp(34px,5vw,64px)]">One report.<br /><span className="text-ink/45">Four people in step.</span></motion.h2>
          <ol className="mt-14 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {CHAIN.map((c, i) => (
              <motion.li key={c.what} variants={rise} className="relative">
                <div className="mb-5 flex items-center gap-3" aria-hidden><span className={cx('grid size-9 place-items-center rounded-full', i === 0 ? 'bg-critical text-[#1b0b0a]' : 'bg-raised text-accent')}>{i === 0 ? <LifeBuoy className="size-4" /> : <Check className="size-4" />}</span><motion.span variants={{ hidden: { scaleX: 0 }, show: { scaleX: 1, transition: { delay: 0.25 + i * 0.22, duration: 0.7 } } }} className={cx('h-px flex-1 origin-left bg-accent/50', i === 3 && 'opacity-0')} /></div>
                <p className="text-[13px] text-dim">{c.who}</p><h3 className="mt-1 text-xl">{c.what}</h3><p className="mt-3 text-dim">{c.note}</p>
              </motion.li>
            ))}
          </ol>
        </Section>

        <Section className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <motion.div variants={rise}><h2 className="headline text-[clamp(34px,5vw,64px)]">Agents advise.<br /><span className="text-ink/45">People decide.</span></h2><p className="mt-6 max-w-[44ch] text-dim">Five agents work through every report. Each run is recorded with its inputs, engine and errors. {config && !config.ai && 'This server has no AI key yet, so triage runs on fixed rules and advisories on reviewed templates.'}</p></motion.div>
          <ul className="divide-y divide-line border-y border-line">
            {AGENTS.map((a) => <motion.li key={a.name} variants={rise} className="grid gap-x-8 gap-y-1 py-5 sm:grid-cols-[170px_minmax(0,1fr)]"><h3 className="text-base">{AGENT_LABEL[a.name]}</h3><div><p className="text-dim">{a.does}</p><p className="mt-1.5 text-[13px] text-accent">{a.never}</p></div></motion.li>)}
          </ul>
        </Section>

        <Section><div id="data" />
          <motion.div variants={rise} className="max-w-[60ch]"><h2 className="headline text-[clamp(34px,5vw,64px)]">Every number<br /><span className="text-ink/45">says where it came from.</span></h2></motion.div>
          <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{KINDS.map(([k, v, dot]) => <motion.li key={k} variants={rise} className="flex gap-3.5"><span className={cx('mt-2 size-2.5 shrink-0 rounded-[3px]', dot)} aria-hidden /><div><h3 className="text-base">{k}</h3><p className="mt-1 text-dim">{v}</p></div></motion.li>)}</ul>
        </Section>

        <Section className="pt-0 sm:pt-0">
          <motion.div variants={rise} className="grid gap-8 rounded-xl bg-accent p-7 text-bg sm:p-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div><WifiOff className="size-7" strokeWidth={1.5} aria-hidden /><h2 className="headline mt-6 max-w-[16ch] text-[clamp(32px,4.6vw,58px)]">Set it up while the sky is clear.</h2><p className="mt-4 max-w-[52ch] text-bg/80">Add your home, your contacts and any mobility needs now. Shelters and safety steps stay on your phone for when the network goes.</p></div>
            <Link to={enter} className="inline-flex h-12 items-center gap-2 justify-self-start rounded-md bg-bg px-5 text-[15px] font-medium text-ink transition-transform hover:-translate-y-0.5">{me ? 'Open SafeSOS' : 'Create an account'}<ArrowRight className="size-4" aria-hidden /></Link>
          </motion.div>
          <footer className="mt-10 flex flex-wrap justify-between gap-4 text-[13px] text-faint"><Logo className="text-ink" /><p className="max-w-[64ch]">SafeSOS does not replace 112 or official warnings. Demo places and crews are simulated. Map data from OpenStreetMap, OpenFreeMap and Mapzen terrain tiles.</p></footer>
        </Section>
      </div>
    </div>
  )
}
