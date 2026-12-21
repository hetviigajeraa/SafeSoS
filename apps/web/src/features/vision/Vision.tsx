import { CATEGORIES, CATEGORY_LABEL, LANGS, type Category, type Lang, type LatLng } from '@safesos/shared'
import { OBSERVATION_LABEL, soundsUrgent, type Building, type Observation, type ObservationCategory, type VisionEscape, type VisionReply, type VisionSession, type VisionTurn } from '@safesos/shared/vision'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Ban, Boxes, Building2, Camera, CameraOff, CloudFog, Construction, DoorOpen, Eye, Flame, Keyboard, LifeBuoy, Loader2, Mic, MicOff, Navigation2, Pause, Phone, Play, RotateCcw, Send, ShieldAlert, SwitchCamera, Trash2, Users, Waves, X, Zap, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { locate, useUi } from '../../app/ui.ts'
import { Button, Switch, Tag } from '../../components/ui/core.tsx'
import { Dialog } from '../../components/ui/overlay.tsx'
import { toast } from '../../components/ui/overlay.tsx'
import { api, ApiFailure } from '../../lib/api.ts'
import { ago, cx, km, pct } from '../../lib/format.ts'
import { canListen, difference, grabFrame, MEDIA_SHORT, MEDIA_TEXT, signature, useLevel, useMedia, useSpeech, type MediaState } from './media.ts'

interface Config { aiAvailable: boolean; aiEngine: string | null; aiNote: string | null; frameSeconds: number }
interface End { deleted: boolean; retentionDays: number; id: string; unsent?: boolean }
interface Past { id: string; status: string; startedAt: string; turns: number; observations: number; incidentId: string | null }
interface Choices { language: Lang; cameraToAi: boolean; voice: boolean; location: boolean; keepFrames: boolean; retentionDays: number; mobilityNeed: boolean }

/* Interface words the person sees most, in their language. The AI's own replies come from the server. */
const W = {
  title: { en: 'SafeSOS Vision', hi: 'SafeSOS विज़न', mr: 'SafeSOS व्हिजन' },
  prompt: { en: 'Tell me what is happening, or show me with the camera.', hi: 'बताइए क्या हो रहा है, या कैमरे से दिखाइए।', mr: 'काय होत आहे ते सांगा, किंवा कॅमेऱ्याने दाखवा.' },
  listening: { en: 'Listening…', hi: 'सुन रहा हूँ…', mr: 'ऐकत आहे…' },
  tap: { en: 'Tap to talk', hi: 'बोलने के लिए दबाएँ', mr: 'बोलण्यासाठी दाबा' },
  thinking: { en: 'Thinking…', hi: 'सोच रहा हूँ…', mr: 'विचार करत आहे…' },
  way: { en: 'Find a way out', hi: 'बाहर का रास्ता', mr: 'बाहेर पडण्याचा मार्ग' },
  sos: { en: 'SOS', hi: 'SOS', mr: 'SOS' },
  urgent: { en: 'This may be an emergency. Get help now; do not wait for the app.', hi: 'यह आपात स्थिति हो सकती है। अभी मदद लें, ऐप का इंतज़ार न करें।', mr: 'ही आणीबाणी असू शकते. आत्ताच मदत घ्या, ॲपची वाट पाहू नका.' },
  speaking: { en: 'Speaking. Tap the mic to interrupt.', hi: 'बोल रहा हूँ। रोकने के लिए माइक दबाएँ।', mr: 'बोलत आहे. थांबवण्यासाठी माइक दाबा.' },
  end: { en: 'End', hi: 'समाप्त', mr: 'संपवा' },
} satisfies Record<string, Record<Lang, string>>
const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी' }
const OBS_ICON: Record<ObservationCategory, LucideIcon> = { smoke: CloudFog, flames: Flame, blocked_path: Ban, fallen_object: Boxes, exit_sign: DoorOpen, floodwater: Waves, damaged_path: Construction, electrical: Zap, crowding: Users, other: Eye }
const OBS_TONE = (c: ObservationCategory) => (c === 'flames' || c === 'smoke' || c === 'electrical' ? '#e65c55' : c === 'floodwater' || c === 'blocked_path' || c === 'damaged_path' || c === 'fallen_object' ? '#f0a35e' : c === 'exit_sign' ? '#a5e5b1' : '#a3ada5')

export function Vision() {
  const cfg = useQuery({ queryKey: ['vision', 'config'], queryFn: () => api<Config>('/vision/config') })
  const [session, setSession] = useState<VisionSession | null>(null), [ended, setEnded] = useState<End | null>(null)
  const media = useMedia()
  return (
    <div className="fixed inset-0 z-10 overflow-hidden bg-[#050906] text-ink">
      {/* The camera preview stays mounted so the stream survives screen changes. */}
      <video ref={media.video} playsInline muted aria-label="Your camera" className={cx('absolute inset-0 size-full object-cover transition-opacity duration-700', session && media.camera === 'on' ? 'opacity-100' : 'opacity-0', media.facing === 'user' && '-scale-x-100')} />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_40%,transparent_40%,rgb(5_9_6/0.85))]" />
      <AnimatePresence mode="wait">
        {ended ? <Ended key="ended" e={ended} onAgain={() => setEnded(null)} />
          : session ? <Live key="live" cfg={cfg.data!} session={session} media={media} onEnded={(e) => { media.stop(); setSession(null); setEnded(e) }} />
          : <Consent key="consent" cfg={cfg.data} loading={cfg.isPending} onResume={async (id) => {
            try { const s = await api<VisionSession>(`/vision/sessions/${id}`); await media.start({ camera: true, mic: s.consent.voice }); setSession(s) } catch (e) { toast(e instanceof Error ? e.message : 'Could not open the session', 'error') }
          }} onStart={async (c) => {
            await media.start({ camera: true, mic: c.voice })
            const at = c.location ? (await locate()).at : null
            try { setSession(await api<VisionSession>('/vision/sessions', { body: { language: c.language, consent: { cameraToAi: c.cameraToAi, voice: c.voice, location: c.location, keepFrames: c.keepFrames }, retentionDays: c.retentionDays, mobilityNeed: c.mobilityNeed, location: at ? { lat: at.lat, lng: at.lng } : null } })) }
            catch (e) { media.stop(); toast(e instanceof Error ? e.message : 'Could not start the session', 'error') }
          }} />}
      </AnimatePresence>
    </div>
  )
}

