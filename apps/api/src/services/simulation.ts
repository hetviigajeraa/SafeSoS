import { randomUUID } from 'node:crypto'
import type { SimEvent } from '@safesos/shared'
import { SosInput } from '@safesos/shared'
import type { Db } from '../db/client.ts'
import { HttpError } from '../utils/http.ts'
import type { Actor } from './approvals.ts'
import { moveResponder } from './approvals.ts'
import { audit, liveSimulation, point, type Services } from './context.ts'
import { submitSos } from './incidents.ts'

/** Smooth closed outline around a centre. Deterministic, so the demo looks the same every time. */
export function outline(lat: number, lng: number, rx: number, ry: number, seed: number, n = 40) {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    const w = 1 + 0.13 * Math.sin(2 * a + seed) + 0.09 * Math.sin(3 * a + seed * 2.1) + 0.05 * Math.sin(5 * a + seed * 0.7)
    return [+(lng + (Math.cos(a) * rx * w) / 105_200).toFixed(6), +(lat + (Math.sin(a) * ry * w) / 111_000).toFixed(6)]
  })
  return JSON.stringify({ type: 'Polygon', coordinates: [[...pts, pts[0]]] })
}

const ZONES: [string, number, number, number, number, number, number, number][] = [ // name, lat, lng, rx, ry, seed, scenario population, road links
  ['Bandra West', 19.0585, 72.8302, 620, 980, 1, 60000, 5], ['Bandra East', 19.0600, 72.8462, 640, 780, 2, 55000, 3], ['Bandra Kurla Complex', 19.0655, 72.8640, 850, 620, 3, 25000, 4],
  ['Khar West', 19.0725, 72.8335, 640, 560, 4, 40000, 5], ['Mahim', 19.0402, 72.8425, 560, 620, 5, 45000, 4], ['Dharavi', 19.0425, 72.8545, 620, 560, 6, 90000, 2],
]
const SHELTERS: [string, number, number, string, number, number, string[]][] = [
  ['Demo Shelter Linking Road', 19.0632, 72.8352, 'Linking Road side, Bandra West', 320, 210, ['Step-free entrance', 'Accessible toilet']], ['Demo Shelter Khar', 19.0712, 72.8368, 'Khar West', 180, 95, ['Step-free entrance']],
  ['Demo Shelter BKC', 19.0672, 72.8655, 'Bandra Kurla Complex', 600, 480, ['Step-free entrance', 'Accessible toilet', 'Medical room']], ['Demo Shelter Mahim', 19.0418, 72.8412, 'Mahim', 240, 130, ['Medical room']], ['Demo Shelter Santacruz East', 19.0790, 72.8480, 'Santacruz East', 260, 200, ['Step-free entrance']],
]
const TEAMS: [string, string, string][] = [['Alpha Boat Unit', 'boat', 'Mahim Causeway'], ['Bravo Medical', 'medical', 'Khar West'], ['Delta Fire and Rescue', 'fire', 'Bandra West'], ['Echo Ground Crew', 'ground', 'BKC']]
const CREW: [string, string, string, number, number][] = [
  ['Demo Responder A1', 'Boat rescuer', 'Alpha Boat Unit', 19.0478, 72.8408], ['Demo Responder A2', 'Boat rescuer', 'Alpha Boat Unit', 19.0510, 72.8392], ['Demo Responder B1', 'Paramedic', 'Bravo Medical', 19.0698, 72.8352], ['Demo Responder B2', 'Paramedic', 'Bravo Medical', 19.0645, 72.8310],
  ['Demo Responder D1', 'Firefighter', 'Delta Fire and Rescue', 19.0562, 72.8338], ['Demo Responder D2', 'Firefighter', 'Delta Fire and Rescue', 19.0540, 72.8322], ['Demo Responder E1', 'Field officer', 'Echo Ground Crew', 19.0660, 72.8620], ['Demo Responder E2', 'Field officer', 'Echo Ground Crew', 19.0630, 72.8590],
]

