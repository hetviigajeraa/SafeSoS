import '@maplibre/maplibre-gl-leaflet'
import L from 'leaflet'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

const STYLE = 'https://tiles.openfreemap.org/styles/dark'
let style: Promise<any> | null = null
const load = () => (style ??= fetch(STYLE).then((r) => { if (!r.ok) throw new Error('style'); return r.json() }).catch((e) => { style = null; throw e }))
void load().catch(() => {})                                                    // start early: the first map on screen waits less

/** OpenStreetMap vector tiles from OpenFreeMap, which needs no key. Over the risk surface only lines and labels are drawn. */
export function Basemap({ overlay }: { overlay: boolean }) {
  const map = useMap()
  useEffect(() => {
    let layer: L.Layer | null = null, gone = false
    if (!map.getPane('base')) { const p = map.createPane('base'); p.style.zIndex = '300'; p.style.pointerEvents = 'none' }
    // Attribution (OpenFreeMap, OpenMapTiles, OpenStreetMap) comes from the style's sources through the layer itself.
    load().then((s) => {
      if (gone) return
      const layers = overlay ? s.layers.filter((l: any) => l.type === 'symbol' || (l.type === 'line' && !/casing|dashline|pier/.test(l.id))).map((l: any) => (l.type === 'line' ? { ...l, paint: { ...l.paint, 'line-color': '#0d1512', 'line-opacity': 0.45 } } : { ...l, paint: { ...l.paint, 'text-color': '#f1f3ef', 'text-halo-color': 'rgba(13,21,18,0.75)', 'text-halo-width': 1.2 } })) : s.layers
      layer = (L as any).maplibreGL({ style: { ...s, layers }, pane: 'base', interactive: false }).addTo(map)
      const gl = (layer as any).getMaplibreMap()
      gl.once('idle', () => map.getContainer().classList.add('base-ready'))
      if (import.meta.env.DEV) gl.on('error', (e: any) => console.warn('basemap', e.error ?? e))
    }).catch(() => { map.getContainer().classList.add('base-ready') /* No basemap: markers, zones and the surface still show. */ })
    return () => { gone = true; layer?.remove() }
  }, [map, overlay])
  return null
}