/* ----------------------------------------------------------------- consent */
function Consent({ cfg, loading, onStart, onResume }: { cfg?: Config; loading: boolean; onStart: (c: Choices) => Promise<void>; onResume: (id: string) => Promise<void> }) {
  const lang = useUi((s) => s.lang)
  const [c, set] = useState<Choices>({ language: lang, cameraToAi: true, voice: canListen, location: true, keepFrames: false, retentionDays: 7, mobilityNeed: false })
  const [busy, setBusy] = useState(false), ai = !!cfg?.aiAvailable
  const row = (k: keyof Choices, title: string, text: ReactNode, disabled = false) => (
    <li className={cx('flex items-start gap-4 py-3', disabled && 'opacity-50')}><div className="flex-1"><p>{title}</p><p className="mt-0.5 text-[13px] text-dim">{text}</p></div><div className={disabled ? 'pointer-events-none' : ''}><Switch checked={!!c[k] && !disabled} onChange={(v) => set({ ...c, [k]: v })} label={title} /></div></li>
  )
  return (
    <motion.main initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} className="relative mx-auto flex h-full max-w-xl flex-col overflow-y-auto px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8">
      <div className="flex items-center justify-between"><Link to="/app" className="flex items-center gap-2 text-[13px] text-dim hover:text-ink"><ArrowLeft className="size-4" aria-hidden />Escape plan</Link><a href="tel:112" className="flex h-9 items-center gap-2 rounded-full bg-critical px-4 text-[13px] font-medium text-[#1b0b0a]"><Phone className="size-4" aria-hidden />112</a></div>
      <div className="mt-8"><span className="grid size-14 place-items-center rounded-2xl bg-accent/14 text-accent"><Eye className="size-7" aria-hidden /></span>
        <h1 className="headline mt-5 text-[38px] leading-[1.05]">SafeSOS Vision</h1>
        <p className="mt-3 text-[17px] text-dim">Show me where you are and talk to me. I describe what the camera shows, check building records and hazards, and help you find a way out.</p>
        <p className="mt-3 text-[13px] text-faint">In immediate danger, call 112 first. Do not wait for the app.</p></div>
      {!loading && !ai && <p role="status" className="mt-5 flex gap-3 rounded-lg border border-moderate/40 bg-moderate/10 p-3 text-[13px] text-moderate"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />{cfg?.aiNote ?? 'The AI service could not be reached.'} Exits from building records, routes and SOS still work.</p>}
      <fieldset className="mt-6"><legend className="text-xs tracking-wide text-faint uppercase">Language</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">{LANGS.map((l) => <button key={l} type="button" lang={l} aria-pressed={c.language === l} onClick={() => set({ ...c, language: l })} className={cx('h-11 rounded-lg border text-[15px] transition-colors', c.language === l ? 'border-accent bg-accent/14 text-ink' : 'border-line2 text-dim hover:bg-raised')}>{LANG_NAME[l]}</button>)}</div></fieldset>
      <section className="mt-6" aria-label="What is shared"><p className="text-xs tracking-wide text-faint uppercase">You decide what is shared</p>
        <ul className="mt-1 divide-y divide-line">
          {row('cameraToAi', 'Send camera frames to the AI', <>A still image every few seconds, and with each question, goes to {cfg?.aiEngine ?? 'the AI provider'} (Google) for analysis. Turn off to use voice and building records only.</>, !ai)}
          {row('voice', 'Talk by voice', canListen ? 'Your browser turns speech into text. In Chrome the audio is sent to Google for that. You can always type instead.' : 'Voice input is not supported in this browser. You can type.', !canListen)}
          {row('location', 'Share my location with SafeSOS', 'Used to find the building record, nearby hazards and a route to a shelter. Not sent to the AI provider.')}
          {row('mobilityNeed', 'I have difficulty walking or using stairs', 'Step-free exits are listed first.')}
          {row('keepFrames', 'Keep camera frames with the transcript', 'Off: images are analysed and not stored.', !c.cameraToAi || !ai)}
        </ul>
        <label className="mt-2 flex items-center justify-between gap-4 py-2"><span><span className="block">Delete this session</span><span className="text-[13px] text-dim">Transcript and observations. You can delete it sooner.</span></span>
          <select value={c.retentionDays} onChange={(e) => set({ ...c, retentionDays: +e.target.value })} className="h-10 rounded-md border border-line2 bg-bg px-2"><option value={0}>When I end it</option><option value={1}>After 1 day</option><option value={7}>After 7 days</option><option value={30}>After 30 days</option></select></label>
      </section>
      <Button look="solid" size="lg" className="mt-6 h-14 text-[17px]" icon={Camera} busy={busy || loading} onClick={async () => { setBusy(true); try { await onStart(c) } finally { setBusy(false) } }}>Start camera and voice</Button>
      <p className="mt-3 text-center text-xs text-faint">The browser will ask for camera{c.voice ? ', microphone' : ''}{c.location ? ', location' : ''} access.</p>
      <History onResume={onResume} />
    </motion.main>
  )
}

