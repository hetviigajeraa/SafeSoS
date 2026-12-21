-- Escape Plan navigation: turn steps from the routing engine, citizen reports near each route,
-- and how the route and its walking time were obtained. Additive only.
alter table public.evacuation_routes
  add column steps jsonb not null default '[]',
  add column reports jsonb not null default '[]',
  add column mode text not null default 'foot' check (mode in ('foot','road_estimate','straight')),
  add column eta_source text;
