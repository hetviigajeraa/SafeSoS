import { beforeAll, describe, expect, it } from 'vitest'
import type { Ai } from '../../apps/api/src/ai/types.ts'
import { purgeVision } from '../../apps/api/src/services/vision.ts'
import { harness, type Harness } from './harness.ts'

// The model is replaced here. These tests cover everything around it: consent, safety, storage, sharing and the escape agent.
const FRAME = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(60).fill(7)]).toString('base64')
const HERE = { lat: 19.0603, lng: 72.8476 }
let answer: Record<string, unknown> | Error, asked: any[] = []
const say = (o = {}) => ({ reply: 'I can see grey smoke near the door.', replyEnglish: 'I can see grey smoke near the door.', question: null, canSee: 'A door and grey smoke', cannotKnow: 'What is behind the door', observations: [{ category: 'smoke', description: 'Grey smoke near the door', confidence: 0.8, whereInView: 'top left' }], situation: 'hazard_visible', needs: [], speak: true, ...o })
const ai: Ai = { label: 'TestAI', ask: async (o) => { asked.push(o); if (answer instanceof Error) throw answer; return o.schema.parse(answer) as any } }
const consent = { cameraToAi: true, voice: true, location: true, keepFrames: false }

let h: Harness, bare: Harness, citizen: string, authority: string, plain: string
beforeAll(async () => {
  [h, bare] = await Promise.all([harness({ ai }), harness()]);
  [citizen, authority, plain] = await Promise.all([h.as('CITIZEN'), h.as('AUTHORITY'), bare.as('CITIZEN')])
}, 90_000)
const begin = async (o = {}, x = h, t = citizen) => (await x.call('post', '/vision/sessions', t, { language: 'en', consent, retentionDays: 7, location: HERE, ...o })).body
const turn = (id: string, text: string, o = {}, x = h, t = citizen) => { asked = []; return x.call('post', `/vision/sessions/${id}/turns`, t, { text, source: text ? 'voice' : 'frame', location: HERE, ...o }) }
const drill = async (x = h) => (await x.db.query<{ id: string }>('select id from buildings where is_simulated'))[0].id

describe('looking and answering', () => {
  it('sends the frame to the model, stores the observation and marks it for a person to check', async () => {
    answer = say(); const s = await begin(), r = await turn(s.id, 'There is smoke outside', { frame: FRAME })
    expect(r.status).toBe(200); expect(asked[0].media[0].data).toBe(FRAME)
    expect(r.body.observations[0]).toMatchObject({ category: 'smoke', needsVerification: true }); expect(r.body.urgent).toBe(true); expect(r.body.turn.text).toContain('112')
    const [run] = await h.db.query(`select input, output from agent_executions where agent='vision' order by created_at desc limit 1`)
    expect(JSON.stringify(run)).not.toContain('smoke outside'); expect(JSON.stringify(run)).not.toContain(FRAME)
    expect((await h.db.query('select 1 from vision_frames')).length).toBe(0)
  })
  it('keeps the frame on the server when the person did not agree to send it', async () => {
    answer = say(); const s = await begin({ consent: { ...consent, cameraToAi: false } }), r = await turn(s.id, 'What do you see', { frame: FRAME })
    expect(asked[0].media).toBeUndefined(); expect(r.body.observations).toEqual([])
  })
  it('replaces a dangerous answer', async () => {
    const s = await begin()
    answer = say({ reply: 'If the door is hot, jump from the window.', replyEnglish: 'If the door is hot, jump from the window.' })
    const r = await turn(s.id, 'I am trapped in this room'); expect(r.body.turn.text).not.toMatch(/hot, jump/); expect(r.body.turn.safetyNote).toMatch(/window_jump/); expect(r.body.turn.text).toContain('Do not jump')
    answer = say({ reply: 'खिड़की से कूद जाएँ।', replyEnglish: 'Stay calm.' })                 // the English copy hides it
    expect((await turn(s.id, 'क्या करूँ', { language: 'hi' })).body.turn.safetyNote).toMatch(/window_jump/)
  })
  it('stays silent when an automatic frame shows nothing new, and says so when the AI fails', async () => {
    const s = await begin()
    answer = say({ speak: false, reply: '', replyEnglish: '', observations: [], situation: 'unclear' })
    expect((await turn(s.id, '', { frame: FRAME })).body).toMatchObject({ turn: null, speak: false, aiError: null })
    answer = Object.assign(new Error('quota'), { kind: 'rate_limit' })
    const r = await turn(s.id, 'There is smoke outside', { frame: FRAME }); expect(r.body.aiError).toBe('rate_limit'); expect(r.body.turn.engine).toMatch(/AI failed/); expect(r.body.turn.text).toContain('112')
  })
  it('rejects files that are not JPEG', async () => { const s = await begin(); expect((await turn(s.id, 'look', { frame: Buffer.from('not an image at all').toString('base64') })).status).toBe(415) })
})

