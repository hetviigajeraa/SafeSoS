import { riskAgent } from '../agents/definitions.ts'
import { runAgent } from '../agents/runtime.ts'
import type { CapAlert } from '../data-sources/sachet.ts'
import { recordSource } from '../repositories/intelligence.ts'
import { point, type Services } from '../services/context.ts'
import { CENTER } from '../services/operations.ts'
import { log } from '../utils/logger.ts'

/** Stores one current weather reading. Readings keep their own observation time, separate from when we fetched them. */
export async function ingestWeather(s: Services) {
  const w = await s.weather.now(CENTER)
  const rows = await s.db.query(`insert into weather_observations(location, observed_at, temperature_c, humidity_pct, rain_mm_h, wind_kmh)
    select ${point(1, 2)}, $3, $4, $5, $6, $7 where not exists (select 1 from weather_observations where observed_at=$3 and not is_simulated) returning id`, [CENTER.lng, CENTER.lat, w.observedAt, w.temperatureC, w.humidityPct, w.rainMmH, w.windKmh])
  return rows.length
}

/** Fetches only alerts we have not seen, a few at a time, and never more than 40 in one run. */
export async function ingestAlerts(s: Services) {
  const ids = await s.alerts.list()
  if (!ids.length) throw new Error('The SACHET index listed no alerts. Its page format may have changed.')
  const known = new Set((await s.db.query<{ external_id: string }>(`select external_id from official_alerts where source='SACHET' and external_id = any($1::text[])`, [ids])).map((r) => r.external_id))
  const fresh = ids.filter((id) => !known.has(id)).slice(0, 40)
  let stored = 0
  for (let n = 0; n < fresh.length; n += 4) {
    const batch = await Promise.allSettled(fresh.slice(n, n + 4).map((id) => s.alerts.detail(id)))
    for (const a of batch.flatMap((r): CapAlert[] => (r.status === 'fulfilled' && r.value ? [r.value] : []))) {
      await s.db.query(`insert into official_alerts(source, external_id, headline, language, event, severity, urgency, certainty, sender, area, instruction, area_match, issued_at, expires_at, link) values ('SACHET',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict (source, external_id) do nothing`,
        [a.externalId, a.headline, a.language, a.event, a.severity, a.urgency, a.certainty, a.sender, a.area, a.instruction, a.areaMatch, a.issuedAt, a.expiresAt, a.link])
      stored++
    }
  }
  if (stored) await s.bus.emit('alert.updated', { to: 'all' }, { stored })
  return stored
}

interface Job { key: string; name: string; kind: string; homepage: string; everyMs: number; run(s: Services): Promise<number> }
export const JOBS: Job[] = [
  { key: 'open-meteo', name: 'Open-Meteo weather', kind: 'current', homepage: 'https://open-meteo.com', everyMs: 15 * 60_000, run: ingestWeather },
  { key: 'sachet', name: 'NDMA SACHET warnings', kind: 'official warning', homepage: 'https://sachet.ndma.gov.in', everyMs: 10 * 60_000, run: ingestAlerts },
  { key: 'risk', name: 'Risk reassessment', kind: 'model estimate', homepage: '/command/risk', everyMs: 30 * 60_000, run: async (s) => (await runAgent(s, riskAgent, 'Schedule', {})).assessments.length },
]

export async function runJob(s: Services, job: Job) {
  const started = Date.now()
  try {
    const count = await job.run(s)
    await recordSource(s.db, job, { ok: true, count })
    log.info('job finished', { job: job.key, count, ms: Date.now() - started })
  } catch (e: any) {
    log.warn('job failed', { job: job.key, error: e?.message, ms: Date.now() - started })
    await recordSource(s.db, job, { ok: false, error: String(e?.message ?? e) }).catch(() => {})
  }
}

/** For hosts with no always-on server: runs the jobs whose time has come. The claim lets only one copy of the server run each. */
export async function runDueJobs(s: Services) {
  await Promise.all(JOBS.map(async (job) => {
    const claimed = await s.db.query(`insert into source_status(key, name, kind, homepage, claimed_at) values ($1,$2,$3,$4,now()) on conflict (key) do update set claimed_at=now()
      where source_status.claimed_at is null or source_status.claimed_at < now() - make_interval(secs => $5) returning key`, [job.key, job.name, job.kind, job.homepage, job.everyMs / 1000])
    if (claimed.length) await runJob(s, job)
  }))
}

/** Runs every job once, then on its own interval. A slow run delays the next one instead of overlapping it. */
export function startWorkers(s: Services) {
  const timers = new Set<NodeJS.Timeout>()
  let stopped = false
  for (const job of JOBS) {
    const loop = async () => {
      const p = runJob(s, job)
      s.bus.background(p)
      await p
      if (stopped) return
      const t = setTimeout(() => { timers.delete(t); void loop() }, job.everyMs)
      timers.add(t)
    }
    void loop()
  }
  return () => { stopped = true; for (const t of timers) clearTimeout(t) }
}
