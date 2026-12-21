-- Emergency Broadcast Centre. Additive only: no existing table changes.
create table public.broadcast_alerts (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null,                       -- set on the officer's device, so a queued alert is never created twice
  created_by uuid references auth.users(id) on delete set null,
  disaster_type text not null check (disaster_type in ('flood','cyclone','earthquake','landslide','fire','tsunami','heatwave','chemical','collapse','other')),
  severity text not null check (severity in ('advisory','watch','warning','emergency')),
  area_name text not null check (char_length(area_name) between 3 and 120),
  center gis.geography(Point, 4326) not null,
  radius_m int not null check (radius_m between 200 and 25000),
  message text not null check (char_length(message) between 20 and 600),
  instructions jsonb not null check (jsonb_typeof(instructions) = 'array' and jsonb_array_length(instructions) between 1 and 8),
  jurisdiction text not null,
  is_drill boolean not null default false,
  queued_offline boolean not null default false,
  status text not null default 'awaiting_confirmation' check (status in ('awaiting_confirmation','active','cancelled','discarded')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  issued_by uuid references auth.users(id) on delete set null, issued_at timestamptz,
  payload text, signature text, key_id text,           -- the exact text that was signed
  cancelled_by uuid references auth.users(id) on delete set null, cancelled_at timestamptz, cancel_reason text,
  unique (created_by, idempotency_key),
  check (status not in ('active','cancelled') or (issued_at is not null and payload is not null and signature is not null))
);
create index on public.broadcast_alerts using gist (center);
create index on public.broadcast_alerts (status, expires_at);

create table public.broadcast_recipients (
  alert_id uuid not null references public.broadcast_alerts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  matched_by text not null check (matched_by in ('home','device')),
  matched_at timestamptz not null default now(),
  sent_at timestamptz,                                 -- the server handed it to a signed-in device
  delivered_at timestamptz,                            -- that device stored and checked it
  confirmed_at timestamptz,                            -- when the server heard so
  seen_at timestamptz,                                 -- the person pressed "I have read this"
  primary key (alert_id, user_id),
  check (delivered_at is null or sent_at is not null),
  check (seen_at is null or delivered_at is not null)
);
create index on public.broadcast_recipients (user_id);

alter table public.broadcast_alerts enable row level security;
alter table public.broadcast_recipients enable row level security;
revoke all on public.broadcast_alerts, public.broadcast_recipients from anon, authenticated;
grant select on public.broadcast_alerts, public.broadcast_recipients to authenticated;

-- Who was matched reveals roughly where they live, so staff get totals from the API and never the rows.
create policy own_read on public.broadcast_recipients for select to authenticated using (user_id = (select auth.uid()));
create policy staff_or_recipient on public.broadcast_alerts for select to authenticated
  using (public.staff_for(jurisdiction) or (status in ('active','cancelled') and exists (select 1 from public.broadcast_recipients r where r.alert_id = id and r.user_id = (select auth.uid()) and r.sent_at is not null)));