/** Earlier sessions: go back into an open one, or delete any of them. */
function History({ onResume }: { onResume: (id: string) => Promise<void> }) {
  const q = useQuery({ queryKey: ['vision', 'sessions'], queryFn: () => api<{ items: Past[] }>('/vision/sessions'), staleTime: 0 }), [busy, setBusy] = useState<string | null>(null)
  const items = q.data?.items ?? []
  if (!items.length) return null
  const remove = async (id: string) => { setBusy(id); try { await api(`/vision/sessions/${id}`, { method: 'DELETE' }); await q.refetch() } catch { toast('Could not delete it. Try again.', 'error') } finally { setBusy(null) } }
  return (
    <section className="mt-8" aria-label="Your earlier sessions"><p className="text-xs tracking-wide text-faint uppercase">Your earlier sessions</p>
      <ul className="mt-1 divide-y divide-line">{items.slice(0, 6).map((s) => (
        <li key={s.id} className="flex items-center gap-2 py-3"><div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-[13px]">{ago(s.startedAt)}{s.status === 'active' && <Tag tone="good">Still open</Tag>}{s.incidentId && <Tag tone="warn">SOS sent</Tag>}</p><p className="text-xs text-faint">{s.turns} messages, {s.observations} observations</p></div>
          {s.status === 'active' && <Button size="sm" icon={RotateCcw} busy={busy === `r${s.id}`} onClick={async () => { setBusy(`r${s.id}`); try { await onResume(s.id) } finally { setBusy(null) } }}>Continue</Button>}
          <Button size="sm" look="ghost" icon={Trash2} busy={busy === s.id} onClick={() => void remove(s.id)} aria-label="Delete this session">Delete</Button></li>))}</ul>
    </section>
  )
}

