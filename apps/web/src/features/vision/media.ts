/** Browser media for SafeSOS Vision: camera, microphone level, speech in and out, and frame sampling. No AI here. */
import type { Lang } from '@safesos/shared'
import { useCallback, useEffect, useRef, useState } from 'react'

export const SPEECH_LANG: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }

/* ----------------------------------------------------------------- camera */
export type MediaState = 'off' | 'asking' | 'on' | 'denied' | 'missing' | 'busy' | 'error' | 'insecure'
const why = (e: unknown): MediaState => { const n = (e as DOMException)?.name; return n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'missing' : n === 'NotReadableError' ? 'busy' : 'error' }
export const MEDIA_TEXT: Record<MediaState, string> = {
  off: 'Off', asking: 'Asking for permission…', on: 'On', denied: 'Blocked. Allow it in the browser settings for this site.',
  missing: 'No device found.', busy: 'Another app is using it.', error: 'Could not start.', insecure: 'Needs a secure address (https or localhost).',
}

export const MEDIA_SHORT: Record<MediaState, string> = { off: 'off', asking: 'waiting for permission', on: 'on', denied: 'blocked', missing: 'not found', busy: 'in use elsewhere', error: 'stopped', insecure: 'needs https' }

export function useMedia() {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null)
  const [camera, setCamera] = useState<MediaState>('off'), [mic, setMic] = useState<MediaState>('off'), [facing, setFacing] = useState<'environment' | 'user'>('environment'), [cameras, setCameras] = useState(0)
  const attach = () => { if (video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play().catch(() => {}) } }
  const start = useCallback(async (want: { camera: boolean; mic: boolean }) => {
    if (!navigator.mediaDevices?.getUserMedia) { const why = window.isSecureContext ? 'missing' : 'insecure'; setCamera(want.camera ? why : 'off'); setMic(want.mic ? why : 'off'); return }
    stream.current?.getTracks().forEach((t) => t.stop())
    const s = new MediaStream()
    if (want.camera) { setCamera('asking'); try { const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } }); v.getTracks().forEach((t) => { s.addTrack(t); t.addEventListener('ended', () => setCamera('error')) }); setCamera('on') } catch (e) { setCamera(why(e)) } }
    if (want.mic) { setMic('asking'); try { const a = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); 
      // On Android a page that holds the microphone blocks speech recognition, so keep the permission and let go of the track.
      if (/Android/i.test(navigator.userAgent)) a.getTracks().forEach((t) => t.stop()); else a.getTracks().forEach((t) => s.addTrack(t)); setMic('on') } catch (e) { setMic(why(e)) } }
    stream.current = s; attach()
    try { setCameras((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length) } catch { /* not allowed */ }
  }, [])
  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setCamera((c) => (c === 'on' ? 'off' : c)); setMic((m) => (m === 'on' ? 'off' : m)) }, [])
  const switchCamera = useCallback(async () => {
    const next = facing === 'environment' ? 'user' : 'environment'
    try {
      const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { exact: next } } })
      stream.current?.getVideoTracks().forEach((t) => { t.stop(); stream.current!.removeTrack(t) })
      v.getVideoTracks().forEach((t) => stream.current!.addTrack(t)); attach(); setFacing(next)
    } catch { /* this device has one camera */ }
  }, [facing])
  const setMicEnabled = (on: boolean) => stream.current?.getAudioTracks().forEach((t) => { t.enabled = on })
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), [])
  return { video, stream, camera, mic, facing, cameras, start, stop, switchCamera, setMicEnabled }
}

/* ----------------------------------------------------- microphone level */
export function useLevel(stream: React.RefObject<MediaStream | null>, on: boolean) {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    const track = stream.current?.getAudioTracks()[0]
    if (!on || !track) { setLevel(0); return }
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(new MediaStream([track])), an = ctx.createAnalyser()
    an.fftSize = 512; src.connect(an)
    const buf = new Uint8Array(an.fftSize); let raf = 0
    const tick = () => { an.getByteTimeDomainData(buf); let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2; setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4)); raf = requestAnimationFrame(tick) }
    tick()
    return () => { cancelAnimationFrame(raf); void ctx.close() }
  }, [on, stream])
  return level
}

/* --------------------------------------------------------- frame sampling */
const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null
const tiny = typeof document !== 'undefined' ? document.createElement('canvas') : null
/** One JPEG frame, at most 640 px wide, as base64 without the data: prefix. */
export function grabFrame(v: HTMLVideoElement | null): string | null {
  if (!v || !canvas || v.readyState < 2 || !v.videoWidth) return null
  const w = Math.min(640, v.videoWidth), h = Math.round((v.videoHeight / v.videoWidth) * w)
  canvas.width = w; canvas.height = h
  canvas.getContext('2d')!.drawImage(v, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', 0.62).split(',')[1] ?? null
}
/** A 32 x 18 grey thumbnail, to send automatic frames only when the view changed. */
export function signature(v: HTMLVideoElement | null): Uint8Array | null {
  if (!v || !tiny || v.readyState < 2) return null
  tiny.width = 32; tiny.height = 18
  const c = tiny.getContext('2d', { willReadFrequently: true })!
  c.drawImage(v, 0, 0, 32, 18)
  const d = c.getImageData(0, 0, 32, 18).data, out = new Uint8Array(32 * 18)
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3
  return out
}
export const difference = (a: Uint8Array | null, b: Uint8Array | null) => { if (!a || !b) return 255; let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length }

/* ------------------------------------------------------------ speech in/out */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null }
const Recognition: (new () => Rec) | undefined = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : undefined
export const canListen = !!Recognition
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

