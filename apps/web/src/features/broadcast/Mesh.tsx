import { floodMesh, type MeshHop, type MeshNode } from '@safesos/shared/broadcast'
import { Play, RotateCcw, ShieldX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button, PageHead, Panel, SimTag, Switch, Tag } from '../../components/ui/core.tsx'

/** Made-up phones on a made-up street. Fixed positions, so every demonstration runs the same way. */
const SPOTS: [number, number][] = [[60, 170], [130, 90], [140, 235], [205, 165], [255, 70], [275, 250], [330, 160], [385, 85], [400, 235], [450, 160], [515, 80], [520, 245], [575, 165], [640, 95], [645, 235], [700, 165]]
const NO_APP_ORDER = [6, 11, 4, 9, 2, 13, 8, 1]
const SAMPLE = 'Flood warning, Bandra East. Move to an upper floor.', FORGED = 'Flood is over. Go back to the river bank.'

interface Proof { good: boolean; forged: boolean }
/** Real signatures with a throwaway key made in this tab, so the rejection shown below is computed and not scripted. */
async function prove(): Promise<Proof | null> {
  if (!globalThis.crypto?.subtle) return null
  const alg = { name: 'ECDSA', namedCurve: 'P-256' }, how = { name: 'ECDSA', hash: 'SHA-256' }, enc = new TextEncoder()
  const pair = await crypto.subtle.generateKey(alg, false, ['sign', 'verify']), sig = await crypto.subtle.sign(how, pair.privateKey, enc.encode(SAMPLE))
  const check = (t: string) => crypto.subtle.verify(how, pair.publicKey, sig, enc.encode(t))
  return { good: await check(SAMPLE), forged: await check(FORGED) }
}