/** Demo places and crews. All of it is marked simulated and labelled "Demo". */
export async function seedDemoPlaces(db: Db) {
  if ((await db.query('select 1 from geographic_risk_zones limit 1')).length) return
  await db.tx(async (q) => {
    for (const [name, lat, lng, rx, ry, seed, pop, links] of ZONES) await q.query(`insert into geographic_risk_zones(name, area, population, population_source, road_links, is_simulated) values ($1, st_geomfromgeojson($2)::geography, $3, 'Scenario value, not census data', $4, true)`, [name, outline(lat, lng, rx, ry, seed), pop, links])
    for (const [name, lat, lng, addr, cap, avail, acc] of SHELTERS) {
      const [{ id }] = await q.query(`insert into shelters(name, location, address, capacity, available, accessibility, verification, is_simulated) values ($1, ${point(2, 3)}, $4, $5, $6, $7::text[], 'demo', true) returning id`, [name, lng, lat, addr, cap, avail, acc])
      await q.query('insert into shelter_capacity(shelter_id, available) values ($1,$2)', [id, avail])
    }
    for (const t of TEAMS) await q.query('insert into response_teams(name, kind, base_name, is_simulated) values ($1,$2,$3,true)', t)
    for (const [name, role, team, lat, lng] of CREW) {
      const [{ id }] = await q.query('insert into responders(name, role, team_id, is_simulated) select $1,$2,id,true from response_teams where name=$3 returning id', [name, role, team])
      await q.query(`insert into responder_locations(responder_id, location) values ($1, ${point(2, 3)})`, [id, lng, lat])
    }
  })
}

/** One pretend building for drills, so indoor exits can be practised. Marked simulated and unverified everywhere it appears. */
export async function seedDemoBuilding(db: Db) {
  if ((await db.query('select 1 from buildings where is_simulated limit 1')).length) return
  const stairs = [{ id: 'stair-a', name: 'Stair A', accessible: false, servesFloors: ['G', '1', '2'] }, { id: 'stair-b', name: 'Stair B', accessible: false, servesFloors: ['G', '1', '2'] }]
  const floors = [['G', 'Ground floor'], ['1', 'First floor'], ['2', 'Second floor']].map(([id, label]) => ({ id, label, rooms: [], stairs, corridors: [{ id: `c${id}`, name: 'Main corridor' }] }))
  const exits = [
    { id: 'main', name: 'Main entrance', floor: 'G', kind: 'primary', leadsTo: 'the front road', accessible: true, status: 'open' },
    { id: 'rear', name: 'Rear gate', floor: 'G', kind: 'secondary', leadsTo: 'the back lane', accessible: true, status: 'open' },
    { id: 'store', name: 'Store room door', floor: 'G', kind: 'secondary', leadsTo: '', accessible: false, status: 'restricted' },
    { id: 'fire-1', name: 'First floor fire door', floor: '1', kind: 'emergency_stair', leadsTo: 'Stair B', accessible: false, status: 'open' },
    { id: 'fire-2', name: 'Second floor fire door', floor: '2', kind: 'emergency_stair', leadsTo: 'Stair B', accessible: false, status: 'open' },
  ]
  await db.query(`insert into buildings(name, address, location, floors, exits, assembly_points, restricted_areas, accessibility, verification, is_simulated)
    values ('Demo Building, Bandra East', 'Pretend building for drills', ${point(1, 2)}, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, 'Ground floor exits are step-free. Upper floors have stairs only.', 'unverified', true)`,
    [72.8476, 19.0603, JSON.stringify(floors), JSON.stringify(exits), JSON.stringify([{ id: 'yard', name: 'Front yard', note: null }]), JSON.stringify([{ id: 'plant', floor: 'G', name: 'Electrical room', reason: 'High voltage' }])])
}

