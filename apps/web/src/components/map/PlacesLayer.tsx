import L from 'leaflet'
import { useEffect } from 'react'
import { useMap } from 'react-leaflet'
import { PLACE_LOOK, placeIndex, placesIn } from '../../features/shelters/places.ts'

const DOTS_FROM = 11
/** Real hospitals, police and fire stations: counts when zoomed out over India, single dots when zoomed in to a city. */
export function PlacesLayer() {
  const map = useMap()
  useEffect(() => {
    const group = L.layerGroup().addTo(map)
    let turn = 0
    const draw = async () => {
      const mine = ++turn, z = map.getZoom(), b = map.getBounds().pad(0.1)
      try {
        const index = await placeIndex()
        if (z >= DOTS_FROM) {
          const list = await placesIn({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() })
          if (mine !== turn) return
          group.clearLayers()
          for (const p of list) {
            const k = PLACE_LOOK[p.kind], tip = document.createElement('span')
            tip.append(p.name, document.createElement('br'), `${k.word}. Real place, OpenStreetMap, ${index.asOf}`)
            L.circleMarker([p.lat, p.lng], { radius: p.kind === 'hospital' ? 3.5 : 5, color: '#0b100d', weight: 1.5, fillColor: k.color, fillOpacity: 0.95 }).bindTooltip(tip, { className: 'tip', direction: 'top', offset: [0, -5] }).addTo(group)
          }
          return
        }
        if (mine !== turn) return
        group.clearLayers()
        const size = z < 6 ? 3 : z < 8 ? 2 : 1, sum = new Map<string, { n: number; lat: number; lng: number }>()
        for (const [key, c] of Object.entries(index.cells)) {
          const [y, x] = key.split('_').map(Number), k = `${Math.floor(y / size)}_${Math.floor(x / size)}`, s = sum.get(k) ?? { n: 0, lat: 0, lng: 0 }
          sum.set(k, { n: s.n + c.n, lat: s.lat + c.lat * c.n, lng: s.lng + c.lng * c.n })
        }
        for (const s of sum.values()) {
          const d = Math.round(24 + Math.min(20, Math.sqrt(s.n)))
          L.marker([s.lat / s.n, s.lng / s.n], { zIndexOffset: -500, icon: L.divIcon({ className: '', iconSize: [d, d], html: `<div style="display:grid;place-items:center;width:${d}px;height:${d}px;border-radius:50%;background:rgb(242 245 243 / .9);color:#0b100d;font:600 11px/1 inherit;border:1.5px solid #0b100d">${s.n}</div>` }) })
            .bindTooltip(`${s.n} real hospitals, police and fire stations. Click to zoom in.`, { className: 'tip', direction: 'top', offset: [0, -d / 2] }).on('click', () => map.flyTo([s.lat / s.n, s.lng / s.n], z < 8 ? 8 : DOTS_FROM)).addTo(group)
        }
      } catch { if (mine === turn) group.clearLayers() }       // The map still works without this layer.
    }
    const run = () => void draw()
    map.on('moveend', run); run()
    return () => { turn = -1; map.off('moveend', run); group.remove() }
  }, [map])
  return null
}
