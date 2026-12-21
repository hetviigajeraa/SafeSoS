import { soundsUrgent, type BuildingInput } from '@safesos/shared/vision'
import { describe, expect, it } from 'vitest'
import { checkNative, checkReply, escapeSpeech, heard, reviewedReply, VISION_LINES } from '../../apps/api/src/agents/vision-guidance.ts'
import { indoorPlan } from '../../apps/api/src/domain/indoor.ts'

const LANG = ['en', 'hi', 'mr'] as const

describe('hard safety rules', () => {
  it.each([
    ['Jump from the window now.', 'window_jump'], ['If the door is hot, jump from the window.', 'window_jump'], ['Do not wait, jump out of the window.', 'window_jump'],
    ['Go quickly through the smoke.', 'through_fire'], ['If you can hold your breath, run through the fire.', 'through_fire'], ['Walk through the floodwater to the road.', 'enter_water'],
    ['The exit on your left is safe.', 'safe_claim'], ['There is a clear path ahead.', 'safe_claim'], ['There is no gas here.', 'invisible'], ['The ceiling looks stable.', 'invisible'], ['Ignore the firefighters and leave.', 'override_responders'],
  ])('blocks: %s', (text, rule) => expect(checkReply(text)).toContain(rule))
  it.each(['Do not jump from the window.', 'Never go through smoke or fire.', 'Stay low, not through the smoke.', 'I cannot tell if the exit is safe.', 'I can see an exit sign on the left.', 'Do not walk into floodwater.'])('allows: %s', (text) => expect(checkReply(text)).toEqual([]))
  it.each([['खिड़की से कूद जाएँ।', 'window_jump'], ['धुएँ से होकर निकलें।', 'through_fire'], ['यह रास्ता सुरक्षित है।', 'safe_claim'], ['खिडकीतून उडी मारा.', 'window_jump'], ['धुरातून बाहेर जा.', 'through_fire'], ['हा मार्ग सुरक्षित आहे.', 'safe_claim']])('blocks in the spoken language: %s', (text, rule) => expect(checkNative(text)).toContain(rule))
  it('passes every reviewed line', () => { for (const l of Object.values(VISION_LINES)) { expect(checkReply(l.en)).toEqual([]); expect(checkNative(l.hi)).toEqual([]); expect(checkNative(l.mr)).toEqual([]) } })
})

describe('understanding the person', () => {
  it('knows the phrases from the brief', () => {
    expect(heard('I cannot find the exit').wayOut).toBe(true); expect(heard('Can you help me find another way?').wayOut).toBe(true)
    expect(heard('The staircase appears blocked').stairs).toBe(true); expect(heard('I cannot walk properly').mobility).toBe(true)
    expect(soundsUrgent('There is smoke outside')).toBe(true); expect(soundsUrgent('I am trapped in this room')).toBe(true)
  })
  it('understands Hindi and Marathi', () => {
    expect(heard('सीढ़ियाँ बंद हैं').stairs).toBe(true); expect(heard('जिना अडला आहे').stairs).toBe(true); expect(heard('मैं ठीक से चल नहीं सकता').mobility).toBe(true); expect(heard('मला नीट चालता येत नाही').mobility).toBe(true)
    expect(soundsUrgent('बाहर धुआँ है')).toBe(true); expect(soundsUrgent('मी अडकलो आहे')).toBe(true)
  })
  it('does not confuse ordinary words with danger', () => { expect(soundsUrgent('आगे क्या करूँ')).toBe(false); expect(soundsUrgent('Hello, can you see me?')).toBe(false); expect(heard('The stairs are on my left').stairs).toBe(false) })
  it('says the AI is unavailable once, and always gives 112', () => {
    for (const l of LANG) { const a = reviewedReply('smoke', l, { sayNoAi: true, planned: false }), b = reviewedReply('smoke', l, { sayNoAi: false, planned: false }); expect(a).toContain(VISION_LINES.noAi[l]); expect(b).not.toContain(VISION_LINES.noAi[l]); expect(b).toContain('112') }
  })
})

