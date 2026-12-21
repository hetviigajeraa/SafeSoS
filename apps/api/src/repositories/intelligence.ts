import type { HazardZone, RiskZone } from '@safesos/shared'
import type { Sql } from '../db/client.ts'
import { point } from '../services/context.ts'

const LATEST = `select json_build_object('score', a.score, 'category', a.category, 'factors', a.factors, 'confidence', a.confidence, 'limitations', a.limitations, 'assessedAt', a.assessed_at, 'isolation', a.isolation) from risk_assessments a where a.zone_id=z.id order by a.assessed_at desc limit 1`
export const listZones = (q: Sql) => q.query<RiskZone>(`select z.id, z.name, st_asgeojson(z.area)::json geometry, z.population, z.population_source "populationSource", z.is_simulated "isSimulated", (${LATEST}) assessment from geographic_risk_zones z order by z.name`)
export const listHazards = (q: Sql) => q.query<HazardZone>(`select id, name, kind, severity, verification, source, status, st_asgeojson(area)::json geometry, is_simulated "isSimulated", starts_at "startsAt" from hazard_zones where status='active' order by severity desc`)
export const riskAt = async (q: Sql, at: { lat: number; lng: number }) => (await q.query(`select z.name, st_dwithin(z.area, ${point(1, 2)}, 50) inside, (${LATEST}) assessment, (select min(st_distance(h.area, ${point(1, 2)}))::int from hazard_zones h where h.status='active') "hazardDistanceM",
  (select json_build_object('id', h.id, 'name', h.name, 'kind', h.kind, 'severity', h.severity, 'verification', h.verification, 'isSimulated', h.is_simulated, 'distanceM', st_distance(h.area, ${point(1, 2)})::int) from hazard_zones h where h.status='active' order by st_distance(h.area, ${point(1, 2)}) limit 1) "nearestHazard"
  from geographic_risk_zones z where st_dwithin(z.area, ${point(1, 2)}, 1500) order by st_distance(z.area, ${point(1, 2)}) limit 1`, [at.lng, at.lat]))[0] ?? null
export const listAssessments = (q: Sql) => q.query(`select a.id, z.name zone, a.score, a.category, a.confidence, a.is_simulated "isSimulated", a.assessed_at "assessedAt" from risk_assessments a join geographic_risk_zones z on z.id=a.zone_id order by a.assessed_at desc limit 120`)
export const simulatedRain = async (q: Sql) => (await q.query<{ value: number }>(`select value from hazard_observations where metric='rain_rate' and is_simulated order by observed_at desc limit 1`))[0]?.value ?? null

export const insertHazard = async (q: Sql, h: { kind: string; name: string; severity: number; center: { lat: number; lng: number }; radiusM: number; source: string }, userId: string) =>
  (await q.query<{ id: string }>(`insert into hazard_zones(kind, name, severity, area, verification, source, created_by) values ($1,$2,$3, st_buffer(${point(4, 5)}, $6), 'verified', $7, $8) returning id`, [h.kind, h.name, h.severity, h.center.lng, h.center.lat, h.radiusM, h.source, userId]))[0]
export const clearHazard = async (q: Sql, id: string, userId: string) => (await q.query(`update hazard_zones set status='cleared', ends_at=now(), cleared_by=$2 where id=$1 and status='active' returning id, name`, [id, userId]))[0] ?? null

export const listDatasets = (q: Sql) => q.query(`select r.id, r.resource_key "resourceKey", r.title, r.landing_url "url", r.coverage, r.period_start "periodStart", r.period_end "periodEnd", r.granularity, r.kind, r.access, r.source_updated_at::text "sourceUpdatedAt", r.last_imported_at "lastImportedAt", r.record_count "recordCount", r.quality, r.limitations, d.name source, d.publisher, d.licence from dataset_resources r join dataset_sources d on d.id=r.source_id order by d.name desc, r.title`)
export const listImports = (q: Sql) => q.query(`select l.id, r.title, l.method, l.status, l.rows_read "rowsRead", l.rows_written "rowsWritten", l.rows_rejected "rowsRejected", l.error, l.started_at "startedAt", l.finished_at "finishedAt" from dataset_import_logs l join dataset_resources r on r.id=l.resource_id order by l.started_at desc limit 30`)

/** Monthly rainfall for the operating area: the mean, and the wettest and driest year on record. */
export const rainfallClimate = (q: Sql) => q.query(`select r.title, r.kind, r.landing_url url, d.publisher, o.region, o.month, avg(o.rainfall_mm)::real mean, min(o.rainfall_mm)::real low, max(o.rainfall_mm)::real high, min(o.year) "from", max(o.year) "to"
  from rainfall_observations o join dataset_resources r on r.id=o.resource_id join dataset_sources d on d.id=r.source_id where o.month between 1 and 12 and (o.region ilike 'konkan%' or r.kind='reanalysis') group by 1,2,3,4,5,6 order by r.kind, r.title, o.month`)
export const recentWeather = (q: Sql) => q.query(`select observed_at "observedAt", temperature_c "temperatureC", humidity_pct "humidityPct", rain_mm_h "rainMmH", wind_kmh "windKmh" from weather_observations where not is_simulated and observed_at > now() - interval '48 hours' order by observed_at`)

/* ------------------------------------------------------------ feed health */
export const sourceStatuses = (q: Sql) => q.query<{ key: string; name: string; kind: string; homepage: string; lastOkAt: string | null; lastErrorAt: string | null; lastError: string | null; lastCount: number | null }>(`select key, name, kind, homepage, last_ok_at "lastOkAt", last_error_at "lastErrorAt", last_error "lastError", last_count "lastCount" from source_status order by name`)
export const recordSource = (q: Sql, s: { key: string; name: string; kind: string; homepage: string }, r: { ok: true; count: number } | { ok: false; error: string }) =>
  q.query(`insert into source_status(key, name, kind, homepage, last_ok_at, last_count, last_error_at, last_error) values ($1,$2,$3,$4, case when $5 then now() end, $6, case when $5 then null else now() end, $7)
    on conflict (key) do update set last_ok_at=coalesce(excluded.last_ok_at, source_status.last_ok_at), last_count=coalesce(excluded.last_count, source_status.last_count), last_error_at=coalesce(excluded.last_error_at, source_status.last_error_at), last_error=excluded.last_error`,
    [s.key, s.name, s.kind, s.homepage, r.ok, r.ok ? r.count : null, r.ok ? null : r.error.slice(0, 300)])
