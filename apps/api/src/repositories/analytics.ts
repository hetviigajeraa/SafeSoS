import type { IncidentQuery } from '@safesos/shared'
import type { z } from 'zod'
import type { Sql } from '../db/client.ts'

/** Every number is computed from database rows at request time. Runs under the caller's row level security. */
export async function analytics(q: Sql, f: z.output<typeof IncidentQuery>) {
  const p = [f.from ?? null, f.to ?? null, f.priority ?? null, f.category ?? null, f.area ?? null, f.status ?? null]
  const base = `f as (select * from incidents where ($1::timestamptz is null or created_at >= $1) and ($2::timestamptz is null or created_at <= $2) and ($3::text is null or priority=$3) and ($4::text is null or category=$4) and ($5::text is null or area=$5) and ($6::text is null or status=$6))`
  const [totals] = await q.query(`with ${base} select count(*)::int total, count(*) filter (where status not in ('resolved','rejected'))::int active, count(*) filter (where priority='P1' and status not in ('resolved','rejected'))::int critical,
      count(*) filter (where status='resolved')::int resolved, count(*) filter (where is_simulated)::int simulated, count(*) filter (where created_at > now() - interval '24 hours')::int today,
      percentile_cont(0.5) within group (order by extract(epoch from acknowledged_at - created_at)) filter (where acknowledged_at is not null) "medianResponseS" from f`, p)
  const by = (col: string) => q.query(`with ${base} select ${col} key, count(*)::int n from f where ${col} is not null group by 1 order by 2 desc, 1`, p)
  const priority = await by('priority'), category = await by('category'), area = await by('area'), status = await by('status')
  const hours = await q.query(`with ${base}, h as (select generate_series(date_trunc('hour', now()) - interval '11 hours', date_trunc('hour', now()), interval '1 hour') t)
    select h.t "at", count(f.id)::int n, count(f.id) filter (where f.priority in ('P1','P2'))::int urgent from h left join f on date_trunc('hour', f.created_at)=h.t group by 1 order by 1`, p)
  const pulse = await q.query(`with ${base}, m as (select generate_series(0, 47) i) select m.i, count(f.id)::int n from m left join f on floor(extract(epoch from now() - f.created_at) / 900)::int = 47 - m.i group by 1 order by 1`, p)
  const [ops] = await q.query(`select (select count(*) from approval_requests where status='pending')::int "pendingApprovals", (select count(*) from responders)::int responders, (select count(*) from responders where availability='available')::int available,
      (select count(*) from responder_assignments where status in ('en_route','confirmed'))::int moving, (select count(*) from responder_assignments where status='on_site')::int "onSite",
      (select sum(capacity) from shelters where status <> 'closed')::int capacity, (select sum(capacity-available) from shelters where status <> 'closed')::int occupied,
      (select count(*) from incident_clusters c where c.status <> 'dismissed')::int clusters,
      (select sum(z.population * least(1, coalesce((select sum(st_area(st_intersection(h.area::geometry, z.area::geometry)::geography)) from hazard_zones h where h.status='active' and st_intersects(h.area::geometry, z.area::geometry)),0) / st_area(z.area)))::int from geographic_risk_zones z) exposed,
      (select sum(st_area(area))/1e6 from hazard_zones where status='active')::real "hazardKm2"`)
  const shelters = await q.query(`select name, capacity, capacity-available occupied, status from shelters order by (capacity-available)::float/capacity desc`)
  const zones = await q.query(`select z.name, a.score, a.category, z.population, st_y(st_centroid(z.area::geometry)) lat, st_x(st_centroid(z.area::geometry)) lng from geographic_risk_zones z left join lateral (select score, category from risk_assessments where zone_id=z.id order by assessed_at desc limit 1) a on true order by a.score desc nulls last`)
  const rain = await q.query(`select r.title, r.kind, r.landing_url url, d.publisher, o.region, o.year, o.month, o.rainfall_mm::real mm from rainfall_observations o join dataset_resources r on r.id=o.resource_id join dataset_sources d on d.id=r.source_id
    where (o.region ilike 'konkan%' or r.kind='reanalysis') and o.year >= r.period_end - 29 order by r.kind, o.year, o.month`)
  const engines = await q.query(`select agent, count(*)::int n, count(*) filter (where status='failed')::int failed, avg(duration_ms)::int "avgMs" from agent_executions where created_at > now() - interval '7 days' group by 1 order by 1`)
  return { totals, priority, category, area, status, hours, pulse, ops, shelters, zones, rain, engines, computedAt: new Date().toISOString() }
}
