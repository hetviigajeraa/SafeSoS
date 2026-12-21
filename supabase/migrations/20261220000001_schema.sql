-- SafeSOS core schema. PostGIS lives in schema "gis" (matches the Supabase project).
create schema if not exists gis;
create extension if not exists postgis with schema gis;
grant usage on schema gis to anon, authenticated, service_role;

-- ---------------------------------------------------------------- identity
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 120),
  phone text not null default '',
  language text not null default 'en' check (language in ('en','hi','mr')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('CITIZEN','AUTHORITY','RESPONDER','ADMIN')),
  jurisdiction text,                                   -- null = every jurisdiction
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);
create table public.citizen_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  home_location gis.geography(Point, 4326),
  household_size int not null default 1 check (household_size between 1 and 30),
  mobility_needs text not null default '',
  updated_at timestamptz not null default now()
);
create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null, phone text not null, relation text not null default '',
  created_at timestamptz not null default now()
);
create index on public.emergency_contacts (user_id);

-- --------------------------------------------------------------- incidents
create table public.incident_clusters (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  centroid gis.geography(Point, 4326) not null,
  radius_m real not null default 0,
  report_count int not null default 0,
  priority text not null default 'P3' check (priority in ('P1','P2','P3','P4')),
  confidence real not null default 0 check (confidence between 0 and 1),
  status text not null default 'unverified' check (status in ('unverified','verified','dismissed')),
  evidence jsonb not null default '[]',
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  is_simulated boolean not null default false,
  first_report_at timestamptz not null default now(),
  last_report_at timestamptz not null default now()
);
create index on public.incident_clusters using gist (centroid);

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  idempotency_key uuid not null,
  category text not null check (category in ('flood','trapped','medical','fire','collapse','electrical','road_blocked','other')),
  description text not null default '' check (char_length(description) <= 1000),
  location gis.geography(Point, 4326) not null,
  accuracy_m real,
  area text not null default 'Unmapped area',
  jurisdiction text not null default 'Unassigned',
  priority text check (priority in ('P1','P2','P3','P4')),
  priority_reason text,
  priority_confirmed boolean not null default false,
  confidence real check (confidence between 0 and 1),
  status text not null default 'submitted' check (status in ('submitted','triaged','acknowledged','assigned','en_route','on_site','resolved','rejected')),
  people_count int not null default 1 check (people_count between 1 and 500),
  medical_need boolean not null default false,
  cluster_id uuid references public.incident_clusters(id) on delete set null,
  duplicate_of uuid references public.incidents(id) on delete set null,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  unique (idempotency_key)
);
create index on public.incidents using gist (location);
create index on public.incidents (status, created_at desc);
create index on public.incidents (reporter_id, created_at desc);
create index on public.incidents (cluster_id);

create table public.incident_reports (                -- the original submission, never edited
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  description text not null, location gis.geography(Point, 4326) not null,
  source text not null check (source in ('app','offline_sync','simulation')),
  created_on_device_at timestamptz, created_at timestamptz not null default now()
);
create index on public.incident_reports (incident_id);
create table public.incident_evidence (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  uploaded_by uuid references auth.users(id) on delete set null,
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  byte_size int not null check (byte_size between 1 and 3145728),
  data bytea not null,
  created_at timestamptz not null default now()
);
create index on public.incident_evidence (incident_id);
create table public.incident_status_history (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  from_status text, to_status text not null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('citizen','authority','responder','agent','system')),
  note text, created_at timestamptz not null default now()
);
create index on public.incident_status_history (incident_id, created_at);

-- ------------------------------------------------------ environmental data
create table public.dataset_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, publisher text not null, homepage text not null, licence text not null default ''
);
create table public.dataset_resources (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.dataset_sources(id) on delete cascade,
  resource_key text not null unique,
  title text not null, landing_url text not null,
  coverage text not null, period_start int, period_end int, granularity text not null,
  kind text not null check (kind in ('historical','reanalysis','current')),
  access text not null check (access in ('api','csv','api_or_csv')),
  source_updated_at date, last_imported_at timestamptz,
  record_count int not null default 0,
  quality text not null default 'not_imported' check (quality in ('not_imported','valid','partial','failed','stale')),
  limitations text not null default ''
);
create table public.dataset_import_logs (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.dataset_resources(id) on delete cascade,
  method text not null, status text not null check (status in ('running','succeeded','partial','failed')),
  rows_read int not null default 0, rows_written int not null default 0, rows_rejected int not null default 0,
  error text, actor_id uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(), finished_at timestamptz
);
create index on public.dataset_import_logs (resource_id, started_at desc);
create table public.rainfall_observations (
  id bigint generated always as identity primary key,
  resource_id uuid not null references public.dataset_resources(id) on delete cascade,
  region text not null, year int not null check (year between 1850 and 2100),
  month int not null check (month between 0 and 12),   -- 0 = annual total
  rainfall_mm real not null check (rainfall_mm >= 0),
  unique (resource_id, region, year, month)
);
create index on public.rainfall_observations (region, year);
create table public.weather_observations (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references public.dataset_resources(id) on delete set null,
  location gis.geography(Point, 4326) not null,
  observed_at timestamptz not null, temperature_c real, humidity_pct real, rain_mm_h real, wind_kmh real,
  is_simulated boolean not null default false, created_at timestamptz not null default now()
);
create index on public.weather_observations (observed_at desc);
create table public.hazard_zones (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('flood','fire','landslide','cyclone')),
  name text not null, severity int not null check (severity between 1 and 4),
  area gis.geography(Polygon, 4326) not null,
  status text not null default 'active' check (status in ('active','cleared')),
  verification text not null default 'unverified' check (verification in ('unverified','verified','simulated')),
  source text not null, is_simulated boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  starts_at timestamptz not null default now(), ends_at timestamptz
);
create index on public.hazard_zones using gist (area);
create index on public.hazard_zones (status);
create table public.hazard_observations (
  id uuid primary key default gen_random_uuid(),
  hazard_zone_id uuid references public.hazard_zones(id) on delete cascade,
  metric text not null, value real not null, unit text not null, source text not null,
  is_simulated boolean not null default false, observed_at timestamptz not null default now()
);