type Scene = [category: string, description: string, lat: number, lng: number, people: number, medical: boolean]
const FLOOD_REPORTS: Scene[] = [
  ['flood', 'Water entering ground floor homes, road is under water', 19.0607, 72.8474, 3, false], ['flood', 'Road under water, water entering shops and homes', 19.0612, 72.8480, 2, false],
  ['trapped', 'Family stuck on first floor, water still rising in the lane', 19.0601, 72.8481, 4, false], ['electrical', 'Electric pole sparking near flooded lane', 19.0615, 72.8469, 1, false], ['road_blocked', 'Two stalled buses are blocking the flooded road', 19.0596, 72.8470, 1, false],
]
const report = (s: Services, [category, description, lat, lng, people, medical]: Scene) =>
  submitSos(s, SosInput.parse({ idempotencyKey: randomUUID(), category, description, location: { lat, lng }, peopleCount: people, medicalNeed: medical }), { userId: null, source: 'simulation', role: 'SIMULATION' })

async function addHazard(s: Services, actor: Actor, n: number) {
  const spots: [string, number, number, number, number, number][] = [['Simulated flood, Bandra East', 19.0600, 72.8470, 620, 520, 3], ['Simulated flood, Dharavi edge', 19.0455, 72.8530, 480, 360, 2], ['Simulated flood, Khar subway', 19.0702, 72.8398, 300, 260, 2]]
  const [name, lat, lng, rx, ry, sev] = spots[n % spots.length]
  const [{ id }] = await s.db.query<{ id: string }>(`insert into hazard_zones(kind, name, severity, area, verification, source, is_simulated, created_by) values ('flood',$1,$2,st_geomfromgeojson($3)::geography,'simulated','Simulation: Bandra flash flood',true,$4) returning id`, [name, sev, outline(lat, lng, rx, ry, 9 + n), actor.id])
  await s.db.query(`insert into hazard_observations(hazard_zone_id, metric, value, unit, source, is_simulated) values ($1,'rain_rate',$2,'mm/h','Simulated rain gauge',true),($1,'water_depth',$3,'m','Simulated depth sensor',true)`, [id, 42 + 9 * n, 0.6 + 0.2 * n])
  await s.bus.emit('hazard.updated', { to: 'all' }, { id })
  s.bus.publish('HazardChanged', { hazardZoneId: id, active: true })
}

export async function startSimulation(s: Services, actor: Actor) {
  const live = await liveSimulation(s.db)
  if (live?.status === 'running') throw new HttpError(409, 'ALREADY_RUNNING', 'The simulation is already running.')
  if (live) await s.db.query(`update simulation_runs set status='running' where id=$1`, [live.id])
  else {
    await clear(s)
    await s.db.query(`insert into simulation_runs(scenario, status, started_by) values ('Flash flood in Bandra, Mumbai','running',$1)`, [actor.id])
    await addHazard(s, actor, 0)
  }
  await audit(s.db, actor, live ? 'simulation.resumed' : 'simulation.started', 'simulation', null)
  await s.bus.emit('simulation.updated', { to: 'all' }, { status: 'running' })
}
export async function pauseSimulation(s: Services, actor: Actor) {
  const r = await s.db.query(`update simulation_runs set status='paused' where status='running' returning id`)
  if (!r.length) throw new HttpError(409, 'NOT_RUNNING', 'There is no running simulation to pause.')
  await audit(s.db, actor, 'simulation.paused', 'simulation', r[0].id)
  await s.bus.emit('simulation.updated', { to: 'all' }, { status: 'paused' })
}
/** Removes simulated records only. Real incidents, approvals and the audit log are never touched. */
async function clear(s: Services) {
  await s.db.tx(async (q) => {
    await q.query(`update responders set availability='available' where id in (select responder_id from responder_assignments a join incidents i on i.id=a.incident_id where i.is_simulated and a.status in ('confirmed','en_route','on_site'))`)
    for (const t of ['notifications', 'approval_requests', 'advisory_records', 'incidents', 'incident_clusters', 'hazard_observations', 'hazard_zones', 'weather_observations', 'risk_assessments', 'evacuation_routes']) await q.query(`delete from ${t} where is_simulated`)
    await q.query(`delete from responders where is_simulated and name like 'Demo Responder X%'`)
    for (const [name, , , , , avail] of SHELTERS) await q.query(`update shelters set available=$2, status='open', updated_at=now() where name=$1 and is_simulated`, [name, avail])
    for (const [name, , , lat, lng] of CREW) await q.query(`insert into responder_locations(responder_id, location) select id, ${point(2, 3)} from responders where name=$1 and is_simulated`, [name, lng, lat])
    await q.query(`update simulation_runs set status='ended', ended_at=now() where status in ('running','paused')`)
  })
}
export async function resetSimulation(s: Services, actor: Actor) {
  await s.bus.idle()
  await clear(s)
  await audit(s.db, actor, 'simulation.reset', 'simulation', null)
  await s.bus.emit('simulation.updated', { to: 'all' }, { status: 'ended' })
}

