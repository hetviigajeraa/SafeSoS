-- SafeSOS Vision: camera + voice emergency copilot, the verified building registry it reads,
-- and structured agent-to-agent messages. Additive only.

-- A sixth agent joins the registry.
alter table public.agent_executions drop constraint agent_executions_agent_check;
alter table public.agent_executions add constraint agent_executions_agent_check check (agent in ('escape','triage','risk','offline','advisory','vision'));

/* ------------------------------------------------------------- buildings */
-- Maintained by authorities. A camera image never changes these records.
create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 120),
  address text,
  location gis.geography(Point, 4326) not null,
  floors jsonb not null default '[]',            -- [{ id, label, rooms[], stairs[], corridors[] }]
  exits jsonb not null default '[]',             -- [{ id, name, floor, kind, leadsTo, accessible, status, note }]
  assembly_points jsonb not null default '[]',   -- [{ id, name, location, note }]
  restricted_areas jsonb not null default '[]',  -- [{ id, floor, name, reason }]
  accessibility text,
  verification text not null default 'verified' check (verification in ('verified','unverified')),
  is_simulated boolean not null default false,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index buildings_location_idx on public.buildings using gist (location);

create table public.building_floor_plans (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.buildings(id) on delete cascade,
  floor text not null,
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp')),
  byte_size int not null,
  data bytea not null,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (building_id, floor)
);

/* -------------------------------------------------------- vision sessions */
create table public.vision_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active','ended','failed')),
  language text not null default 'en' check (language in ('en','hi','mr')),
  -- What the person agreed to: camera frames to the AI provider, voice, location, keeping frames.
  consent jsonb not null,
  location gis.geography(Point, 4326),
  building_id uuid references public.buildings(id) on delete set null,
  floor text,
  mobility_need boolean not null default false,
  ai_engine text,
  retention_days int not null check (retention_days between 0 and 30),
  incident_id uuid references public.incidents(id) on delete set null,
  frames_analysed int not null default 0,
  is_simulated boolean not null default false,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text
);
create index vision_sessions_user_idx on public.vision_sessions (user_id, started_at desc);

create table public.vision_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.vision_sessions(id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  source text not null check (source in ('voice','text','frame','agent','safety')),
  text text not null,
  language text not null,
  frame_sent boolean not null default false,
  engine text,
  safety_note text,
  created_at timestamptz not null default now()
);
create index vision_turns_session_idx on public.vision_turns (session_id, created_at);

create table public.vision_observations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.vision_sessions(id) on delete cascade,
  turn_id uuid references public.vision_turns(id) on delete set null,
  category text not null check (category in ('smoke','flames','blocked_path','fallen_object','exit_sign','floodwater','damaged_path','electrical','crowding','other')),
  description text not null,
  confidence numeric(3,2) not null check (confidence between 0 and 1),
  -- Every camera observation needs a person to check it before anyone relies on it.
  needs_verification boolean not null default true,
  where_in_view text,
  engine text not null,
  observed_at timestamptz not null default now()
);
create index vision_observations_session_idx on public.vision_observations (session_id, observed_at desc);

-- Only stored when the person chose to keep frames.
create table public.vision_frames (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.vision_sessions(id) on delete cascade,
  content_type text not null,
  byte_size int not null,
  data bytea not null,
  created_at timestamptz not null default now()
);

/* ------------------------------------------------- agent-to-agent messages */
create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  correlation_id uuid,
  from_agent text not null,
  to_agent text not null,
  intent text not null,
  payload jsonb not null,
  response jsonb,
  status text not null default 'sent' check (status in ('sent','completed','failed','declined')),
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index agent_messages_correlation_idx on public.agent_messages (correlation_id, created_at);

/* ------------------------------------------------------------------- RLS */
do $$ declare t text; begin
  foreach t in array array['buildings','building_floor_plans','vision_sessions','vision_turns','vision_observations','vision_frames','agent_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy signed_in on public.buildings for select to authenticated using (true);
create policy signed_in on public.building_floor_plans for select to authenticated using (true);
-- Sessions are private. Staff see one only after the person turned it into an SOS.
create policy own_or_escalated on public.vision_sessions for select to authenticated
  using (user_id = (select auth.uid()) or (incident_id is not null and public.can_see_incident(incident_id)));
create policy via_session on public.vision_turns for select to authenticated using (exists (select 1 from public.vision_sessions v where v.id = session_id));
create policy via_session on public.vision_observations for select to authenticated using (exists (select 1 from public.vision_sessions v where v.id = session_id));
create policy own_frames on public.vision_frames for select to authenticated using (exists (select 1 from public.vision_sessions v where v.id = session_id and v.user_id = (select auth.uid())));
create policy staff_read on public.agent_messages for select to authenticated using ((select public.is_staff()));