-- -------------------------------------------------------------- geospatial
create table public.shelters (
  id uuid primary key default gen_random_uuid(),
  name text not null, location gis.geography(Point, 4326) not null, address text not null,
  capacity int not null check (capacity > 0), available int not null,
  accessibility text[] not null default '{}',
  status text not null default 'open' check (status in ('open','full','closed')),
  verification text not null default 'unverified' check (verification in ('unverified','verified','demo')),
  is_simulated boolean not null default false, updated_at timestamptz not null default now(),
  check (available between 0 and capacity)
);
create index on public.shelters using gist (location);
create table public.shelter_capacity (                -- history of capacity updates
  id uuid primary key default gen_random_uuid(),
  shelter_id uuid not null references public.shelters(id) on delete cascade,
  available int not null, recorded_by uuid references auth.users(id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index on public.shelter_capacity (shelter_id, recorded_at desc);
create table public.geographic_risk_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, area gis.geography(Polygon, 4326) not null,
  population int, population_source text, elevation_m real, elevation_source text,
  road_links int, connectivity_ok boolean not null default true,
  is_simulated boolean not null default false
);
create index on public.geographic_risk_zones using gist (area);
create table public.evacuation_routes (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid references auth.users(id) on delete cascade,
  incident_id uuid references public.incidents(id) on delete cascade,
  shelter_id uuid not null references public.shelters(id) on delete cascade,
  plan_id uuid not null, rank int not null,
  geometry gis.geometry(LineString, 4326) not null,
  distance_m real not null, duration_s real not null, exposed_m real not null default 0,
  hazards jsonb not null default '[]', score real not null, confidence real not null,
  reason text not null, provider text not null, verified boolean not null default false,
  superseded boolean not null default false, created_at timestamptz not null default now()
);
create index on public.evacuation_routes (requested_by, created_at desc);
create index on public.evacuation_routes (incident_id);
create table public.route_segments (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.evacuation_routes(id) on delete cascade,
  seq int not null, geometry gis.geometry(Geometry, 4326) not null,
  hazard_zone_id uuid references public.hazard_zones(id) on delete set null,
  exposure text not null check (exposure in ('clear','exposed','unverified'))
);
create index on public.route_segments (route_id, seq);

-- ---------------------------------------------------- response management
create table public.response_teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, kind text not null check (kind in ('boat','medical','fire','ground')),
  base_name text not null, is_simulated boolean not null default false
);
create table public.responders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null, role text not null, team_id uuid references public.response_teams(id) on delete set null,
  availability text not null default 'available' check (availability in ('available','assigned','off_duty')),
  is_simulated boolean not null default false, created_at timestamptz not null default now()
);
create table public.responder_locations (
  id bigint generated always as identity primary key,
  responder_id uuid not null references public.responders(id) on delete cascade,
  location gis.geography(Point, 4326) not null, recorded_at timestamptz not null default now()
);
create index on public.responder_locations (responder_id, recorded_at desc);
create index on public.responder_locations using gist (location);
create table public.responder_assignments (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  responder_id uuid not null references public.responders(id) on delete cascade,
  approval_id uuid, status text not null default 'confirmed' check (status in ('confirmed','en_route','on_site','completed','cancelled')),
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index one_active_assignment_per_responder on public.responder_assignments (responder_id) where status in ('confirmed','en_route','on_site');
create index on public.responder_assignments (incident_id);
create table public.response_status_history (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.responder_assignments(id) on delete cascade,
  from_status text, to_status text not null, actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------- AI
create table public.agent_executions (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('escape','triage','risk','offline','advisory')),
  trigger_event text not null, correlation_id uuid,
  input jsonb not null, output jsonb, summary text,
  status text not null default 'running' check (status in ('running','succeeded','failed')),
  engine text not null default 'rules', attempts int not null default 1,
  confidence real, error text, duration_ms int not null default 0, created_at timestamptz not null default now()
);
create index on public.agent_executions (created_at desc);
create index on public.agent_executions (correlation_id);
create table public.agent_recommendations (
  id uuid primary key default gen_random_uuid(),
  execution_id uuid references public.agent_executions(id) on delete set null,
  kind text not null, subject_id uuid, payload jsonb not null, reason text not null,
  confidence real not null, evidence jsonb not null default '[]', created_at timestamptz not null default now()
);
create table public.incident_classifications (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  execution_id uuid references public.agent_executions(id) on delete set null,
  category text not null, priority text not null, rule_floor text not null, reason text not null,
  signals jsonb not null default '[]', confidence real not null, engine text not null,
  created_at timestamptz not null default now()
);
create index on public.incident_classifications (incident_id, created_at desc);
create table public.risk_assessments (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.geographic_risk_zones(id) on delete cascade,
  execution_id uuid references public.agent_executions(id) on delete set null,
  score real not null check (score between 0 and 100), category text not null,
  factors jsonb not null, limitations jsonb not null default '[]', confidence real not null,
  assessed_at timestamptz not null default now()
);
create index on public.risk_assessments (zone_id, assessed_at desc);
create table public.advisory_records (
  id uuid primary key default gen_random_uuid(),
  hazard_zone_id uuid references public.hazard_zones(id) on delete set null,
  severity int not null, area text not null, content jsonb not null, sources jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  is_simulated boolean not null default false,
  approved_by uuid references auth.users(id) on delete set null, approved_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.advisory_records (status, created_at desc);

-- ----------------------------------------------------------- communication
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('emergency_warning','incident_status','evacuation_advisory','responder_assignment','authority_approval','offline_sync','general_safety')),
  title text not null, body text not null, severity int not null default 1,
  incident_id uuid references public.incidents(id) on delete cascade,
  is_simulated boolean not null default false, read_at timestamptz, created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
create table public.notification_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  channel text not null check (channel in ('in_app','push','sms')),
  status text not null check (status in ('stored','sent','failed','not_configured')),
  detail text, created_at timestamptz not null default now()
);
create table public.offline_sync_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key uuid not null, incident_id uuid references public.incidents(id) on delete cascade,
  result text not null check (result in ('created','duplicate_ignored')),
  created_on_device_at timestamptz, synced_at timestamptz not null default now()
);
create index on public.offline_sync_records (user_id, synced_at desc);
create table public.domain_events (                   -- realtime fan-out; read through RLS
  id bigint generated always as identity primary key,
  type text not null, audience text not null check (audience in ('staff','user','all')),
  user_id uuid references auth.users(id) on delete cascade,
  payload jsonb not null default '{}', created_at timestamptz not null default now()
);
create index on public.domain_events (created_at desc);

