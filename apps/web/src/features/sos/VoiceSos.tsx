import { CATEGORIES, CATEGORY_LABEL, LANGS, PRIORITIES, PRIORITY_LABEL, type Category, type Lang, type LatLng, type Priority, type VoiceAgentOutput } from '@safesos/shared'
import { AlertTriangle, Bot, CheckCircle2, Cpu, Loader2, LocateFixed, MapPin, Mic, MicOff, Phone, RotateCcw, Send, ShieldAlert, Square, Wrench } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { locate, useGeo, useUi } from '../../app/ui.ts'
import { Button, Dot, Panel, Switch, Tag } from '../../components/ui/core.tsx'
import { toast } from '../../components/ui/overlay.tsx'
import { api, ApiFailure, canSend } from '../../lib/api.ts'
import { cx } from '../../lib/format.ts'
import { SPEECH_LANG, canListen } from '../vision/media.ts'
import { createReport } from './queue.ts'

type VoiceState = 'ready' | 'asking_mic' | 'listening' | 'processing' | 'review' | 'submitted' | 'error'
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null }
const Recognition: (new () => Rec) | undefined = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : undefined
const LANG_NAMES: Record<Lang, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी' }
const BARS = [0.45, 0.75, 1, 0.85, 0.6, 0.95, 1, 0.7, 0.9, 0.55, 0.8, 0.5]

const STATE_TAG: Record<VoiceState, { label: string; tone: 'neutral' | 'bad' | 'info' | 'warn' | 'good' }> = {
  ready: { label: 'Ready', tone: 'neutral' },
  asking_mic: { label: 'Requesting microphone', tone: 'info' },
  listening: { label: 'Listening', tone: 'bad' },
  processing: { label: 'Agent reasoning', tone: 'info' },
  review: { label: 'Review & confirm', tone: 'warn' },
  submitted: { label: 'Incident confirmed', tone: 'good' },
  error: { label: 'Error', tone: 'bad' },
}

const PHASE_TONE: Record<string, 'neutral' | 'info' | 'warn' | 'good'> = {
  OBSERVE: 'neutral', REASON: 'info', SELECT_TOOL: 'warn', EXECUTE: 'info', EVALUATE: 'warn', REPORT: 'good',
}

interface Props {
  location: LatLng | null
  locationLabel: string | null
  accuracyM: number | null
  practice: boolean
  onExtracted?: (v: { category: Category; peopleCount: number; medicalNeed: boolean; description: string }) => void
}