/* --------------------------------------------------------------- live view */
function Live({ cfg, session, media, onEnded }: { cfg: Config; session: VisionSession; media: ReturnType<typeof useMedia>; onEnded: (e: End) => void }) {
  const [lang, setLang] = useState<Lang>(session.language as Lang), [turns, setTurns] = useState<VisionTurn[]>(session.turns), [obs, setObs] = useState<Observation[]>(session.observations)
  const [last, setLast] = useState<VisionReply | null>(null), [busy, setBusy] = useState(false), [analysing, setAnalysing] = useState(true), [micOn, setMicOn] = useState(session.consent.voice), [typing, setTyping] = useState(!session.consent.voice || !canListen || media.mic !== 'on')
  const [text, setText] = useState(''), [urgent, setUrgent] = useState(false), [escape, setEscape] = useState<VisionEscape | null>(null), [escapeBusy, setEscapeBusy] = useState(false), [sos, setSos] = useState(false), [ending, setEnding] = useState(false)
  const [at, setAt] = useState<LatLng | null>(null), [buildingId, setBuildingId] = useState<string | null>(session.buildingId), [floor, setFloor] = useState<string | null>(session.floor), [blocked, setBlocked] = useState<string[]>([])
  const [mobility, setMobility] = useState(session.mobilityNeed), [aiDown, setAiDown] = useState<string | null>(null), frameCall = useRef<AbortController | null>(null)
  const inflight = useRef(false), lastSig = useRef<Uint8Array | null>(null), lastAuto = useRef(0), alive = useRef(true)
  const frameOk = cfg.aiAvailable && session.consent.cameraToAi && media.camera === 'on' && analysing
  const level = useLevel(media.stream, micOn && media.mic === 'on')
  useEffect(() => { if (session.consent.location) void locate().then((g) => g.at && setAt({ lat: g.at.lat, lng: g.at.lng })) }, [session.consent.location])
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const buildings = useQuery({ queryKey: ['buildings', at?.lat.toFixed(3), at?.lng.toFixed(3)], queryFn: () => api<{ items?: Building[] } | Building[]>(`/buildings${at ? `?lat=${at.lat}&lng=${at.lng}` : ''}`), select: (d) => (Array.isArray(d) ? d : d.items ?? []) })
  const building = buildings.data?.find((b) => b.id === buildingId) ?? session.building

  const speech = useSpeech(lang, (said) => void send(said, 'voice'))
  const resume = useCallback(() => { if (alive.current && micOn && session.consent.voice && canListen && media.mic === 'on' && !typing) speech.listen() }, [micOn, session.consent.voice, media.mic, typing, speech.listen]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (said: string, source: 'voice' | 'text' | 'frame') => {
    if (inflight.current && source === 'frame') return
    if (source !== 'frame') { setEscape(null); if (soundsUrgent(said)) setUrgent(true); frameCall.current?.abort() }   // help first, and a question never waits for a camera frame
    while (inflight.current) await new Promise((r) => setTimeout(r, 120))
    inflight.current = true; if (source !== 'frame') setBusy(true)
    const frame = frameOk ? grabFrame(media.video.current) : null
    if (frame && source === 'frame') { lastSig.current = signature(media.video.current); lastAuto.current = Date.now() }
    const gone = source === 'frame' ? (frameCall.current = new AbortController()).signal : null, limit = AbortSignal.timeout(60_000)
    try {
      const r = await api<VisionReply>(`/vision/sessions/${session.id}/turns`, { body: { text: said, source, frame, language: lang, location: at, floor, buildingId, mobilityNeed: mobility, blockedExitIds: blocked }, signal: gone ? AbortSignal.any([gone, limit]) : limit })
      setAiDown(r.aiError); setMobility(r.mobilityNeed)
      setTurns((t) => [...t, ...(r.userTurn ? [r.userTurn] : []), ...(r.turn ? [r.turn] : [])])
      if (r.observations.length) setObs((o) => [...r.observations, ...o].slice(0, 40))
      if (r.turn) setLast(r)
      if (r.urgent) setUrgent(true)
      if (r.escape) setEscape(r.escape)
      if (r.turn && r.speak) void speech.say(r.turn.text, resume); else if (source === 'voice') resume()
    } catch (e) {
      if (source !== 'frame') { toast(e instanceof ApiFailure ? e.message : 'The assistant did not answer. Call 112 if you are in danger.', 'error'); if (source === 'voice') resume() }
      if (e instanceof ApiFailure && e.code === 'SESSION_ENDED') onEnded({ deleted: false, retentionDays: session.retentionDays, id: session.id })
    } finally { inflight.current = false; setBusy(false) }
  }
  // Greet once by voice with fixed interface words, then listen.
  useEffect(() => { if (session.consent.voice && canListen && media.mic === 'on') void speech.say(W.prompt[lang], resume); else void speech.say(W.prompt[lang]) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  // Automatic frames: only when analysis is on, the view changed, and nothing else is in flight.
  useEffect(() => {
    if (!frameOk) return
    const t = setInterval(() => {
      if (inflight.current || speech.speaking) return
      if (aiDown && Date.now() - lastAuto.current < 30_000) return                 // the AI is failing: try again slowly
      const sig = signature(media.video.current), moved = difference(sig, lastSig.current) > 9
      if (moved || Date.now() - lastAuto.current > 30_000) void send('', 'frame')
    }, Math.max(3, cfg.frameSeconds) * 1000)
    return () => clearInterval(t)
  }, [frameOk, speech.speaking, lang, at, floor, buildingId, aiDown, mobility, blocked]) // eslint-disable-line react-hooks/exhaustive-deps

  const findWay = async (extraBlocked = blocked) => {
    setEscapeBusy(true)
    try { const e = await api<VisionEscape>(`/vision/sessions/${session.id}/escape`, { body: { location: at, floor, buildingId, blockedExitIds: extraBlocked, mobilityNeed: mobility, language: lang } }); setEscape(e); void speech.say(e.spoken, resume) }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not check exits', 'error') } finally { setEscapeBusy(false) }
  }
  const end = async () => {
    setEnding(true); speech.hush(); speech.stopListening(); media.stop()
    try { const r = await api<{ deleted: boolean }>(`/vision/sessions/${session.id}/end`, { body: {} }); onEnded({ deleted: r.deleted, retentionDays: session.retentionDays, id: session.id }) }
    catch { onEnded({ deleted: false, retentionDays: session.retentionDays, id: session.id, unsent: true }) }
  }
  const toggleMic = () => { const on = !micOn; setMicOn(on); media.setMicEnabled(on); if (!on) speech.stopListening() }
  const reply = last?.turn

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col">
      {media.camera !== 'on' && <div className="absolute inset-0 grid place-items-center"><div className="text-center text-dim"><CameraOff className="mx-auto size-10" aria-hidden /><p className="mt-3">Camera: {MEDIA_TEXT[media.camera]}</p><p className="mt-1 text-[13px] text-faint">{media.mic === 'on' && canListen ? 'You can still talk or type.' : 'You can still type, find a way out and send an SOS.'}</p><Button size="sm" className="mt-4" icon={RotateCcw} busy={media.camera === 'asking'} onClick={() => void media.start({ camera: true, mic: session.consent.voice })}>Try again</Button></div></div>}
      {/* top bar */}
      <header className="relative flex flex-wrap items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
        <span className="mr-1 flex items-center gap-2 font-medium"><Eye className="size-5 text-accent" aria-hidden /><span className="hidden sm:inline">{W.title[lang]}</span></span>
        <StatusPill state={media.camera} on={frameOk && !aiDown} icon={Camera} label={media.camera !== 'on' ? `Camera ${MEDIA_SHORT[media.camera]}` : !session.consent.cameraToAi || !cfg.aiAvailable ? 'Camera on, not analysed' : aiDown ? 'Camera on, AI not answering' : analysing ? 'Camera live, analysing' : 'Camera on, analysis paused'} />
        <StatusPill state={media.mic} on={micOn && media.mic === 'on'} icon={micOn ? Mic : MicOff} label={media.mic !== 'on' ? `Mic ${MEDIA_SHORT[media.mic]}` : micOn ? (speech.listening ? 'Mic on, listening' : 'Mic on') : 'Mic muted'} />
        <span className="rounded-full bg-black/55 px-3 py-1.5 text-xs text-dim backdrop-blur">{cfg.aiAvailable ? `AI: ${cfg.aiEngine}` : 'Reviewed guidance, no AI'}</span>
        <div className="ml-auto flex items-center gap-2">
          <select aria-label="Conversation language" value={lang} onChange={(e) => { setLang(e.target.value as Lang); speech.stopListening() }} className="h-9 rounded-full border border-line2 bg-black/55 px-3 text-[13px] backdrop-blur">{LANGS.map((l) => <option key={l} value={l}>{LANG_NAME[l]}</option>)}</select>
          <button type="button" onClick={() => void end()} disabled={ending} className="flex h-9 items-center gap-1.5 rounded-full bg-black/55 px-4 text-[13px] backdrop-blur hover:bg-black/75"><X className="size-4" aria-hidden />{W.end[lang]}</button>
        </div>
      </header>

      {urgent && <motion.div initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} role="alert" className="relative mx-3 mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-critical/92 p-3 text-[#1b0b0a] sm:mx-5">
        <ShieldAlert className="size-5 shrink-0" aria-hidden /><span className="min-w-0 flex-1 basis-[75%] font-medium sm:basis-0">{W.urgent[lang]}</span>
        <a href="tel:112" className="flex h-10 items-center gap-2 rounded-full bg-[#1b0b0a] px-4 text-critical"><Phone className="size-4" aria-hidden />Call 112</a><button type="button" onClick={() => setSos(true)} className="h-10 rounded-full border-2 border-[#1b0b0a] px-4 font-medium">Send SOS</button><button type="button" aria-label="Dismiss" onClick={() => setUrgent(false)} className="grid size-8 place-items-center"><X className="size-4" aria-hidden /></button></motion.div>}

      <div className="relative z-[5] flex min-h-0 flex-1 gap-4 px-3 pt-3 sm:px-5">
        <div className="min-w-0 flex-1" />
        <Observations obs={obs} building={building} floor={floor} setFloor={setFloor} buildings={buildings.data ?? []} setBuilding={(id) => { setBuildingId(id); setFloor(null) }} />
      </div>

      {/* reply, transcript, voice */}
      <div className="relative px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="mx-auto max-w-3xl">
          <AnimatePresence mode="wait">
            {reply ? <motion.div key={reply.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-2xl bg-black/62 p-4 backdrop-blur-md">
              <p lang={reply.language} className="text-[19px] leading-snug sm:text-[21px]">{reply.text}</p>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-faint">{reply.engine}{reply.safetyNote && <Tag tone="warn">{reply.safetyNote}</Tag>}{last?.canSee && <span>Sees: {last.canSee}</span>}</p>
              {last?.cannotKnow && <p className="mt-1 text-xs text-faint">Cannot know: {last.cannotKnow}</p>}
            </motion.div> : <motion.p key="prompt" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="rounded-2xl bg-black/50 p-4 text-[19px] text-dim backdrop-blur-md">{W.prompt[lang]}</motion.p>}
          </AnimatePresence>
          <Transcript turns={turns} interim={speech.interim} />
          <div className="mt-2 flex items-center justify-center gap-3 text-[13px] text-dim" aria-live="polite">
            <Wave level={level} speaking={speech.speaking} listening={speech.listening} />
            <span>{busy ? W.thinking[lang] : speech.speaking ? W.speaking[lang] : speech.listening ? W.listening[lang] : micOn && media.mic === 'on' && session.consent.voice && canListen ? W.tap[lang] : ''}</span>
          </div>
          {(speech.error || speech.voiceNote) && <p className="mt-1 text-center text-xs text-moderate">{speech.error ?? speech.voiceNote}</p>}

          {typing && <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { void send(text.trim(), 'text'); setText('') } }}>
            <input value={text} onChange={(e) => setText(e.target.value)} lang={lang} maxLength={600} aria-label="Type a message" placeholder={W.prompt[lang]} className="h-12 min-w-0 flex-1 rounded-full border border-line2 bg-black/60 px-4 backdrop-blur" />
            <button type="submit" disabled={!text.trim() || busy} aria-label="Send" className="grid size-12 place-items-center rounded-full bg-accent text-[#0b1a10] disabled:opacity-40"><Send className="size-5" aria-hidden /></button></form>}

          {/* control dock */}
          <div className="mt-3 flex items-center justify-center gap-2 sm:gap-3">
            <Dock label={micOn ? 'Mute microphone' : 'Unmute microphone'} onClick={toggleMic} disabled={media.mic !== 'on'} active={!micOn}>{micOn ? <Mic className="size-5" aria-hidden /> : <MicOff className="size-5" aria-hidden />}</Dock>
            <Dock label={analysing ? 'Pause video analysis' : 'Resume video analysis'} onClick={() => setAnalysing(!analysing)} disabled={!cfg.aiAvailable || !session.consent.cameraToAi || media.camera !== 'on'} active={!analysing}>{analysing ? <Pause className="size-5" aria-hidden /> : <Play className="size-5" aria-hidden />}</Dock>
            <button type="button" onClick={() => { if (speech.listening) return speech.stopListening(); setTyping(false); speech.listen() }} disabled={!canListen || media.mic !== 'on' || !micOn || !session.consent.voice} aria-pressed={speech.listening} aria-label={speech.listening ? 'Stop listening' : 'Talk'}
              className={cx('relative grid size-[72px] place-items-center rounded-full transition-colors disabled:opacity-40', speech.listening ? 'bg-accent text-[#0b1a10]' : 'bg-ink text-bg hover:bg-white')}>
              {speech.listening && <span className="absolute inset-0 animate-ping rounded-full bg-accent/40" aria-hidden />}
              {busy ? <Loader2 className="size-7 animate-spin" aria-hidden /> : <Mic className="relative size-7" aria-hidden />}
            </button>
            <Dock label="Switch camera" onClick={() => void media.switchCamera()} disabled={media.cameras < 2}><SwitchCamera className="size-5" aria-hidden /></Dock>
            <Dock label={typing ? 'Hide keyboard' : 'Type instead'} onClick={() => setTyping(!typing)} active={typing}><Keyboard className="size-5" aria-hidden /></Dock>
          </div>
          <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2">
            <button type="button" onClick={() => void findWay()} className="flex h-12 items-center justify-center gap-2 rounded-full bg-accent/90 font-medium text-[#0b1a10] hover:bg-accent">{escapeBusy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <DoorOpen className="size-5" aria-hidden />}{W.way[lang]}</button>
            <button type="button" onClick={() => setSos(true)} className="flex h-12 items-center justify-center gap-2 rounded-full bg-critical font-medium text-[#1b0b0a]"><LifeBuoy className="size-5" aria-hidden />{W.sos[lang]}</button>
            <a href="tel:112" aria-label="Call 112" className="grid h-12 place-items-center rounded-full border border-critical/60 px-4 text-[#f7b0ab]"><Phone className="size-5" aria-hidden /></a>
          </div>
        </div>
      </div>

      <EscapeSheet e={escape} onClose={() => setEscape(null)} busy={escapeBusy} blocked={blocked} onBlocked={(id) => { const next = blocked.includes(id) ? blocked.filter((x) => x !== id) : [...blocked, id]; setBlocked(next); void findWay(next) }} />
      <SosDialog open={sos} onClose={() => setSos(false)} sessionId={session.id} at={at} onLocate={async () => { const g = await locate(); if (g.at) setAt({ lat: g.at.lat, lng: g.at.lng }); else toast('Location is not available. Call 112.', 'error') }} grab={() => (media.camera === 'on' ? grabFrame(media.video.current) : null)} hasObs={obs.length > 0} onSent={(t) => setTurns((x) => [...x, t])} lang={lang} />
    </motion.div>
  )
}