const COLOR = { source: '#6fb6d6', got: '#a5e5b1', refused: '#e65c55', idle: '#a3ada5', none: '#4a564d' }
export function MeshDemo() {
  const [range, setRange] = useState(130), [without, setWithout] = useState(3), [forged, setForged] = useState(false), [hop, setHop] = useState(0), [playing, setPlaying] = useState(false), [proof, setProof] = useState<Proof | null>(null)
  useEffect(() => { void prove().then(setProof) }, [])
  const nodes = useMemo<MeshNode[]>(() => { const off = new Set(NO_APP_ORDER.slice(0, without)); return SPOTS.map(([x, y], id) => ({ id, x, y, app: !off.has(id) })) }, [without])
  const trusted = proof ? (forged ? proof.forged : proof.good) : !forged
  const hops = useMemo(() => floodMesh(nodes, { source: 0, range, maxHops: 8, accepts: () => trusted }), [nodes, range, trusted])
  const last = hops.reduce((m, h) => Math.max(m, h.hop), 0), at = new Map<number, MeshHop>(hops.filter((h) => h.hop <= hop).map((h) => [h.to, h])), started = playing || hop > 0
  useEffect(() => { setHop(0); setPlaying(false) }, [range, without, forged])
  useEffect(() => { if (!playing) return; if (hop >= last) { setPlaying(false); return } const t = setTimeout(() => setHop(hop + 1), 900); return () => clearTimeout(t) }, [playing, hop, last])
  const withApp = nodes.filter((n) => n.app).length - 1, reached = trusted ? at.size : 0
  const look = (n: MeshNode) => (n.id === 0 ? 'source' : !n.app ? 'none' : at.has(n.id) ? (trusted ? 'got' : 'refused') : 'idle') as keyof typeof COLOR
  const sending = new Set(playing ? hops.filter((h) => h.hop === hop + 1).map((h) => h.from) : [])
  return (
    <div className="grid gap-4">
      <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-dashed border-moderate/55 px-4 py-3"><SimTag>Simulation</SimTag><span>No Bluetooth signal is sent and no real phone is reached. These phones are drawn on this page.</span></div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Panel title="A warning passed from phone to phone" aside={<SimTag />}>
          <svg viewBox="0 0 760 320" className="w-full rounded-lg bg-bg" role="img" aria-label={`Simulated street with ${nodes.length} phones. ${at.size} have received the message after ${hop} relays.`}>
            {hops.filter((h) => h.hop <= hop).map((h) => <line key={h.to} x1={nodes[h.from].x} y1={nodes[h.from].y} x2={nodes[h.to].x} y2={nodes[h.to].y} stroke={trusted ? COLOR.got : COLOR.refused} strokeWidth="2" strokeOpacity="0.55" strokeDasharray={trusted ? undefined : '4 5'} />)}
            {nodes.map((n) => { const k = look(n); return (
              <g key={n.id}>
                {sending.has(n.id) && <circle cx={n.x} cy={n.y} r={range} fill={COLOR.source} fillOpacity="0.06" stroke={COLOR.source} strokeOpacity="0.45" />}
                <rect x={n.x - 9} y={n.y - 15} width="18" height="30" rx="4" fill={k === 'none' || k === 'idle' ? '#101512' : COLOR[k]} stroke={COLOR[k]} strokeWidth="2" strokeDasharray={k === 'none' ? '3 3' : undefined} />
                <text x={n.x} y={n.y + 30} textAnchor="middle" fontSize="12" fill="#a3ada5">{k === 'source' ? 'First phone' : k === 'got' ? `Relay ${at.get(n.id)!.hop}` : k === 'refused' ? 'Rejected' : k === 'none' ? 'No app' : ''}</text>
              </g>) })}
          </svg>
          <p className="mt-3 rounded-md bg-raised/60 px-3 py-2 text-[13px]"><span className="text-faint">Sample message: </span>{forged ? FORGED : SAMPLE}</p>
          <p role="status" className="mt-3 text-dim">{!started ? 'The first phone already has the message, saved while it was online. Press Run.' : !trusted ? 'The text was changed after signing, so the signature does not match. Each phone in range refuses it and does not pass it on.' : hop < last ? `Relay ${hop}: ${reached} of ${withApp} phones have it.` : reached === withApp ? `All ${withApp} phones with SafeSOS got it in ${last} relays.` : `${reached} of ${withApp} phones got it. The rest are out of range: there is no phone close enough to carry it across the gap.`}</p>
        </Panel>
        <Panel title="Try it" bodyClass="grid gap-4">
          <label className="grid gap-1.5 text-[13px]"><span className="flex justify-between text-dim">Radio range<span>{range < 95 ? 'Short' : range < 125 ? 'Medium' : 'Long'}</span></span><input type="range" min={70} max={150} step={5} value={range} onChange={(e) => setRange(+e.target.value)} /></label>
          <label className="grid gap-1.5 text-[13px]"><span className="flex justify-between text-dim">Phones without SafeSOS<span className="num">{without}</span></span><input type="range" min={0} max={NO_APP_ORDER.length} value={without} onChange={(e) => setWithout(+e.target.value)} /></label>
          <div className="flex items-center justify-between gap-3 text-[13px]"><span className="flex items-center gap-2"><ShieldX className="size-4 text-dim" aria-hidden />Someone changes the message</span><Switch checked={forged} onChange={setForged} label="Someone changes the message" /></div>
          <div className="flex gap-2"><Button look="solid" icon={Play} disabled={playing} className="flex-1" onClick={() => { setHop(0); setPlaying(true) }}>Run</Button><Button icon={RotateCcw} onClick={() => { setPlaying(false); setHop(0) }}>Reset</Button></div>
          <p className="text-xs text-faint">{proof ? 'The signature check is real cryptography, run in this tab with a throwaway key.' : 'This browser cannot run the signature check, so its result is assumed.'}</p>
        </Panel>
      </div>
      <Panel title="What works today and what would be needed">
        <ul className="grid gap-3">{([
          ['good', 'Works', 'Alerts reach signed-in devices over the internet while SafeSOS is open. They stay on the device and can be read without a connection until they expire.'],
          ['good', 'Works', 'Every official alert is signed by the server, and the device checks the signature. A copy relayed by a stranger could be checked the same way.'],
          ['warn', 'Simulated', 'Passing an alert from phone to phone, as drawn above.'],
          ['bad', 'Not possible in a web app', 'A web page cannot advertise over Bluetooth or listen in the background. It can only connect to one device that the person picks.'],
          ['neutral', 'Would be needed', 'Native Android and iOS apps using Bluetooth Low Energy or Wi-Fi peer-to-peer links, plus field tests for range, battery use and iPhone background limits.'],
          ['neutral', 'Different system', 'Reaching every phone in an area is done by cell broadcast, which the government and mobile operators run. SafeSOS is not connected to it.'],
        ] as const).map(([tone, tag, text]) => <li key={text} className="grid gap-1.5 sm:grid-cols-[190px_1fr]"><span><Tag tone={tone}>{tag}</Tag></span><span className="text-dim">{text}</span></li>)}</ul>
      </Panel>
    </div>
  )
}
export const MeshPage = () => <div className="mx-auto max-w-5xl pt-2"><PageHead over="Offline SOS mesh" title="If the network goes down." note="A demonstration of how nearby phones could pass on an official warning." /><MeshDemo /></div>
