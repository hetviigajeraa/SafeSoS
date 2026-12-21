-- On hosts without an always-on server, visits start the scheduled jobs. A claim stops two copies running one job at once.
alter table public.source_status add column claimed_at timestamptz;
