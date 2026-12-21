import { describe, expect, it } from 'vitest'
import { BroadcastInput, DISASTER_TYPES, floodMesh, STARTER_INSTRUCTIONS, type MeshNode } from '../../packages/shared/src/broadcast.ts'

const line = (n: number, gap = 10): MeshNode[] => Array.from({ length: n }, (_, id) => ({ id, x: id * gap, y: 0, app: true }))

describe('mesh simulation', () => {
  it('relays phone to phone and counts hops', () => {
    expect(floodMesh(line(4), { source: 0, range: 12, maxHops: 9 })).toEqual([{ from: 0, to: 1, hop: 1 }, { from: 1, to: 2, hop: 2 }, { from: 2, to: 3, hop: 3 }])
  })
  it('stops at the hop limit and at a gap wider than the range', () => {
    expect(floodMesh(line(6), { source: 0, range: 12, maxHops: 2 })).toHaveLength(2)
    expect(floodMesh(line(3, 50), { source: 0, range: 12, maxHops: 9 })).toHaveLength(0)
  })
  it('never passes through a phone without the app, and reaches nobody twice', () => {
    const nodes = line(4); nodes[1].app = false
    expect(floodMesh(nodes, { source: 0, range: 12, maxHops: 9 })).toHaveLength(0)
    const dense = floodMesh(line(8, 2), { source: 0, range: 100, maxHops: 9 })
    expect(new Set(dense.map((h) => h.to)).size).toBe(dense.length)
  })
  it('a phone that rejects a message does not pass it on', () => {
    expect(floodMesh(line(5), { source: 0, range: 12, maxHops: 9, accepts: () => false })).toEqual([{ from: 0, to: 1, hop: 1 }])
  })
})
describe('starter instructions', () => {
  it.each(DISASTER_TYPES)('%s passes the same checks as typed text', (t) => {
    expect(BroadcastInput.shape.instructions.safeParse(STARTER_INSTRUCTIONS[t]).success).toBe(true)
  })
})