const pickVoice = (voices: SpeechSynthesisVoice[], lang: Lang) => voices.find((v) => v.lang.replace('_', '-') === SPEECH_LANG[lang]) ?? voices.find((v) => v.lang.startsWith(lang)) ?? (lang === 'mr' ? voices.find((v) => v.lang.startsWith('hi')) : undefined)
/** Browsers load voices late. Waits up to a second so the first sentence is not lost. */
const loadVoices = async () => { for (let i = 0; i < 10 && !speechSynthesis.getVoices().length; i++) await new Promise((r) => setTimeout(r, 100)); return speechSynthesis.getVoices() }
/** One sentence at a time: long utterances are cut off by some browsers. */
export const sentences = (text: string) => text.split(/(?<=[।.!?])\s+/).filter(Boolean)

export function useSpeech(lang: Lang, onFinal: (text: string) => void) {
  const rec = useRef<Rec | null>(null), [listening, setListening] = useState(false), [interim, setInterim] = useState(''), [speaking, setSpeaking] = useState(false), [error, setError] = useState<string | null>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const final = useRef(onFinal); final.current = onFinal
  useEffect(() => { if (!canSpeak) return; const f = () => setVoices(speechSynthesis.getVoices()); f(); speechSynthesis.addEventListener('voiceschanged', f); return () => speechSynthesis.removeEventListener('voiceschanged', f) }, [])
  const voice = pickVoice(voices, lang)
  const voiceNote = !canSpeak ? 'This browser cannot speak. Replies are shown as text.' : !voice && voices.length ? `No ${lang === 'en' ? 'English' : lang === 'hi' ? 'Hindi' : 'Marathi'} voice on this device. Replies are shown as text.` : lang === 'mr' && voice?.lang.startsWith('hi') ? 'Using a Hindi voice for Marathi.' : null

  const turn = useRef(0)
  const hush = useCallback(() => { turn.current++; if (canSpeak) speechSynthesis.cancel(); setSpeaking(false) }, [])
  const stopListening = useCallback(() => { rec.current?.abort(); rec.current = null; setListening(false); setInterim('') }, [])
  const listen = useCallback(() => {
    if (!Recognition) { setError('Voice input is not supported in this browser. Type instead.'); return }
    hush(); rec.current?.abort()                           // the person interrupts: stop talking at once
    const r = new Recognition(); rec.current = r
    r.lang = SPEECH_LANG[lang]; r.interimResults = true; r.continuous = false
    r.onresult = (e: any) => {
      let text = '', done = false
      for (let i = e.resultIndex; i < e.results.length; i++) { text += e.results[i][0].transcript; if (e.results[i].isFinal) done = true }
      setInterim(text)
      if (done && text.trim()) { setInterim(''); final.current(text.trim()) }
    }
    r.onerror = (e: any) => setError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Speech recognition is blocked. Allow the microphone, or type instead.' : e.error === 'no-speech' ? null : e.error === 'network' ? 'Speech recognition needs a connection. Type instead.' : `Speech recognition stopped (${e.error}).`)
    r.onend = () => { if (rec.current === r) { rec.current = null; setListening(false) } }
    setError(null); setListening(true)
    try { r.start() } catch { setListening(false) }
  }, [lang, hush])
  /** Speaks, then calls `then` even if the browser fails, so the conversation never stops because a voice did. Not called when interrupted. */
  const say = useCallback(async (text: string, then?: () => void) => {
    hush()
    const mine = turn.current
    if (!canSpeak || !text) { then?.(); return }
    const v = pickVoice(await loadVoices(), lang)
    if (mine !== turn.current) return
    if (!v) { then?.(); return }
    setSpeaking(true)
    for (const part of sentences(text)) {
      await new Promise<void>((done) => {
        const u = new SpeechSynthesisUtterance(part); u.voice = v; u.lang = v.lang; u.rate = 0.96
        let limit = setTimeout(done, 4000)                              // never started: the browser is blocking sound
        u.onstart = () => { clearTimeout(limit); limit = setTimeout(done, 5000 + part.length * 150) }
        u.onend = u.onerror = () => { clearTimeout(limit); done() }
        speechSynthesis.speak(u)
      })
      if (mine !== turn.current) return
    }
    setSpeaking(false); then?.()
  }, [lang, hush])
  useEffect(() => () => { rec.current?.abort(); hush() }, [hush])
  return { listening, interim, speaking, error, listen, stopListening, say, hush, voiceNote }
}
