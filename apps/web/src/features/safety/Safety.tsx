import { GUIDES } from '@safesos/shared/safety'
import { ExternalLink, Phone } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useT } from '../../app/i18n.ts'
import { Empty, PageHead, Panel, Segments, SimTag } from '../../components/ui/core.tsx'
import { ago } from '../../lib/format.ts'
import { useAdvisories } from '../../lib/live.ts'
import { LangPicker } from '../citizen/Shell.tsx'

export function Safety() {
  const { t, lang } = useT(), [params, setParams] = useSearchParams(), g = GUIDES.find((x) => x.key === params.get('for')) ?? GUIDES[0], [part, setPart] = useState<'now' | 'prepare'>('now')
  const advisories = useAdvisories().data?.items.filter((a) => a.status === 'approved') ?? [], list = part === 'now' && g.now.length ? g.now : g.prepare
  return (
    <div className="pt-2">
      <PageHead over={t('safety')} title="What to do, saved for offline."><LangPicker className="h-10" /></PageHead>
      <Segments label="Hazard" value={g.key} onChange={(k) => { setParams({ for: k }, { replace: true }); setPart('now') }} options={GUIDES.map((x) => ({ value: x.key, label: x.title[lang] }))} className="mb-4" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          {g.now.length > 0 && g.prepare.length > 0 && <Segments label="When" value={part} onChange={setPart} options={[{ value: 'now', label: t('doNow') }, { value: 'prepare', label: t('beReady') }]} className="mb-5" />}
          <motion.ol key={g.key + part + lang} initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.05 } } }} className="grid">
            {list.map((s, i) => <motion.li key={i} variants={{ hidden: { opacity: 0, x: -10 }, show: { opacity: 1, x: 0 } }} className="flex items-baseline gap-5 border-b border-line py-4 last:border-0"><span className="figure w-7 text-2xl text-accent" aria-hidden>{i + 1}</span><span className="text-[17px]">{s[lang]}</span></motion.li>)}
          </motion.ol>
          <p className="mt-4 text-xs text-faint"><a href={g.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:text-ink hover:underline">Based on {g.source.name}<ExternalLink className="size-3" aria-hidden /></a>{lang !== 'en' && ' This translation has not yet been checked by an emergency professional.'}</p>
        </Panel>
        <div className="grid content-start gap-4">
          <a href="tel:112" className="flex items-center gap-4 rounded-lg bg-critical/14 p-4 text-[#f7b0ab] hover:bg-critical/22"><Phone className="size-5" aria-hidden /><span><span className="block text-lg">{t('call112')}</span><span className="text-[13px]">Police, fire and ambulance</span></span></a>
          <Panel title="Advisories for your area">{advisories.length ? <ul className="grid gap-4">{advisories.slice(0, 5).map((a) => <li key={a.id}><p>{a.content[lang] || a.content.en}</p><p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-faint">{a.area}, approved {ago(a.approvedAt)}{a.isSimulated && <SimTag />}</p></li>)}</ul> : <Empty title="No local advisories">Advice approved by the authority for your area appears here.</Empty>}</Panel>
        </div>
      </div>
    </div>
  )
}
