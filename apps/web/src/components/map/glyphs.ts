import type { Category } from '@safesos/shared'

/** Marker glyphs as plain path data, because Leaflet icons are HTML strings. Only these constants ever reach that HTML. */
const G = {
  flood: '<path d="M3 8c1.5 1.4 3 1.4 4.5 0s3-1.4 4.5 0 3 1.4 4.5 0 3-1.4 4.5 0M3 13c1.5 1.4 3 1.4 4.5 0s3-1.4 4.5 0 3 1.4 4.5 0 3-1.4 4.5 0M3 18c1.5 1.4 3 1.4 4.5 0s3-1.4 4.5 0 3 1.4 4.5 0 3-1.4 4.5 0"/>',
  trapped: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-4 3-6.5 7-6.5s7 2.500 7 6.500"/>', medical: '<path d="M12 5v14M5 12h14"/>',
  fire: '<path d="M12 3c.5 3.500 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2 1-3.500 2-4.500.3 1.500 1 2.300 2 2.500C10 9 10.500 5.500 12 3z" fill="currentColor"/>',
  collapse: '<path d="M4 20V9l5-4v15M9 20h11l-3-6 2-3-6-2"/>', landslide: '<path d="M3 19 10 6l4 7 2-3 5 9z"/>', electrical: '<path d="M13 3 5 14h6l-1 7 8-11h-6z" fill="currentColor"/>',
  road_blocked: '<circle cx="12" cy="12" r="8"/><path d="m6.500 6.500 11 11"/>', other: '<path d="M12 5v8M12 18v.5"/>',
  shelter: '<path d="M4 11 12 4l8 7v9h-5v-5H9v5H4z"/>', boat: '<path d="M3 14h18l-2.500 5h-13zM12 4v10M12 5l5 6h-5"/>', ground: '<circle cx="12" cy="8" r="3.500"/><path d="M5 20c0-4 3-6 7-6s7 2 7 6"/>', truck: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="18" r="1.500"/><circle cx="17" cy="18" r="1.500"/>',
  group: '<circle cx="9" cy="9" r="3"/><path d="M3 19c0-3.500 2.500-5.500 6-5.500s6 2 6 5.500"/><circle cx="17" cy="8" r="2.300"/><path d="M17 13c2.500 0 4.500 1.500 4.500 4.500"/>',
}
export type Glyph = keyof typeof G
export const svg = (g: Glyph) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${G[g]}</svg>`
export const categoryGlyph = (c: Category): Glyph => c
export const teamGlyph = (kind: string | null): Glyph => (kind === 'boat' ? 'boat' : kind === 'fire' ? 'truck' : kind === 'medical' ? 'medical' : 'ground')
