import { alertCovers, areaName, CITIES, jurisdictionAt, nearestCity } from '@safesos/shared'
import { describe, expect, it } from 'vitest'

const at = (name: string) => CITIES.find((c) => c.name === name)!
describe('India-wide places', () => {
  it('has cities in all 28 states and 8 union territories, inside India', () => {
    expect(new Set(CITIES.map((c) => c.state)).size).toBe(36)
    expect(new Set(CITIES.map((c) => c.name)).size).toBe(CITIES.length)
    for (const c of CITIES) expect(c.lat > 6 && c.lat < 37 && c.lng > 68 && c.lng < 98, c.name).toBe(true)
  })
  it('names a report by its city, and says so when it is far from any', () => {
    expect(areaName(at('Chennai'))).toBe('Chennai')
    expect(areaName({ lat: 13.06, lng: 79.75 })).toBe('Near Chennai')
    expect(areaName({ lat: 0, lng: 60 })).toBe('Unmapped area')
    expect(nearestCity({ lat: 0, lng: 60 })).toBeNull()
  })
  it('gives each officer only their own city', () => {
    expect(jurisdictionAt({ lat: 19.06, lng: 72.84 })).toBe('Mumbai')
    expect(jurisdictionAt({ lat: 18.52, lng: 73.85 })).toBe('Pune')
    expect(jurisdictionAt({ lat: 13.06, lng: 79.75 })).toBe('Unassigned')
  })
  it('matches official warnings to the state, in English or its own language', () => {
    expect(alertCovers('Heavy rain over Kerala', at('Kochi'))).toBe(true)
    expect(alertCovers('கனமழை, தமிழ்நாடு', at('Chennai'))).toBe(true)
    expect(alertCovers('Heavy rain over Kerala', at('Mumbai'))).toBe(false)
    expect(alertCovers('Goalpara, Assam', at('Panaji'))).toBe(false)          // "Goa" inside another word
  })
})