-- -------------------------------------------------------------- governance
create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('responder_assignment','critical_escalation','public_advisory')),
  subject_id uuid not null, title text not null,
  recommendation jsonb not null, evidence jsonb not null default '[]',
  confidence real not null, reason text not null, data_freshness timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  agent text not null, decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz, decision_note text, is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  check ((status = 'pending') = (decided_at is null))
);
create unique index one_pending_approval on public.approval_requests (kind, subject_id) where status = 'pending';
create index on public.approval_requests (status, created_at desc);
alter table public.responder_assignments add foreign key (approval_id) references public.approval_requests(id) on delete set null;
create table public.approval_history (
  id uuid primary key default gen_random_uuid(),
  approval_id uuid not null references public.approval_requests(id) on delete cascade,
  action text not null, actor_id uuid references auth.users(id) on delete set null,
  original jsonb not null, final jsonb not null, note text, created_at timestamptz not null default now()
);
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid, actor_role text not null, action text not null, entity text not null, entity_id text,
  detail jsonb not null default '{}', created_at timestamptz not null default now()
);
create index on public.audit_logs (created_at desc);
create table public.simulation_runs (
  id uuid primary key default gen_random_uuid(),
  scenario text not null, status text not null check (status in ('running','paused','ended')),
  connectivity_ok boolean not null default true, started_by uuid references auth.users(id) on delete set null,
  started_at timestamptz not null default now(), ended_at timestamptz
);
create unique index one_live_simulation on public.simulation_runs ((true)) where status in ('running','paused');

-- audit log is append-only, for everyone including the API
create function public.audit_is_append_only() returns trigger language plpgsql set search_path = '' as
$$ begin raise exception 'audit_logs is append-only'; end $$;
create trigger audit_no_change before update or delete on public.audit_logs for each row execute function public.audit_is_append_only();
