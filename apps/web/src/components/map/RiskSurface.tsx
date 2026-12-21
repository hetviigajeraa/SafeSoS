import type { HazardZone, RiskZone } from '@safesos/shared'
import L from 'leaflet'
import { useEffect, useRef } from 'react'
import { useMap } from 'react-leaflet'
import { blur, paint, terrariumMetres } from './surface.ts'

const TILE = 256, SCALE = 0.72
const tiles = new Map<string, Promise<Float32Array | null>>()

function loadTile(z: number, x: number, y: number): Promise<Float32Array | null> {
  const n = 2 ** z, key = `${z}/${((x % n) + n) % n}/${y}`
  if (y < 0 || y >= n) return Promise.resolve(null)
  let p = tiles.get(key)
  if (!p) {
    p = new Promise<Float32Array | null>((done) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onerror = () => { tiles.delete(key); done(null) }
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = c.height = TILE
        const g = c.getContext('2d', { willReadFrequently: true })
        if (!g) return done(null)
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, TILE, TILE).data, out = new Float32Array(TILE * TILE)
        for (let i = 0; i < out.length; i++) out[i] = terrariumMetres(d[i * 4], d[i * 4 + 1], d[i * 4 + 2])
        done(out)
      }
      img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`
    })
    tiles.set(key, p)
    if (tiles.size > 160) tiles.delete(tiles.keys().next().value!)
  }
  return p
}

async function elevationGrid(map: L.Map, bounds: L.LatLngBounds, w: number, h: number) {
  const z = Math.max(4, Math.min(13, Math.round(map.getZoom()) - 1)), nw = map.project(bounds.getNorthWest(), z), se = map.project(bounds.getSouthEast(), z)
  const jobs = new Map<string, Promise<Float32Array | null>>()
  for (let y = Math.floor(nw.y / TILE); y <= Math.floor(se.y / TILE); y++) for (let x = Math.floor(nw.x / TILE); x <= Math.floor(se.x / TILE); x++) jobs.set(`${x}/${y}`, loadTile(z, x, y))
  const got = new Map(await Promise.all([...jobs].map(async ([k, p]) => [k, await p] as const)))
  if (![...got.values()].some(Boolean)) return null
  const at = (px: number, py: number) => { const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE), t = got.get(`${tx}/${ty}`); return t ? t[(py - ty * TILE) * TILE + (px - tx * TILE)] : 0 }
  const out = new Float32Array(w * h), sx = (se.x - nw.x) / w, sy = (se.y - nw.y) / h
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = nw.x + x * sx, py = nw.y + y * sy, x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0
    out[y * w + x] = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  }
  return blur(out, w, h, Math.max(1.4, 1.1 / sx))          // smooths the 30 m steps in the source data
}

interface Props { zones?: RiskZone[]; hazards?: HazardZone[]; waterLevelM?: number; opacity?: number }
/** A visual estimate made in the browser from open terrain data and the zones the API returned. It is never used for routing or scoring. */
export function RiskSurface({ zones = [], hazards = [], waterLevelM, opacity = 0.86 }: Props) {
  const map = useMap(), latest = useRef({ zones, hazards, waterLevelM }), redraw = useRef<(moved: boolean) => void>(() => {})
  latest.current = { zones, hazards, waterLevelM }

  useEffect(() => {
    if (!map.getPane('surface')) { const p = map.createPane('surface'); p.style.zIndex = '250'; p.style.pointerEvents = 'none' }
    let layer: L.ImageOverlay | null = null, turn = 0, grid: { bounds: L.LatLngBounds; w: number; h: number; elevation: Float32Array } | null = null
    const run = async (moved: boolean) => {
      const me = ++turn
      if (moved || !grid) {
        const size = map.getSize()
        if (!size.x || !size.y) return
        const bounds = map.getBounds().pad(0.12), w = Math.round(size.x * 1.24 * SCALE), h = Math.round(size.y * 1.24 * SCALE), elevation = await elevationGrid(map, bounds, w, h)
        if (me !== turn) return
        if (!elevation) { layer?.remove(); layer = null; return }      // no terrain, no picture: the plain map stays
        grid = { bounds, w, h, elevation }
      }
      const { bounds, w, h, elevation } = grid, c = document.createElement('canvas'); c.width = w; c.height = h
      const g = c.getContext('2d', { willReadFrequently: true })
      if (!g) return
      const z = map.getZoom(), nw = map.project(bounds.getNorthWest(), z), se = map.project(bounds.getSouthEast(), z), kx = w / (se.x - nw.x), ky = h / (se.y - nw.y)
      const metre = (kx * 256 * 2 ** z) / (40_075_016 * Math.cos((bounds.getCenter().lat * Math.PI) / 180))
      const layerOf = (areas: { ring: number[][]; v: number }[], spreadM: number) => {
        g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighten'
        for (const a of areas) { const s = Math.round(Math.min(1, a.v) * 255); g.fillStyle = `rgb(${s},${s},${s})`; g.beginPath(); for (const [lng, lat] of a.ring) { const p = map.project([lat, lng], z); g.lineTo((p.x - nw.x) * kx, (p.y - nw.y) * ky) } g.fill() }
        const d = g.getImageData(0, 0, w, h).data, f = new Float32Array(w * h)
        for (let i = 0; i < f.length; i++) f[i] = d[i * 4] / 255
        return blur(f, w, h, Math.min(90, spreadM * metre))
      }
      const { zones: zs, hazards: hz, waterLevelM: water } = latest.current
      let exposure = new Float32Array(w * h)
      if (water === undefined) {
        const base = layerOf(zs.filter((x) => x.assessment).map((x) => ({ ring: x.geometry.coordinates[0], v: x.assessment!.score / 100 })), 260), active = layerOf(hz.map((x) => ({ ring: x.geometry.coordinates[0], v: 0.55 + x.severity * 0.12 })), 170)
        exposure = Float32Array.from(base, (b, i) => Math.max(b, active[i]))
      }
      g.globalCompositeOperation = 'source-over'
      g.putImageData(new ImageData(paint({ w, h, elevation, exposure, waterLevelM: water }), w, h), 0, 0)
      const url = c.toDataURL('image/jpeg', 0.86)
      if (me !== turn) return
      if (layer) { layer.setBounds(bounds); layer.setUrl(url) } else layer = L.imageOverlay(url, bounds, { pane: 'surface', className: 'surface-img', opacity, interactive: false, attribution: 'Terrain: Mapzen, SRTM' }).addTo(map)
    }
    redraw.current = (moved) => void run(moved)
    const moved = () => void run(true)
    map.on('moveend', moved); map.on('resize', moved)
    moved()
    return () => { turn = -1e9; map.off('moveend', moved); map.off('resize', moved); layer?.remove(); redraw.current = () => {} }
  }, [map, opacity])

  const signature = `${zones.map((z) => z.assessment?.score).join()}|${hazards.map((h) => h.id + h.severity).join()}|${waterLevelM}`
  const first = useRef(true)
  useEffect(() => { if (first.current) first.current = false; else redraw.current(false) }, [signature])
  return null
}
