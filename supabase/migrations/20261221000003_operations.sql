-- Verification, authority priority changes, summaries, official alerts, AI usage, simulation isolation.

-- landslide becomes a reportable incident type
alter table public.incidents drop constraint incidents_category_check;
alter table public.incidents add constraint incidents_category_check
  check (category in ('flood','trapped','medical','fire','collapse','landslide','electrical','road_blocked','other'));

-- Verification is its own decision. No status change can set it.
alter table public.incidents
  add column verification text not null default 'unverified' check (verification in ('unverified','verified','false_report')),
  add column verified_by uuid references auth.users(id) on delete set null,
  add column verified_at timestamptz,
  add column verification_note text,
  add column summary text,
  add constraint verification_is_attributed check ((verification = 'unverified') = (verified_at is null));
create index on public.incidents (verification) where verification = 'unverified';
create index on public.incidents (priority, created_at desc) where status not in ('resolved','rejected');

create table public.incident_priority_history (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  from_priority text, to_priority text not null check (to_priority in ('P1','P2','P3','P4')),
  actor_id uuid references auth.users(id) on delete set null,
  reason text not null, created_at timestamptz not null default now()
);
create index on public.incident_priority_history (incident_id, created_at);

-- hazards: everyday kinds, and who cleared them
alter table public.hazard_zones drop constraint hazard_zones_kind_check;
alter table public.hazard_zones add constraint hazard_zones_kind_check check (kind in ('flood','fire','landslide','cyclone','collapse','other'));
alter table public.hazard_zones add column cleared_by uuid references auth.users(id) on delete set null;

-- Simulation output must be removable without touching real rows.
alter table public.risk_assessments add column is_simulated boolean not null default false;
alter table public.evacuation_routes add column is_simulated boolean not null default false;

-- AI usage per execution
alter table public.agent_executions add column ai_tokens int, add column is_simulated boolean not null default false;
create index on public.agent_executions (agent, created_at desc);

-- Official warnings (Common Alerting Protocol). Kept apart from SafeSOS advisories.
create table public.official_alerts (
  id uuid primary key default gen_random_uuid(),
  source text not null, external_id text not null,
  headline text not null, language text not null default 'und',
  event text, severity text, urgency text, certainty text,
  sender text, area text, instruction text,
  area_match boolean not null default false,            -- mentions the operating area
  issued_at timestamptz not null, expires_at timestamptz,
  link text not null, fetched_at timestamptz not null default now(),
  unique (source, external_id)
);
create index on public.official_alerts (area_match desc, issued_at desc);

-- Feed health for every external source, including the ones that are not datasets.
create table public.source_status (
  key text primary key, name text not null, kind text not null, homepage text not null,
  last_ok_at timestamptz, last_error_at timestamptz, last_error text, last_count int
);
alter table public.dataset_resources drop constraint dataset_resources_kind_check;
alter table public.dataset_resources add constraint dataset_resources_kind_check check (kind in ('historical','reanalysis','current'));

do $$ declare t text; begin
  foreach t in array array['incident_priority_history','official_alerts','source_status'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy staff on public.incident_priority_history for select to authenticated using ((select public.is_staff()));
create policy signed_in on public.official_alerts for select to authenticated using (true);
create policy staff on public.source_status for select to authenticated using ((select public.is_staff()));