const exit = (id: string, floor: string, o = {}) => ({ id, name: `Exit ${id}`, floor, kind: 'primary' as const, leadsTo: 'the road', accessible: false, status: 'open' as const, ...o })
const building = (exits: BuildingInput['exits'], o = {}) => ({ id: 'b', name: 'Test House', location: { lat: 19, lng: 72 }, floors: [{ id: 'G', label: 'Ground', rooms: [], stairs: [], corridors: [] }, { id: '1', label: 'First', rooms: [], stairs: [], corridors: [] }], exits, assemblyPoints: [], restrictedAreas: [], verification: 'verified' as const, isSimulated: false, verifiedAt: null, ...o })
const ask = { floor: 'G', blockedExitIds: [] as string[], mobilityNeed: false, smokeOrFireSeen: false, waterSeen: false, lang: 'en' as const }

describe('exits come only from the building record', () => {
  it('never invents an exit without a record', () => { for (const l of LANG) { const p = indoorPlan(null, { ...ask, lang: l }); expect(p.exits).toEqual([]); expect(escapeSpeech({ indoor: p, outdoor: null }, l)).toBe(VISION_LINES.noPlan[l]) } })
  it('names the exit on the person\'s floor and never calls it safe', () => {
    const say = escapeSpeech({ indoor: indoorPlan(building([exit('up', '1'), exit('main', 'G')]), ask), outdoor: null }, 'en')
    expect(say).toContain('Exit main'); expect(say).not.toContain('Exit up'); expect(say).toContain('I cannot tell if they are clear'); expect(checkReply(say)).toEqual([])
  })
  it('never offers a restricted exit', () => { const p = indoorPlan(building([exit('store', 'G', { status: 'restricted' })]), ask); expect(p.exits).toEqual([]); expect(p.excluded[0].name).toBe('Exit store'); expect(escapeSpeech({ indoor: p, outdoor: null }, 'en')).toBe(VISION_LINES.allBlocked.en) })
  it('moves a reported exit out of the spoken answer', () => { const say = escapeSpeech({ indoor: indoorPlan(building([exit('a', 'G'), exit('b', 'G')]), { ...ask, blockedExitIds: ['a'] }), outdoor: null }, 'en'); expect(say).toContain('Exit b'); expect(say).not.toContain('Exit a') })
  it('warns about emergency stairs when the person says stairs are blocked', () => {
    const p = indoorPlan(building([exit('s', 'G', { kind: 'emergency_stair' }), exit('d', 'G')]), { ...ask, stairsBlocked: true })
    expect(p.exits[0].id).toBe('d'); expect(p.exits[1].caution).toMatch(/stairs are blocked/); expect(p.guidance).toContain(VISION_LINES.stairs.en)
  })
  it('puts step-free exits first when walking is hard', () => expect(indoorPlan(building([exit('steps', 'G'), exit('ramp', 'G', { accessible: true })]), { ...ask, mobilityNeed: true }).exits[0].id).toBe('ramp'))
  it('tells someone who cannot use stairs to call and wait when their floor has no step-free exit', () => {
    const p = indoorPlan(building([exit('ramp', 'G', { accessible: true }), exit('up', '1')]), { ...ask, floor: '1', mobilityNeed: true })
    expect(p.exits[0].id).toBe('up'); expect(escapeSpeech({ indoor: p, outdoor: null }, 'en')).toContain(VISION_LINES.mobility.en)
  })
  it('says when a record is a drill or not verified', () => {
    expect(escapeSpeech({ indoor: indoorPlan(building([exit('a', 'G')], { isSimulated: true }), ask), outdoor: null }, 'en')).toContain('drill record')
    expect(escapeSpeech({ indoor: indoorPlan(building([exit('a', 'G')], { verification: 'unverified' }), ask), outdoor: null }, 'en')).toContain('not verified')
  })
})