function StatusPill({ state, on, icon: I, label }: { state: MediaState; on: boolean; icon: LucideIcon; label: string }) {
  return <span role="status" className={cx('flex items-center gap-2 rounded-full px-3 py-1.5 text-xs backdrop-blur', state === 'on' ? (on ? 'bg-critical/85 text-[#1b0b0a]' : 'bg-black/55 text-ink') : 'bg-moderate/25 text-moderate')}>
    {state === 'on' && on && <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-[#1b0b0a]/60" /><span className="relative inline-flex size-2 rounded-full bg-[#1b0b0a]" /></span>}<I className="size-3.5" aria-hidden />{label}</span>
}
const Dock = ({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} aria-pressed={active} className={cx('grid size-12 place-items-center rounded-full backdrop-blur transition-colors disabled:opacity-35', active ? 'bg-ink text-bg' : 'bg-black/60 text-ink hover:bg-black/80')}>{children}</button>
)
function Wave({ level, speaking, listening }: { level: number; speaking: boolean; listening: boolean }) {
  return <span className={cx('wv flex h-6 items-center gap-[3px]', speaking && 'speaking')} aria-hidden>{Array.from({ length: 14 }, (_, i) => {
    const shape = 0.35 + 0.65 * Math.sin(((i + 1) / 15) * Math.PI)
    return <span key={i} style={{ height: speaking ? undefined : `${Math.max(3, (listening ? level : level * 0.5) * 24 * shape)}px`, animationDelay: `${i * 70}ms` }} className={cx('w-[3px] rounded-full', speaking ? 'bg-accent' : listening ? 'bg-ink' : 'bg-ink/40')} />
  })}</span>
}

function Transcript({ turns, interim }: { turns: VisionTurn[]; interim: string }) {
  const [open, setOpen] = useState(false), end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [turns.length, open])
  const shown = open ? turns : turns.filter((t) => t.role !== 'assistant').slice(-1)          // the latest answer is already on screen, large
  return (
    <div className="mt-2 rounded-xl bg-black/40 px-3 py-2 backdrop-blur">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs text-faint hover:text-ink">{open ? 'Show less' : `Transcript (${turns.length})`}</button>
      <div className={cx('mt-1 grid gap-1 overflow-y-auto text-[13px]', open ? 'max-h-[34dvh]' : 'max-h-20')}>
        {shown.map((t) => <p key={t.id} lang={t.language} className={cx(t.role === 'user' ? 'text-ink' : t.role === 'system' ? 'text-accent/80' : 'text-dim')}><span className="text-faint">{t.role === 'user' ? 'You' : t.role === 'system' ? 'SafeSOS' : 'Vision'}: </span>{t.text}</p>)}
        {interim && <p className="text-ink/60 italic">You: {interim}</p>}
        <div ref={end} />
      </div>
    </div>
  )
}

/* ---------------------------------------------------- observations panel */
function Observations({ obs, building, floor, setFloor, buildings, setBuilding }: { obs: Observation[]; building: Building | null; floor: string | null; setFloor: (f: string | null) => void; buildings: Building[]; setBuilding: (id: string | null) => void }) {
  const [open, setOpen] = useState(() => matchMedia('(min-width: 640px)').matches)
  return (
    <aside aria-label="What the camera noticed" className={cx('flex max-h-[55dvh] w-full max-w-[340px] flex-col self-start rounded-2xl bg-black/80 sm:max-h-full sm:bg-black/58 backdrop-blur-md transition-[max-width]', !open && 'max-w-[190px]')}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 text-left text-[13px]"><span className="font-medium">Visible hazards <span className="num text-faint">{obs.length}</span></span><span className="text-xs text-faint">{open ? 'Hide' : 'Show'}</span></button>
      {open && <div className="min-h-0 overflow-y-auto px-3 pb-3">
        <div className="mb-3 rounded-lg bg-white/5 p-2.5 text-xs">
          <p className="flex items-center gap-1.5 text-faint"><Building2 className="size-3.5" aria-hidden />Building record</p>
          <select aria-label="Building" value={building?.id ?? ''} onChange={(e) => setBuilding(e.target.value || null)} className="mt-1.5 w-full rounded-md border border-line2 bg-bg px-2 py-1.5 text-[13px]"><option value="">None, no verified plan</option>{buildings.map((b) => <option key={b.id} value={b.id}>{b.name}{b.distanceM !== undefined ? `, ${km(b.distanceM)}` : ''}</option>)}</select>
          {building && <><select aria-label="Floor" value={floor ?? ''} onChange={(e) => setFloor(e.target.value || null)} className="mt-1.5 w-full rounded-md border border-line2 bg-bg px-2 py-1.5 text-[13px]"><option value="">Which floor are you on?</option>{building.floors.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
            <p className="mt-1.5 text-faint">{building.verification === 'verified' ? 'Verified by the authority' : 'Not verified'}{building.isSimulated ? ', drill' : ''}. {building.exits.length} registered exits.</p></>}
        </div>
        {obs.length === 0 ? <p className="text-[13px] text-faint">Nothing noted yet. Point the camera at doors, corridors, stairs or anything worrying.</p> : (
          <ul className="grid gap-2">{obs.map((o) => { const I = OBS_ICON[o.category]; return (
            <motion.li key={o.id} layout initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="rounded-lg bg-white/5 p-2.5">
              <p className="flex items-center gap-2 text-[13px] font-medium"><I className="size-4 shrink-0" style={{ color: OBS_TONE(o.category) }} aria-hidden />{OBSERVATION_LABEL[o.category]}<span className="num ml-auto text-xs text-faint">{pct(o.confidence)}</span></p>
              <p className="mt-1 text-[13px] text-dim">{o.description}{o.whereInView ? ` (${o.whereInView})` : ''}</p>
              <p className="mt-1 flex items-center gap-2 text-[11px] text-faint">{ago(o.observedAt)}{o.needsVerification && <span className="rounded-sm bg-moderate/20 px-1.5 text-moderate">Needs checking by a person</span>}</p>
            </motion.li>) })}</ul>)}
        <p className="mt-3 text-[11px] text-faint">From camera images only. The AI cannot detect gas, hidden fire or whether a structure is stable, and cannot see beyond the camera.</p>
      </div>}
    </aside>
  )
}

/* ------------------------------------------------------------ escape sheet */
function EscapeSheet({ e, onClose, busy, blocked, onBlocked }: { e: VisionEscape | null; onClose: () => void; busy: boolean; blocked: string[]; onBlocked: (id: string) => void }) {
  const STATUS = { open: 'Open in the record', obstructed: 'Obstructed', restricted: 'Restricted', unknown: 'Condition unknown' } as const
  return (
    <AnimatePresence>{e && (
      <motion.section aria-label="Ways out" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 30, stiffness: 260 }}
        className="absolute inset-x-0 bottom-0 z-10 max-h-[82dvh] overflow-y-auto rounded-t-3xl bg-bg/97 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-float backdrop-blur-md sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[440px] sm:rounded-3xl">
        <div className="flex items-center justify-between"><h2 className="headline text-2xl">Ways out</h2><button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-raised"><X className="size-5" aria-hidden /></button></div>
        {busy && <p className="mt-1 flex items-center gap-2 text-[13px] text-dim"><Loader2 className="size-4 animate-spin" aria-hidden />Asking the escape agent again…</p>}
        <div className="mt-3 grid gap-1.5">{e.indoor.guidance.map((g) => <p key={g} className="rounded-lg bg-moderate/10 px-3 py-2 text-[13px] text-moderate">{g}</p>)}</div>
        {e.indoor.building && <>
          <p className="mt-4 text-xs tracking-wide text-faint uppercase">{e.indoor.building.name}, from the building record</p>
          <ul className="mt-2 grid gap-2">{e.indoor.exits.map((x, i) => (
            <motion.li key={x.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className={cx('rounded-xl border p-3', x.status === 'open' && !x.reportedBlocked ? 'border-accent/35' : 'border-line')}>
              <div className="flex items-start gap-3"><DoorOpen className={cx('mt-0.5 size-5 shrink-0', x.status === 'open' && !x.reportedBlocked ? 'text-accent' : 'text-faint')} aria-hidden />
                <div className="min-w-0 flex-1"><p className="font-medium">{x.name}</p>
                  <p className="text-[13px] text-dim">Floor {x.floor}, {x.kind.replace('_', ' ')}{x.leadsTo ? `. Leads to ${x.leadsTo} (record)` : ''}{x.accessible ? '. Step-free' : ''}</p>
                  <p className="mt-1 flex flex-wrap gap-1.5"><Tag tone={x.status === 'open' ? 'good' : x.status === 'unknown' ? 'warn' : 'bad'}>{STATUS[x.status]}</Tag>{x.sameFloor && <Tag tone="info">Your floor</Tag>}{x.reportedBlocked && <Tag tone="bad">You reported it blocked</Tag>}</p>
                  {x.caution && <p className="mt-1 text-xs text-moderate">{x.caution}</p>}</div>
                <button type="button" onClick={() => onBlocked(x.id)} className="shrink-0 rounded-full border border-line2 px-3 py-1.5 text-xs hover:bg-raised">{blocked.includes(x.id) ? 'Not blocked' : 'Blocked here'}</button></div>
            </motion.li>))}</ul>
          {e.indoor.stairs.length > 0 && <p className="mt-3 text-[13px] text-dim">Stairs: {e.indoor.stairs.map((s) => `${s.name}${s.accessible ? ' (step-free route)' : ''}`).join(', ')}</p>}
          {e.indoor.assemblyPoints.length > 0 && <p className="mt-1 text-[13px] text-dim">Assembly point: {e.indoor.assemblyPoints.map((a) => a.name).join(', ')}</p>}
          {e.indoor.excluded.length > 0 && <p className="mt-1 text-[13px] text-faint">Not listed: {e.indoor.excluded.map((x) => `${x.name} (${x.reason})`).join('; ')}</p>}
        </>}
        <div className="mt-4 rounded-xl bg-raised/60 p-3">
          <p className="flex items-center gap-2 text-[13px] font-medium"><Navigation2 className="size-4 text-accent" aria-hidden />Outside: route to a shelter</p>
          {e.outdoor ? <><p className="mt-1">{e.outdoor.shelterName}, {km(e.outdoor.distanceM)}{e.outdoor.exposedM > 0 ? `, ${km(e.outdoor.exposedM)} in a hazard` : ''}</p><p className="mt-1 text-[13px] text-dim">{e.outdoor.reason} Confidence {pct(e.outdoor.confidence)}.</p>
            <Link to={`/app?to=${e.outdoor.shelterId}`} className="mt-2 inline-flex h-9 items-center gap-2 rounded-full bg-accent px-4 text-[13px] font-medium text-[#0b1a10]"><Navigation2 className="size-4" aria-hidden />Navigate in Escape plan</Link></>
            : <p className="mt-1 text-[13px] text-dim">{e.outdoorNote}</p>}
        </div>
        {e.messages.length > 0 && <p className="mt-3 text-[11px] text-faint">Agents asked: {e.messages.map((m) => `${m.to} (${m.intent.replace('_', ' ')}, ${m.status})`).join(' · ')}</p>}
      </motion.section>)}</AnimatePresence>
  )
}

/* ------------------------------------------------------------------ SOS */
function SosDialog({ open, onClose, sessionId, at, onLocate, grab, hasObs, onSent, lang }: { onLocate: () => Promise<void>; open: boolean; onClose: () => void; sessionId: string; at: LatLng | null; grab: () => string | null; hasObs: boolean; onSent: (t: VisionTurn) => void; lang: Lang }) {
  const [category, setCategory] = useState<Category>('trapped'), [note, setNote] = useState(''), [shareObs, setShareObs] = useState(true), [shareTalk, setShareTalk] = useState(false), [photo, setPhoto] = useState(false), [people, setPeople] = useState(1), [medical, setMedical] = useState(false)
  const [busy, setBusy] = useState(false), [done, setDone] = useState<string | null>(null), [unsent, setUnsent] = useState<string | null>(null), key = useRef(crypto.randomUUID())
  const send = async () => {
    if (!at) return
    setBusy(true); setUnsent(null)
    try {
      const r = await api<{ incidentId: string; photo: boolean }>(`/vision/sessions/${sessionId}/sos`, { body: { idempotencyKey: key.current, category, location: at, note, shareObservations: shareObs && hasObs, shareTranscript: shareTalk, frame: photo ? grab() : null, peopleCount: people, medicalNeed: medical } })
      setDone(r.incidentId); onSent({ id: crypto.randomUUID(), role: 'system', source: 'agent', text: `SOS sent${r.photo ? ' with a photo' : ''}. The triage agent is reviewing it.`, language: lang, frameSent: false, engine: 'triage agent', safetyNote: null, createdAt: new Date().toISOString() })
    } catch (e) { setUnsent(e instanceof Error ? e.message : 'something went wrong.') } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onClose={onClose} title={done ? 'SOS sent' : 'Send SOS to the authority'} footer={done ? <Button look="solid" onClick={onClose}>Back to Vision</Button> : <><Button look="ghost" onClick={onClose}>Cancel</Button><Button look="danger" icon={LifeBuoy} busy={busy} disabled={!at} onClick={() => void send()}>Send SOS</Button></>}>
      {done ? <div className="grid gap-3"><p>Your report reached the SafeSOS server. The triage agent is assessing it and an authority will review it.</p><Link to={`/app/reports/${done}`} className="text-accent underline">Follow the report</Link><a href="tel:112" className="text-[#f7b0ab] underline">If you are in danger, also call 112</a></div> : (
        <div className="grid gap-4">
          {!at && <div role="alert" className="grid justify-items-start gap-2 text-moderate"><p>An SOS needs your location so the authority can find you. It is sent only with this SOS. If you cannot share it, call 112.</p><Button size="sm" onClick={() => void onLocate()}>Use my location</Button></div>}
          {unsent && <p role="alert" className="text-[#f7b0ab]">Not sent: {unsent} Call 112, or <Link to="/app/sos" className="underline">save an SOS that sends itself</Link> when the connection returns.</p>}
          <label className="grid gap-1.5"><span className="text-[13px] text-dim">What is happening</span><select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="h-11 rounded-md border border-line2 bg-bg px-2">{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></label>
          <label className="grid gap-1.5"><span className="text-[13px] text-dim">Anything else (floor, room, injuries)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} className="rounded-md border border-line2 bg-bg p-2" /></label>
          <div className="flex gap-4"><label className="flex items-center gap-2 text-[13px]">People<input type="number" min={1} max={500} value={people} onChange={(e) => setPeople(Math.max(1, +e.target.value || 1))} className="h-9 w-16 rounded-md border border-line2 bg-bg px-2" /></label><label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={medical} onChange={(e) => setMedical(e.target.checked)} />Someone needs medical help</label></div>
          <fieldset className="grid gap-2 rounded-lg bg-raised/50 p-3"><legend className="px-1 text-[13px] text-dim">Sent to the authority with your location</legend>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={shareObs && hasObs} disabled={!hasObs} onChange={(e) => setShareObs(e.target.checked)} className="mt-0.5" />Camera observations, marked as unverified AI notes{!hasObs && ' (none yet)'}</label>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={shareTalk} onChange={(e) => setShareTalk(e.target.checked)} className="mt-0.5" />The last few things I said</label>
            <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={photo} onChange={(e) => setPhoto(e.target.checked)} className="mt-0.5" />One photo from the camera now</label>
          </fieldset>
        </div>)}
    </Dialog>
  )
}

/* ---------------------------------------------------------------- ended */
function Ended({ e, onAgain }: { e: End; onAgain: () => void }) {
  const [gone, setGone] = useState(e.deleted)
  return (
    <motion.main initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="relative mx-auto grid h-full max-w-md content-center gap-4 px-6 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-accent/14 text-accent"><CameraOff className="size-7" aria-hidden /></span>
      <h1 className="headline text-3xl">Session ended</h1>
      <p className="text-dim">Camera and microphone are off.{gone ? ' The transcript and observations were deleted.' : e.unsent ? ' The server could not be reached, so the session is still open there. It closes by itself after 2 hours without use.' : ` The transcript and observations are kept for ${e.retentionDays} day${e.retentionDays === 1 ? '' : 's'}, then deleted.`}</p>
      {!gone && <Button icon={Trash2} onClick={async () => { try { await api(`/vision/sessions/${e.id}`, { method: 'DELETE' }); setGone(true) } catch { toast('Could not delete it. Try again.', 'error') } }}>Delete it now</Button>}
      <Button look="solid" icon={Camera} onClick={onAgain}>Start a new session</Button>
      <Link to="/app" className="text-[13px] text-dim hover:text-ink">Back to Escape plan</Link>
    </motion.main>
  )
}
