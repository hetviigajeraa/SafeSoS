import { motion } from 'motion/react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { cx } from '../../lib/format.ts'

const EASE = [0.2, 0.75, 0.2, 1] as const

/** Thin ring with a dashed needle, after the reference dials. `value` is 0 to 1, or null when there is no data. */
export function Dial({ value, color, label, children }: { value: number | null; color: string; label: string; children?: ReactNode }) {
  const v = value === null ? 0 : Math.max(0, Math.min(1, value)), r = 52, len = 2 * Math.PI * r
  return (
    <figure className="grid justify-items-center gap-2.5" aria-label={`${label}: ${value === null ? 'no data' : `${Math.round(v * 100)} out of 100`}`}>
      <div className="relative">
        <svg viewBox="0 0 124 124" className="size-[112px]" aria-hidden>
          <circle cx="62" cy="62" r={r} fill="none" stroke={color} strokeOpacity="0.16" strokeWidth="3" />
          <motion.circle cx="62" cy="62" r={r} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" transform="rotate(-90 62 62)" strokeDasharray={len} initial={{ strokeDashoffset: len }} animate={{ strokeDashoffset: len * (1 - v) }} transition={{ duration: 1.1, ease: EASE }} opacity={v ? 1 : 0} />
          <motion.line x1="62" y1="62" x2="62" y2="4" stroke="#f1f3ef" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" style={{ transformOrigin: '62px 62px' }} initial={{ rotate: 0 }} animate={{ rotate: v * 360 }} transition={{ duration: 1.1, ease: EASE }} />
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
      </div>
      <figcaption className="text-[13px] text-dim">{label}</figcaption>
    </figure>
  )
}

/** Hourly bars. Colour marks hours that include urgent reports; every bar has a hover and focus readout. */
export function HourBars({ data, height = 58 }: { data: { at: string; n: number; urgent: number }[]; height?: number }) {
  const [on, setOn] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.n)), h = on === null ? null : data[on]
  const hour = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }} role="img" aria-label={`Reports per hour, last ${data.length} hours: ${data.map((d) => d.n).join(', ')}`} onPointerLeave={() => setOn(null)}>
        {data.map((d, i) => (
          <div key={d.at} className="flex h-full flex-1 items-end" onPointerEnter={() => setOn(i)}>
            <motion.div className="w-full rounded-t-[3px] rounded-b-[1px]" initial={{ height: 3 }} animate={{ height: d.n ? Math.max(8, (d.n / max) * height) : 3 }} transition={{ delay: i * 0.025, duration: 0.5, ease: EASE }}
              style={{ background: !d.n ? 'rgb(230 240 230 / 0.14)' : d.urgent / d.n > 0.5 ? 'var(--color-critical)' : d.urgent ? 'var(--color-high)' : '#5d6b61', opacity: on === null || on === i ? 1 : 0.5 }} />
          </div>
        ))}
      </div>
      <div className="num mt-1.5 flex justify-between text-[11px] text-faint">{h ? <><span className="text-ink">{hour(h.at)}</span><span className="text-ink">{h.n} report{h.n === 1 ? '' : 's'}, {h.urgent} urgent</span></> : <><span>{data.length} h ago</span><span>Now</span></>}</div>
    </div>
  )
}

/** Report intensity with two draggable markers, like the reference. The markers count the reports between them. */
export function Pulse({ data, minutesPer }: { data: { i: number; n: number }[]; minutesPer: number }) {
  const [range, setRange] = useState<[number, number]>([0, data.length - 1])
  const box = useRef<HTMLDivElement>(null), max = Math.max(1, ...data.map((d) => d.n)), last = data.length - 1
  const total = data.slice(range[0], range[1] + 1).reduce((n, d) => n + d.n, 0)
  const set = (k: 0 | 1, v: number) => setRange(([a, b]) => (k === 0 ? [Math.max(0, Math.min(v, b - 1)), b] : [a, Math.min(last, Math.max(v, a + 1))]))
  const label = (i: number) => { const m = (last - i) * minutesPer; return m === 0 ? 'now' : m < 60 ? `${m} min` : `${+(m / 60).toFixed(1)} h` }
  return (
    <div>
      <div ref={box} className="relative h-14 touch-none select-none">
        <div className="absolute inset-x-0 bottom-0 flex h-10 items-end gap-[2px]" aria-hidden>
          {data.map((d, i) => <motion.div key={d.i} className="flex-1 rounded-t-[1px]" initial={{ height: 2 }} animate={{ height: d.n ? 6 + (d.n / max) * 34 : 3 }} transition={{ delay: i * 0.008, duration: 0.5, ease: EASE }} style={{ background: i >= range[0] && i <= range[1] ? (d.n ? 'var(--color-high)' : 'rgb(240 120 72 / 0.4)') : 'rgb(230 240 230 / 0.13)' }} />)}
        </div>
        {([0, 1] as const).map((k) => (
          <div key={k} role="slider" tabIndex={0} aria-label={k === 0 ? 'Start of range' : 'End of range'} aria-valuemin={0} aria-valuemax={last} aria-valuenow={range[k]} aria-valuetext={`${label(range[k])}${range[k] === last ? '' : ' ago'}`}
            className="absolute inset-y-0 w-5 -translate-x-1/2 cursor-ew-resize rounded-sm" style={{ left: `${(range[k] / last) * 100}%` }}
            onKeyDown={(e) => { const s = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (s) { e.preventDefault(); set(k, range[k] + s) } }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => { if (!e.currentTarget.hasPointerCapture(e.pointerId) || !box.current) return; const r = box.current.getBoundingClientRect(); set(k, Math.round(((e.clientX - r.left) / r.width) * last)) }}>
            <span className="absolute inset-y-0 left-1/2 w-px bg-ink/70" /><span className="absolute top-0 left-1/2 size-1.5 -translate-x-1/2 rotate-45 bg-ink" />
          </div>
        ))}
      </div>
      <div className="num mt-1.5 flex justify-between text-[11px] text-faint"><span>{label(range[0])}{range[0] === last ? '' : ' ago'}</span><span className="text-ink">{total} report{total === 1 ? '' : 's'}</span><span>{label(range[1])}</span></div>
    </div>
  )
}

