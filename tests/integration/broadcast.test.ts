import { webcrypto } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Broadcast, SyncReply } from '@safesos/shared/broadcast'
import { harness, type Harness } from './harness.ts'

let h: Harness, citizen: string, authority: string, responder: string, authorityId: string, citizenId: string
const HOME = { lat: 19.0603, lng: 72.8476 }, FAR = { lat: 19.25, lng: 72.86 }
const input = (o = {}) => ({ idempotencyKey: crypto.randomUUID(), disasterType: 'flood', severity: 'warning', areaName: 'Bandra East', center: HOME, radiusM: 2000, message: 'Water is rising quickly near the Mithi river.', instructions: ['Move to an upper floor.'], expiresAt: new Date(Date.now() + 3_600_000).toISOString(), ...o })
const prepare = async (o = {}, t = authority) => (await h.call('post', '/broadcasts', t, input(o))).body as Broadcast
const confirm = (a: Broadcast, t = authority, areaName = a.content.areaName) => h.call('post', `/broadcasts/${a.id}/confirm`, t, { areaName })
const send = async (o = {}) => (await confirm(await prepare(o))).body as Broadcast
const sync = async (t: string, body: object = {}) => (await h.call('post', '/broadcasts/sync', t, body)).body as SyncReply
const counts = async (id: string) => (await h.call('get', '/broadcasts', authority)).body.items.find((x: Broadcast) => x.id === id).counts
const receipt = (id: string, seen = false) => ({ receipts: [{ id, deliveredAt: new Date().toISOString(), seenAt: seen ? new Date().toISOString() : null }] })

beforeAll(async () => {
  h = await harness(); [citizen, authority, responder] = [await h.as('CITIZEN'), await h.as('AUTHORITY'), await h.as('RESPONDER')]
  ;[authorityId, citizenId] = await Promise.all(['authority', 'citizen'].map(async (r) => (await h.db.query(`select id from auth.users where email=$1`, [`demo.${r}@safesos.test`]))[0].id))
}, 60_000)
beforeEach(async () => { await h.db.query('delete from broadcast_alerts') })

describe('who may issue an official alert', () => {
  it('refuses citizens, responders and signed-out callers', async () => {
    for (const t of [citizen, responder]) for (const [m, p, b] of [['get', '/broadcasts'], ['post', '/broadcasts', input()], ['post', `/broadcasts/${crypto.randomUUID()}/confirm`, { areaName: 'x' }], ['post', `/broadcasts/${crypto.randomUUID()}/cancel`, { reason: 'because' }]] as const) expect((await h.call(m, p, t, b)).status, p).toBe(403)
    expect((await h.call('post', '/broadcasts', undefined, input())).status).toBe(401)
    expect((await h.call('post', '/broadcasts/sync', undefined, {})).status).toBe(401)
  })
  it('keeps an officer inside their own jurisdiction', async () => {
    expect((await h.call('post', '/broadcasts', authority, input({ center: { lat: 18.52, lng: 73.85 } }))).status).toBe(403)
    const { token, user } = await h.signUp('pune.officer@example.test')
    await h.db.query(`update user_roles set role='AUTHORITY', jurisdiction='Pune' where user_id=$1`, [user.id])
    const a = await prepare()
    expect((await confirm(a, token)).status).toBe(404)
    expect((await h.call('get', '/broadcasts', token)).body.items).toHaveLength(0)
  })
  it('gives nobody direct write access to the tables', async () => {
    const a = await send(); await sync(citizen)
    for (const uid of [citizenId, authorityId]) for (const w of [`update broadcast_alerts set status='cancelled'`, `insert into broadcast_recipients(alert_id,user_id,matched_by) values ('${a.id}','${uid}','home')`, 'delete from broadcast_recipients']) await expect(h.db.asUser(uid, (q) => q.query(w)), w).rejects.toThrow(/permission denied/)
    expect(await h.db.asUser(authorityId, (q) => q.query('select * from broadcast_recipients'))).toHaveLength(0)              // totals only, never who
    expect(await h.db.asUser(citizenId, (q) => q.query('select * from broadcast_recipients'))).toHaveLength(1)
  })
})