export async function simulationEvent(s: Services, type: SimEvent, actor: Actor) {
  const live = await liveSimulation(s.db)
  if (live?.status !== 'running') throw new HttpError(409, 'NOT_RUNNING', live ? 'The simulation is paused. Resume it first.' : 'Start the simulation first.')
  const count = async (sql: string) => (await s.db.query<{ n: number }>(sql))[0].n
  let message = ''
  if (type === 'add_hazard') { await addHazard(s, actor, await count('select count(*)::int n from hazard_zones where is_simulated')); message = 'Flood zone added' }
  else if (type === 'add_report') { await report(s, FLOOD_REPORTS[(await count('select count(*)::int n from incidents where is_simulated')) % FLOOD_REPORTS.length]); message = 'Citizen report added' }
  else if (type === 'add_reports') { for (const r of FLOOD_REPORTS) await report(s, r); message = `${FLOOD_REPORTS.length} related reports added` }
  else if (type === 'add_stranded') { await report(s, ['trapped', 'Elderly man stranded on a rooftop, water is chest deep around the house', 19.0589, 72.8459, 1, true]); message = 'Stranded citizen added' }
  else if (type === 'add_responder') {
    const n = await count(`select count(*)::int n from responders where name like 'Demo Responder X%'`)
    const [{ id }] = await s.db.query<{ id: string }>(`insert into responders(name, role, team_id, is_simulated) select $1,'Boat rescuer',id,true from response_teams where name='Alpha Boat Unit' returning id`, [`Demo Responder X${n + 1}`])
    await moveResponder(s, id, 19.0535 + n * 0.001, 72.8425); message = 'Responder added'
  } else if (type === 'update_shelter') {
    const [x] = await s.db.query(`update shelters set available=greatest(0, available-60), status=case when available-60 <= 0 then 'full' else 'open' end, updated_at=now() where id=(select id from shelters where is_simulated and status='open' order by available limit 1) returning id, name, available`)
    if (!x) throw new HttpError(409, 'ALL_FULL', 'Every demo shelter is already full.')
    await s.db.query('insert into shelter_capacity(shelter_id, available, recorded_by) values ($1,$2,$3)', [x.id, x.available, actor.id])
    await s.bus.emit('shelter.updated', { to: 'all' }, { id: x.id }); message = `${x.name} now has ${x.available} places`
  } else {
    const ok = type === 'connectivity_restore'
    await s.db.query('update simulation_runs set connectivity_ok=$2 where id=$1', [live.id, ok])
    const [h] = await s.db.query<{ id: string }>(`select id from hazard_zones where status='active' order by starts_at desc limit 1`)
    if (h) s.bus.publish('HazardChanged', { hazardZoneId: h.id, active: false })
    message = ok ? 'Connectivity restored' : 'Connectivity loss started. Citizen apps now queue reports on the device.'
  }
  await audit(s.db, actor, `simulation.${type}`, 'simulation', live.id)
  await s.bus.emit('simulation.updated', { to: 'all' }, { event: type, connectivityOk: type === 'connectivity_loss' ? false : type === 'connectivity_restore' ? true : live.connectivity_ok })
  return { message }
}