/** Dot field from the reference. Each place is drawn at its real position; dots grow and colour with open reports nearby. */
export interface DotPlace { name: string; lat: number; lng: number; score: number | null; reports: number }
export function DotField({ places, points, color }: { places: DotPlace[]; points: { lat: number; lng: number; weight: number }[]; color: (s: number | null) => string }) {
  const [on, setOn] = useState<string | null>(null), id = useId()
  if (!places.length) return null
  const lats = places.map((p) => p.lat), lngs = places.map((p) => p.lng), pad = 0.008
  const [n, s, w, e] = [Math.max(...lats) + pad, Math.min(...lats) - pad, Math.min(...lngs) - pad, Math.max(...lngs) + pad]
  const W = 460, H = 190, step = 12, X = (l: number) => ((l - w) / (e - w)) * W, Y = (l: number) => ((n - l) / (n - s)) * H
  const dots: { x: number; y: number; c: string; r: number; o: number }[] = []
  for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
    const near = places.map((p) => ({ p, d: Math.hypot(X(p.lng) - x, Y(p.lat) - y) })).sort((a, b) => a.d - b.d)[0]
    if (near.d > 62) continue
    const heat = Math.min(1, points.reduce((t, p) => t + p.weight * Math.exp(-((X(p.lng) - x) ** 2 + (Y(p.lat) - y) ** 2) / 900), 0))
    dots.push({ x, y, c: heat > 0.65 ? '#e65c55' : heat > 0.25 ? '#f07848' : color(near.p.score), r: 1.3 + heat * 1.9, o: 0.28 + 0.6 * Math.max(heat, 1 - near.d / 62) })
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="group" aria-labelledby={id}>
      <title id={id}>Areas by risk and open reports</title>
      {dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={d.c} opacity={d.o} style={{ transition: 'r 0.6s, fill 0.6s, opacity 0.6s' }} />)}
      {places.map((p) => {
        const active = on === p.name, x = X(p.lng), y = Y(p.lat)
        return (
          <g key={p.name} tabIndex={0} role="img" aria-label={`${p.name}: risk ${p.score ?? 'not assessed'}, ${p.reports} open reports`} onPointerEnter={() => setOn(p.name)} onPointerLeave={() => setOn(null)} onFocus={() => setOn(p.name)} onBlur={() => setOn(null)} className="outline-none">
            <circle cx={x} cy={y} r="20" fill="transparent" /><circle cx={x} cy={y} r={active ? 12 : 9} fill={color(p.score)} opacity="0.25" style={{ transition: 'r 0.2s' }} /><circle cx={x} cy={y} r="5" fill={color(p.score)} stroke="#101512" strokeWidth="1.5" />
            {(active || (!on && p.reports > 0)) && <g transform={`translate(${Math.min(Math.max(x, 66), W - 66)} ${y > H - 40 ? y - 28 : y + 24})`} pointerEvents="none"><rect x="-64" y="-11" width="128" height="20" rx="5" fill="#101512" stroke="rgb(230 240 230 / 0.2)" /><text textAnchor="middle" y="3.5" fontSize="10.5" fill="#f1f3ef">{p.name.replace('Bandra Kurla Complex', 'BKC')} · {p.score ?? '-'} · {p.reports} open</text></g>}
          </g>
        )
      })}
    </svg>
  )
}

/** Horizontal magnitudes in a single hue, each directly labelled. */
export function Rows({ data, color = '#83b9a0', format = String }: { data: { label: string; value: number; color?: string; note?: string }[]; color?: string; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value))
  return (
    <ul className="grid gap-2.5">
      {data.map((d, i) => (
        <li key={d.label} title={d.note} className={cx('grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1')}><span className="truncate text-[13px] text-dim">{d.label}</span><span className="num text-[13px]">{format(d.value)}</span>
          <div className="col-span-2 h-1.5 rounded-full bg-ink/8"><motion.div className="h-full rounded-full" style={{ background: d.color ?? color }} initial={{ width: 0 }} animate={{ width: `${(d.value / max) * 100}%` }} transition={{ delay: i * 0.04, duration: 0.6, ease: EASE }} /></div></li>
      ))}
    </ul>
  )
}