describe('checks before sending', () => {
  it('sends nothing until a person confirms by typing the area', async () => {
    const a = await prepare()
    expect(a).toMatchObject({ status: 'awaiting_confirmation', signed: false, wouldReach: 1 })
    expect((await sync(citizen)).alerts).toHaveLength(0)
    expect((await confirm(a, authority, 'Andheri')).status).toBe(422)
    expect((await sync(citizen)).alerts).toHaveLength(0)
    expect((await confirm(a, authority, 'bandra east')).body).toMatchObject({ status: 'active', signed: true })
    expect((await confirm(a)).status).toBe(409)
  })
  it.each([['a link', { message: 'Claim your relief money now at www.fake-relief.example' }], ['a bare domain', { instructions: ['Register at relief-fund.in today.'] }], ['a huge area', { radiusM: 90_000 }], ['no instructions', { instructions: [] }], ['a past expiry', { expiresAt: new Date(Date.now() - 1000).toISOString() }], ['a week-long expiry', { expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }]])('refuses %s', async (_n, o) => {
    expect((await h.call('post', '/broadcasts', authority, input(o))).status).toBe(422)
  })
  it('refuses a duplicate, but allows a stronger alert and a different kind', async () => {
    await send()
    expect((await confirm(await prepare())).body.error.code).toBe('DUPLICATE_ALERT')
    expect((await confirm(await prepare({ severity: 'emergency' }))).status).toBe(200)
    expect((await confirm(await prepare({ disasterType: 'fire' }))).status).toBe(200)
  })
  it('caps alerts per officer per hour', async () => {
    const kinds = ['flood', 'cyclone', 'earthquake', 'landslide', 'fire', 'tsunami', 'heatwave'], out: number[] = []
    for (const disasterType of kinds) out.push((await confirm(await prepare({ disasterType }))).status)
    expect(out).toEqual([200, 200, 200, 200, 200, 200, 429])
  })
  it('creates a queued alert once, however often the device retries', async () => {
    const body = input({ queuedOffline: true }), a = await h.call('post', '/broadcasts', authority, body), b = await h.call('post', '/broadcasts', authority, body)
    expect([a.status, b.status, b.body.id === a.body.id, b.body.queuedOffline]).toEqual([201, 200, true, true])
  })
  it('cannot send without a signing key', async () => {
    const a = await prepare(), signer = h.s.signer
    h.s.signer = null
    try { expect((await confirm(a)).status).toBe(503) } finally { h.s.signer = signer }
  })
  it('writes every step to the audit log', async () => {
    const a = await send(); await h.call('post', `/broadcasts/${a.id}/cancel`, authority, { reason: 'Water has gone down' })
    expect((await h.db.query('select action from audit_logs where entity_id=$1 order by id', [a.id])).map((r) => r.action)).toEqual(['broadcast.prepared', 'broadcast.sent', 'broadcast.cancelled'])
  })
})

describe('delivery status', () => {
  it('moves pending, sent, delivered, seen only on real evidence', async () => {
    const a = await send()
    expect(a.counts).toEqual({ matched: 1, pending: 1, sent: 0, delivered: 0, expired: 0, seen: 0 })
    expect((await sync(citizen, receipt(a.id))).confirmed).toEqual([])                                                       // a receipt for something never handed over
    expect(await counts(a.id)).toMatchObject({ pending: 0, sent: 1, delivered: 0 })
    expect((await sync(citizen, receipt(a.id))).confirmed).toEqual([a.id])
    expect(await counts(a.id)).toMatchObject({ sent: 0, delivered: 1, seen: 0 })
    await sync(citizen, receipt(a.id, true))
    expect(await counts(a.id)).toEqual({ matched: 1, pending: 0, sent: 0, delivered: 1, expired: 0, seen: 1 })
  })
  it('counts an alert that ended before any confirmation as expired, never as delivered', async () => {
    const a = await send()
    await h.db.query(`update broadcast_alerts set expires_at=now() - interval '1 second' where id=$1`, [a.id])
    expect((await sync(citizen)).alerts).toHaveLength(0)
    expect((await h.call('get', '/broadcasts', authority)).body.items[0]).toMatchObject({ status: 'expired', counts: { delivered: 0, pending: 0, expired: 1 } })
  })
  it('accepts a late receipt from a device that stored the alert and then lost its connection', async () => {
    const a = await send(); await sync(citizen)
    await h.db.query(`update broadcast_alerts set expires_at=now() - interval '1 second' where id=$1`, [a.id])
    await sync(citizen, receipt(a.id))
    expect(await counts(a.id)).toMatchObject({ delivered: 1, expired: 0 })
  })
  it('reaches only people in the area, and does not let one person confirm for another', async () => {
    const a = await send(), { token } = await h.signUp('elsewhere@example.test')
    expect((await sync(token, { location: FAR })).alerts).toHaveLength(0)
    expect((await sync(token, receipt(a.id))).confirmed).toEqual([])
    expect((await counts(a.id)).matched).toBe(1)
    expect((await sync(token, { location: HOME })).alerts).toHaveLength(1)                                                    // now standing in the area
    expect((await counts(a.id)).matched).toBe(2)
  })
  it('recalls a cancelled alert on devices that had it, and never delivers it to others', async () => {
    const a = await send(); await sync(citizen)
    await h.call('post', `/broadcasts/${a.id}/cancel`, authority, { reason: 'Issued by mistake' })
    expect((await sync(citizen)).alerts[0]).toMatchObject({ status: 'cancelled', cancelReason: 'Issued by mistake' })
    expect((await sync((await h.signUp('late@example.test')).token, { location: HOME })).alerts).toHaveLength(0)
  })
})

describe('signature', () => {
  it('verifies with the browser crypto API and fails if one character changes', async () => {
    await send({ message: 'पानी तेज़ी से बढ़ रहा है, ऊपर की मंज़िल पर जाएँ।' })
    const { alerts: [w], key } = await sync(citizen), { subtle } = webcrypto, enc = new TextEncoder()
    const k = await subtle.importKey('jwk', key!.jwk as any, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const check = (text: string) => subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, Buffer.from(w.signature, 'base64'), enc.encode(text))
    expect(await check(w.payload)).toBe(true)
    expect(await check(w.payload.replace('Bandra', 'Bandro'))).toBe(false)
    expect(key!.jwk).not.toHaveProperty('d')                                                                                 // the private part stays on the server
  })
})
