-- Vision sharing: an SOS shares only what the person ticked. Before this, linking an incident opened the whole
-- transcript and every observation to staff. Additive only: existing rows default to "not shared".
alter table public.vision_sessions add column share_transcript boolean not null default false;
alter table public.vision_sessions add column share_observations boolean not null default false;

drop policy via_session on public.vision_turns;
create policy own_or_shared on public.vision_turns for select to authenticated
  using (exists (select 1 from public.vision_sessions v where v.id = session_id and (v.user_id = (select auth.uid()) or v.share_transcript)));
drop policy via_session on public.vision_observations;
create policy own_or_shared on public.vision_observations for select to authenticated
  using (exists (select 1 from public.vision_sessions v where v.id = session_id and (v.user_id = (select auth.uid()) or v.share_observations)));