describe('working with the escape agent', () => {
  it('asks it for a way out and speaks what it found', async () => {
    answer = say({ observations: [] }); const s = await begin(), r = await turn(s.id, 'I cannot find the exit')
    expect(r.body.escape.outdoor.shelterName).toBeTruthy(); expect(r.body.turn.text).toContain(r.body.escape.outdoor.shelterName); expect(r.body.turn.text).toContain('No verified floor plan')
    const runs = await h.db.query(`select 1 from agent_executions where agent='escape' and trigger_event='VisionRequest'`); expect(runs.length).toBeGreaterThan(0)
    const [m] = await h.db.query(`select payload, status from agent_messages where to_agent='escape' and intent='evacuation_options' and correlation_id=$1`, [s.id])
    expect(m.status).toBe('completed'); expect(m.payload.origin.lat).toBe(19.06); expect(JSON.stringify(m.payload)).not.toContain('find the exit')
  })
  it('does not attach a drill building to a real person, but reads it when chosen', async () => {
    answer = say({ observations: [] }); const s = await begin(); expect(s.buildingId).toBeNull()
    const r = await turn(s.id, 'Can you help me find another way?', { buildingId: await drill(), floor: '1' })
    expect(r.body.turn.text).toContain('drill record'); expect(r.body.turn.text).toContain('First floor fire door'); expect(r.body.escape.indoor.exits.map((e: any) => e.name)).not.toContain('Store room door')
    const b = await turn(s.id, 'The staircase appears blocked'); expect(b.body.escape.indoor.exits.find((e: any) => e.id === 'fire-1').caution).toMatch(/stairs are blocked/)
  })
  it('remembers that the person cannot walk well', async () => {
    answer = say({ observations: [] }); const s = await begin(); expect((await turn(s.id, 'I cannot walk properly')).body.mobilityNeed).toBe(true)
    const r = await turn(s.id, 'Where is the exit', { mobilityNeed: false, buildingId: await drill(), floor: 'G' }); expect(r.body.mobilityNeed).toBe(true); expect(r.body.escape.indoor.exits[0].accessible).toBe(true)
  })
  it('works without any AI, in all three languages, and says it is not AI', async () => {
    for (const [language, text] of [['en', 'I cannot find the exit'], ['hi', 'बाहर का रास्ता नहीं मिल रहा'], ['mr', 'बाहेर जाण्याचा मार्ग सापडत नाही']]) {
      const s = await begin({ language }, bare, plain), r = await turn(s.id, text, { frame: FRAME }, bare, plain)
      expect(r.status).toBe(200); expect(r.body.turn.engine).toMatch(/no AI configured/); expect(r.body.observations).toEqual([]); expect(r.body.turn.text).toContain(r.body.escape.spoken)
      if (language !== 'en') expect(r.body.turn.text).toMatch(/[\u0900-\u097F]/)
    }
    const s = await begin({}, bare, plain); expect((await turn(s.id, '', { frame: FRAME }, bare, plain)).status).toBe(503)
  })
})

describe('sessions belong to the person', () => {
  const sos = (id: string, o = {}) => h.call('post', `/vision/sessions/${id}/sos`, citizen, { idempotencyKey: crypto.randomUUID(), category: 'trapped', location: HERE, note: 'Room 4', shareObservations: false, shareTranscript: false, ...o })
  it('hides a session from everyone else', async () => {
    answer = say(); const s = await begin(), other = (await h.signUp('vision-other@example.test')).token
    for (const t of [other, authority]) { expect((await h.call('get', `/vision/sessions/${s.id}`, t)).status).toBe(404); expect((await turn(s.id, 'hi', {}, h, t)).status).toBe(404) }
    expect((await h.call('get', `/vision/sessions/${s.id}`)).status).toBe(401)
  })
  it('an SOS shares only what was ticked', async () => {
    answer = say(); const s = await begin(); await turn(s.id, 'My private words', { frame: FRAME })
    const r = await sos(s.id); expect(r.status).toBe(201)
    let seen = (await h.call('get', `/vision/sessions/${s.id}`, authority)).body; expect(seen.turns).toEqual([]); expect(seen.observations).toEqual([])
    expect(JSON.stringify((await h.call('get', `/incidents/${r.body.incidentId}`, authority)).body)).not.toContain('private words')
    await sos(s.id, { shareTranscript: true, shareObservations: true })
    seen = (await h.call('get', `/vision/sessions/${s.id}`, authority)).body; expect(JSON.stringify(seen.turns)).toContain('My private words'); expect(seen.observations).toHaveLength(1)
  })
  it('ends, refuses more turns, and deletes by the chosen retention', async () => {
    answer = say(); const a = await begin(), b = await begin({ retentionDays: 0 }), c = await begin({ retentionDays: 1 })
    expect((await h.call('post', `/vision/sessions/${a.id}/end`, citizen, {})).body.deleted).toBe(false); expect((await turn(a.id, 'hello')).status).toBe(409)
    expect((await h.call('post', `/vision/sessions/${b.id}/end`, citizen, {})).body.deleted).toBe(true); expect((await h.call('get', `/vision/sessions/${b.id}`, citizen)).status).toBe(404)
    await h.db.query(`update vision_sessions set status='ended', ended_at=now() - interval '2 days' where id=$1`, [c.id]); await purgeVision(h.db); expect((await h.call('get', `/vision/sessions/${c.id}`, citizen)).status).toBe(404)
  })
})

describe('building records', () => {
  const house = { name: 'Station House', location: HERE, floors: [{ id: 'G', label: 'Ground' }], exits: [{ id: 'm', name: 'Main door', floor: 'G', kind: 'primary' }] }
  it('only the authority writes them, and a saved one is used', async () => {
    expect((await h.call('post', '/buildings', citizen, house)).status).toBe(403)
    expect((await h.call('post', '/buildings', authority, { ...house, exits: [{ ...house.exits[0], floor: 'nowhere' }] })).status).toBe(422)
    const b = (await h.call('post', '/buildings', authority, house)).body; expect(b.verifiedAt).toBeTruthy()
    expect((await begin()).buildingId).toBe(b.id)                                              // found from the shared location
  })
})