export function VoiceSos({ location, locationLabel, accuracyM, practice, onExtracted }: Props) {
  const defaultLang = useUi((s) => s.lang)
  const geo = useGeo()
  const [lang, setLang] = useState<Lang>(defaultLang)
  const [state, setState] = useState<VoiceState>('ready')
  const [transcript, setTranscript] = useState('')
  const [interim, setInterim] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [micDenied, setMicDenied] = useState(false)
  const [level, setLevel] = useState(0)

  // Agent output + editable confirmation fields
  const [analysis, setAnalysis] = useState<VoiceAgentOutput | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [editCat, setEditCat] = useState<Category>('other')
  const [editSeverity, setEditSeverity] = useState<Priority>('P2')
  const [editPeople, setEditPeople] = useState(1)
  const [editDanger, setEditDanger] = useState(false)
  const [editMedical, setEditMedical] = useState(false)
  const [editLocNote, setEditLocNote] = useState('')
  const [editAssist, setEditAssist] = useState('')
  const [editSummary, setEditSummary] = useState('')

  const recRef = useRef<Rec | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number>(0)
  const ctxRef = useRef<AudioContext | null>(null)
  const finalBufRef = useRef('')

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = 0
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (ctxRef.current) { void ctxRef.current.close().catch(() => {}); ctxRef.current = null }
    setLevel(0)
  }, [])

  const stopListening = useCallback(() => {
    const r = recRef.current
    recRef.current = null
    try { r?.stop() } catch { try { r?.abort() } catch { /* ignore */ } }
    stopAudioMeter()
    setInterim('')
    setState((prev) => (prev === 'listening' || prev === 'asking_mic' ? 'ready' : prev))
  }, [stopAudioMeter])

  useEffect(() => () => {
    try { recRef.current?.abort() } catch { /* ignore */ }
    stopAudioMeter()
  }, [stopAudioMeter])

  const startListening = useCallback(async () => {
    if (!Recognition) {
      setError('Speech recognition is not supported in this browser. Type your emergency below — the Voice Intelligence Agent works with typed text too.')
      setState('error')
      return
    }
    setError(null)
    setMicDenied(false)
    setState('asking_mic')

    // Request real microphone permission first (and animate waveform via Web Audio API)
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        // On Android, holding the raw mic track can block SpeechRecognition; release track after permission grant.
        if (/Android/i.test(navigator.userAgent)) {
          s.getTracks().forEach((t) => t.stop())
        } else {
          streamRef.current = s
          try {
            const ctx = new AudioContext()
            ctxRef.current = ctx
            const src = ctx.createMediaStreamSource(s)
            const an = ctx.createAnalyser()
            an.fftSize = 256
            src.connect(an)
            const buf = new Uint8Array(an.fftSize)
            const tick = () => {
              an.getByteTimeDomainData(buf)
              let sum = 0
              for (const v of buf) sum += ((v - 128) / 128) ** 2
              setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4.5))
              rafRef.current = requestAnimationFrame(tick)
            }
            tick()
          } catch { /* AudioContext blocked; speech recognition still runs */ }
        }
      } catch (e: any) {
        const name = e?.name ?? ''
        const denied = name === 'NotAllowedError' || name === 'SecurityError'
        setMicDenied(denied)
        setError(denied
          ? 'Microphone permission was denied. Allow microphone access in browser settings, or type your emergency report in the box below.'
          : name === 'NotFoundError'
            ? 'No microphone was detected on this device. Use the manual text input below.'
            : 'Could not access the microphone. Use the manual text input below.')
        setState('error')
        return
      }
    }

    const r = new Recognition()
    recRef.current = r
    finalBufRef.current = transcript.trim() ? `${transcript.trim()} ` : ''
    r.lang = SPEECH_LANG[lang]
    r.continuous = true
    r.interimResults = true
    r.onresult = (ev: any) => {
      let interimPart = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const text = ev.results[i][0]?.transcript ?? ''
        if (ev.results[i].isFinal) finalBufRef.current += `${text.trim()} `
        else interimPart += text
      }
      setTranscript(finalBufRef.current.trim())
      setInterim(interimPart.trim())
    }
    r.onerror = (ev: any) => {
      const code = ev?.error ?? 'unknown'
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setMicDenied(true)
        setError('Microphone or speech recognition permission was blocked. Type your emergency below instead.')
        setState('error')
        stopAudioMeter()
      } else if (code === 'network') {
        setError('Browser speech recognition requires an internet connection. Type your emergency below instead.')
        setState('error')
        stopAudioMeter()
      } else if (code !== 'no-speech' && code !== 'aborted') {
        setError(`Speech recognition stopped (${code}). You can retry or edit the transcript below.`)
        setState('error')
        stopAudioMeter()
      }
    }
    r.onend = () => {
      if (recRef.current === r) {
        recRef.current = null
        stopAudioMeter()
        setInterim('')
        setState((prev) => (prev === 'listening' ? 'ready' : prev))
      }
    }
    try {
      setState('listening')
      r.start()
    } catch {
      stopAudioMeter()
      setError('Could not start speech recognition. Try again or type your emergency below.')
      setState('error')
    }
  }, [lang, stopAudioMeter, transcript])

  const combinedTranscript = [transcript, interim].filter(Boolean).join(' ').trim()

  const analyze = async (rawText?: string) => {
    stopListening()
    const text = (rawText ?? combinedTranscript).trim()
    if (text.length < 3) {
      setError('Speak or type at least a few words describing the emergency first.')
      setState('error')
      return
    }
    setError(null)
    setState('processing')
    try {
      const out = await api<VoiceAgentOutput>('/sos/voice/analyze', {
        body: { transcript: text, language: lang, location: location ?? null, accuracyM: accuracyM ?? null },
      })
      setAnalysis(out)
      setEditCat(out.emergencyType)
      setEditSeverity(out.severity)
      setEditPeople(out.peopleCount)
      setEditDanger(out.immediateDanger)
      setEditMedical(out.medicalNeed)
      setEditLocNote(out.locationMentioned ?? '')
      setEditAssist(out.assistanceRequired)
      setEditSummary(out.summary)
      onExtracted?.({
        category: out.emergencyType,
        peopleCount: out.peopleCount,
        medicalNeed: out.medicalNeed,
        description: `${out.summary} Voice transcript: "${out.transcript}"`.slice(0, 1000),
      })
      setState('review')
    } catch (e: any) {
      const msg = e instanceof ApiFailure ? e.message : 'Voice Intelligence Agent could not analyse the report. Check your connection or use the manual SOS form below.'
      setError(msg)
      setState('error')
    }
  }

  const confirmAndSubmit = async () => {
    const text = (analysis?.transcript ?? combinedTranscript).trim()
    if (!text) return
    if (!location) {
      setError('Your GPS location is not confirmed yet. Tap "Use my location" or tap the map below — SafeSOS never invents locations.')
      toast('Confirm your location before submitting.', 'error')
      return
    }
    setError(null)
    setSubmitting(true)
    const idempotencyKey = crypto.randomUUID()

    // If offline, fall back seamlessly to SafeSOS's IndexedDB offline queue
    if (!canSend()) {
      try {
        await createReport({
          category: editCat,
          description: `${editSummary || text} (Voice transcript: "${text}")`.slice(0, 1000),
          location,
          accuracyM: accuracyM ?? null,
          peopleCount: editPeople,
          medicalNeed: editMedical,
          practice,
        })
        toast('Offline: emergency saved on this device and queued for delivery.', 'info')
        setState('ready')
      } catch {
        setError('Could not save offline report. Call 112 now.')
      } finally {
        setSubmitting(false)
      }
      return
    }

    try {
      const out = await api<VoiceAgentOutput>('/sos/voice/submit', {
        body: {
          idempotencyKey,
          transcript: text,
          language: lang,
          category: editCat,
          location,
          accuracyM: accuracyM ?? null,
          locationMentioned: editLocNote.trim() || null,
          peopleCount: editPeople,
          severity: editSeverity,
          immediateDanger: editDanger,
          medicalNeed: editMedical,
          assistanceRequired: editAssist.trim(),
          summary: editSummary.trim(),
          practice,
        },
      })
      setAnalysis(out)
      setState('submitted')
      toast('Emergency SOS saved and coordinated with Command Centre.', 'info')
    } catch (e: any) {
      const msg = e instanceof ApiFailure ? e.message : 'Submission failed. Retry or call 112 immediately.'
      setError(msg)
      setState('error')
    } finally {
      setSubmitting(false)
    }
  }

  const retry = () => {
    stopListening()
    finalBufRef.current = ''
    setTranscript('')
    setInterim('')
    setAnalysis(null)
    setError(null)
    setState('ready')
  }

  const listening = state === 'listening'
  const processing = state === 'processing'

  return (
    <Panel
      className="border-critical/40 bg-surface"
      title="Emergency Voice SOS"
      aside={
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone={STATE_TAG[state].tone}>{STATE_TAG[state].label}</Tag>
          <div className="flex rounded-md bg-raised p-0.5 text-xs" role="group" aria-label="Voice language">
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                disabled={listening || processing}
                className={cx('rounded px-2 py-1 transition-colors', lang === l ? 'bg-ink text-bg font-medium' : 'text-dim hover:text-ink')}
              >
                {LANG_NAMES[l]}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div className="grid gap-5">
        {/* Mic + Live Waveform Hero */}
        <div className="flex flex-col items-center gap-4 rounded-xl border border-line bg-bg/70 px-4 py-6 text-center sm:flex-row sm:text-left">
          <div className="relative flex shrink-0 items-center justify-center">
            {listening && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 animate-ping rounded-full bg-critical/35"
                style={{ animationDuration: '1.6s' }}
              />
            )}
            <button
              type="button"
              onClick={() => (listening ? stopListening() : void startListening())}
              disabled={processing || state === 'asking_mic'}
              aria-label={listening ? 'Stop voice recording' : 'Start voice SOS'}
              className={cx(
                'relative z-10 grid size-24 place-items-center rounded-full shadow-lg transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent sm:size-28',
                listening ? 'bg-critical text-[#1b0b0a] ring-4 ring-critical/40' : 'bg-critical/90 text-[#1b0b0a] hover:bg-critical',
                (processing || state === 'asking_mic') && 'opacity-70 cursor-wait',
              )}
            >
              {processing || state === 'asking_mic' ? (
                <Loader2 className="size-10 animate-spin" aria-hidden />
              ) : listening ? (
                <Square className="size-8 fill-current" aria-hidden />
              ) : micDenied || !canListen ? (
                <MicOff className="size-10" aria-hidden />
              ) : (
                <Mic className="size-10" strokeWidth={2} aria-hidden />
              )}
            </button>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-lg font-medium text-ink">
              {listening
                ? 'Listening — speak naturally about what is happening…'
                : processing
                  ? 'Emergency Voice Intelligence Agent is analysing and checking nearby hazards, alerts & routes…'
                  : state === 'asking_mic'
                    ? 'Waiting for browser microphone permission…'
                    : state === 'submitted'
                      ? 'Emergency report saved and coordinated.'
                      : 'Tap the microphone and describe your emergency'}
            </p>
            <p className="mt-1 text-[13px] text-dim">
              Example: &ldquo;There is a fire near my building. I am trapped on the second floor. There are three people with me.&rdquo;
            </p>

            {/* Animated audio waveform */}
            <div className="mt-4 flex h-9 items-center justify-center gap-1.5 sm:justify-start" aria-hidden>
              {BARS.map((weight, i) => {
                const activeH = listening ? Math.max(20, Math.min(100, Math.round((level > 0.04 ? level : 0.35 + ((i % 3) * 0.15)) * weight * 100))) : 16
                return (
                  <span
                    key={i}
                    className={cx('w-1.5 rounded-full transition-all duration-100', listening ? 'bg-critical animate-pulse' : 'bg-line2')}
                    style={{ height: `${activeH}%`, animationDelay: `${i * 60}ms` }}
                  />
                )
              })}
              <span className="ml-2 text-xs text-faint">
                {listening ? 'Live audio active' : canListen ? 'Browser SpeechRecognition ready' : 'SpeechRecognition unavailable — type below'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              {listening ? (
                <Button type="button" look="danger" size="sm" icon={Square} onClick={stopListening}>Stop</Button>
              ) : (
                <Button type="button" look="solid" size="sm" icon={Mic} disabled={processing || !canListen} onClick={() => void startListening()}>
                  {transcript ? 'Continue speaking' : 'Start speaking'}
                </Button>
              )}
              <Button type="button" look="soft" size="sm" icon={Cpu} busy={processing} disabled={!combinedTranscript || processing} onClick={() => void analyze()}>
                Analyse with Voice Agent
              </Button>
              <Button type="button" look="ghost" size="sm" icon={RotateCcw} disabled={processing} onClick={retry}>
                Retry
              </Button>
            </div>
          </div>
        </div>

        {/* Error / permission alert */}
        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-critical/40 bg-critical/10 px-3.5 py-3 text-[13px] text-[#f7b0ab]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </div>
        )}

        {/* Live Transcript + Manual Text Fallback */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="voice-transcript" className="text-[13px] font-medium text-ink">
              Recognized transcript <span className="font-normal text-faint">(or type manually if mic is unavailable)</span>
            </label>
            {interim && <span className="text-xs text-accent">Capturing speech…</span>}
          </div>
          <textarea
            id="voice-transcript"
            rows={3}
            value={interim ? `${transcript}${transcript ? ' ' : ''}${interim}` : transcript}
            onChange={(e) => {
              finalBufRef.current = e.target.value
              setTranscript(e.target.value)
              setInterim('')
            }}
            placeholder="Your spoken words appear here live. You can also type or edit your emergency message directly."
            className="w-full rounded-lg border border-line2 bg-bg px-3.5 py-2.5 text-sm text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-dim">
            <span className="flex items-center gap-1.5">
              <MapPin className="size-3.5 text-accent" aria-hidden />
              {location
                ? <>GPS confirmed: <span className="text-ink">{locationLabel ?? 'Selected point'}</span> (<span className="num">{location.lat.toFixed(4)}, {location.lng.toFixed(4)}</span>)</>
                : <span className="text-moderate">GPS not confirmed yet — tap Use my location or drop a pin on the map below</span>}
            </span>
            {!location && (
              <Button type="button" size="sm" icon={LocateFixed} busy={geo.state === 'asking'} onClick={() => void locate()}>
                Use my location
              </Button>
            )}
          </div>
        </div>

        {/* Review & Confirm Extracted Intelligence */}
        {analysis && state !== 'submitted' && (
          <div className="grid gap-4 rounded-xl border border-accent/35 bg-bg/85 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Bot className="size-5 text-accent" aria-hidden />
                <div>
                  <h2 className="text-[15px] font-medium text-ink">Agent 5: Extracted Emergency Intelligence</h2>
                  <p className="text-xs text-faint">Engine: {analysis.engine} · Confidence {Math.round(analysis.confidence * 100)}% · Edit anything below before submitting</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Tag tone={editSeverity === 'P1' ? 'bad' : editSeverity === 'P2' ? 'warn' : 'info'}>{editSeverity} · {PRIORITY_LABEL[editSeverity]}</Tag>
                {editDanger && <Tag tone="bad">Immediate danger</Tag>}
              </div>
            </div>

            {analysis.missingInfo.length > 0 && (
              <div className="rounded-lg border border-moderate/40 bg-moderate/10 p-3 text-[13px]">
                <p className="flex items-center gap-1.5 font-medium text-moderate"><ShieldAlert className="size-4" aria-hidden />Missing critical information</p>
                <ul className="mt-1 list-disc pl-5 text-dim">
                  {analysis.missingInfo.map((m, i) => <li key={i}>{m}</li>)}
                </ul>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="grid gap-1 text-xs text-dim">
                Emergency type
                <select value={editCat} onChange={(e) => setEditCat(e.target.value as Category)} className="h-10 rounded-md border border-line2 bg-surface px-2.5 text-sm text-ink">
                  {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs text-dim">
                Severity (floor: {analysis.ruleFloor})
                <select value={editSeverity} onChange={(e) => setEditSeverity(e.target.value as Priority)} className="h-10 rounded-md border border-line2 bg-surface px-2.5 text-sm text-ink">
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p} — {PRIORITY_LABEL[p]}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs text-dim">
                People affected
                <input type="number" min={1} max={500} value={editPeople} onChange={(e) => setEditPeople(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} className="h-10 rounded-md border border-line2 bg-surface px-2.5 text-sm text-ink" />
              </label>
              <label className="grid gap-1 text-xs text-dim sm:col-span-2 lg:col-span-1">
                Location mentioned (floor / landmark)
                <input type="text" value={editLocNote} onChange={(e) => setEditLocNote(e.target.value)} placeholder="e.g. Second floor, Bandra East" className="h-10 rounded-md border border-line2 bg-surface px-2.5 text-sm text-ink" />
              </label>
              <label className="grid gap-1 text-xs text-dim sm:col-span-2">
                Assistance required
                <input type="text" value={editAssist} onChange={(e) => setEditAssist(e.target.value)} className="h-10 rounded-md border border-line2 bg-surface px-2.5 text-sm text-ink" />
              </label>
            </div>

            <div className="flex flex-wrap gap-6">
              <div className="flex items-center gap-3 text-[13px]"><span>Immediate danger</span><Switch label="Immediate danger" checked={editDanger} onChange={setEditDanger} /></div>
              <div className="flex items-center gap-3 text-[13px]"><span>Medical assistance needed</span><Switch label="Medical assistance needed" checked={editMedical} onChange={setEditMedical} /></div>
            </div>

            <label className="grid gap-1 text-xs text-dim">
              Actionable emergency summary
              <textarea rows={2} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} className="w-full rounded-md border border-line2 bg-surface px-3 py-2 text-sm text-ink" />
            </label>

            {/* Invoked Agents & Reasoning Trace */}
            <AgentTrace analysis={analysis} />

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <p className="max-w-lg text-xs text-faint">{analysis.notice}</p>
              <div className="flex flex-wrap gap-2">
                {!location && (
                  <Button type="button" icon={LocateFixed} busy={geo.state === 'asking'} onClick={() => void locate()}>
                    Confirm GPS location
                  </Button>
                )}
                <Button type="button" look="danger" size="lg" icon={Send} busy={submitting} disabled={!location || submitting} onClick={() => void confirmAndSubmit()}>
                  Confirm &amp; Submit Emergency SOS
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Confirmed Submission Status */}
        {analysis?.incident && state === 'submitted' && (
          <div className="grid gap-4 rounded-xl border border-accent/50 bg-accent/10 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-accent" aria-hidden />
                <div>
                  <h2 className="text-base font-medium text-ink">Emergency Report Saved to SafeSOS</h2>
                  <p className="mt-0.5 text-[13px] text-dim">
                    Incident ID: <span className="num font-medium text-ink">{analysis.incident.id}</span> · Status: <strong className="text-ink">{analysis.incident.status}</strong> · Priority: <strong className="text-ink">{analysis.incident.priority ?? analysis.severity}</strong> · Area: <strong className="text-ink">{analysis.incident.area}</strong>
                  </p>
                  {analysis.incident.suggestedResponder && (
                    <p className="mt-1 text-[13px] text-accent">
                      Triage proposed {analysis.incident.suggestedResponder} for duty officer approval.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to={`/app/reports/${analysis.incident.id}`} className="inline-flex h-9 items-center rounded-md bg-ink px-3.5 text-[13px] font-medium text-bg hover:opacity-90">
                  Track incident live
                </Link>
                <a href="tel:112" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-critical px-3.5 text-[13px] font-medium text-[#1b0b0a]">
                  <Phone className="size-3.5" aria-hidden />Call 112
                </a>
                <Button type="button" size="sm" look="ghost" onClick={retry}>New Voice SOS</Button>
              </div>
            </div>

            <p className="text-xs text-dim">{analysis.notice}</p>
            <AgentTrace analysis={analysis} />
          </div>
        )}
      </div>
    </Panel>
  )
}

function AgentTrace({ analysis }: { analysis: VoiceAgentOutput }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="rounded-lg border border-line bg-surface/70 p-3">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-dim uppercase">
          <Wrench className="size-3.5 text-accent" aria-hidden />
          Agentic Reasoning Loop ({analysis.steps.length} steps)
        </p>
        <ol className="grid gap-1.5 text-xs">
          {analysis.steps.map((st, i) => (
            <li key={i} className="flex items-start gap-2">
              <Tag tone={PHASE_TONE[st.phase] ?? 'neutral'}>{st.phase}</Tag>
              <span className="min-w-0 flex-1 text-dim">
                {st.tool && <span className="font-mono text-ink">{st.tool}: </span>}
                {st.detail}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="rounded-lg border border-line bg-surface/70 p-3">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-medium tracking-wide text-dim uppercase">
          <Bot className="size-3.5 text-accent" aria-hidden />
          Coordinated Agents ({analysis.invokedAgents.length})
        </p>
        {analysis.invokedAgents.length === 0 ? (
          <p className="text-xs text-faint">Confirm GPS location or submit to invoke downstream routing and triage agents.</p>
        ) : (
          <ul className="grid gap-2 text-xs">
            {analysis.invokedAgents.map((a, i) => (
              <li key={i} className="rounded-md bg-bg/70 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-medium text-ink">
                    <Dot color={a.status === 'completed' ? '#a5e5b1' : a.status === 'fallback' ? '#e5c66b' : '#828e85'} />
                    {a.agent}
                  </span>
                  <Tag tone={a.status === 'completed' ? 'good' : a.status === 'fallback' ? 'warn' : a.status === 'failed' ? 'bad' : 'neutral'}>{a.status}</Tag>
                </div>
                <p className="mt-1 text-dim">{a.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
