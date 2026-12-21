-- Row level security. The API runs user-facing reads as role "authenticated" with the caller's
-- claims, so these policies apply to API traffic and to direct Supabase clients alike.
create function public.has_role(wanted text[]) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role = any(wanted)) $$;

create function public.is_staff() returns boolean language sql stable set search_path = '' as
$$ select public.has_role(array['AUTHORITY','ADMIN']) $$;

create function public.staff_for(j text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.user_roles r where r.user_id = auth.uid() and r.role in ('AUTHORITY','ADMIN')
     and (r.role = 'ADMIN' or r.jurisdiction is null or r.jurisdiction = j)) $$;

create function public.is_assigned_to(incident uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.responder_assignments a join public.responders p on p.id = a.responder_id
     where a.incident_id = incident and p.user_id = auth.uid() and a.status <> 'cancelled') $$;

create function public.can_see_incident(incident uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.incidents i where i.id = incident
     and (i.reporter_id = auth.uid() or public.staff_for(i.jurisdiction) or public.is_assigned_to(i.id))) $$;

revoke all on function public.has_role(text[]), public.is_staff(), public.staff_for(text), public.is_assigned_to(uuid), public.can_see_incident(uuid) from public;
grant execute on function public.has_role(text[]), public.is_staff(), public.staff_for(text), public.is_assigned_to(uuid), public.can_see_incident(uuid) to authenticated;

-- Lock every SafeSOS table, then open reads one by one. No write grants: all writes go through the API.
do $$ declare t text; begin
  foreach t in array array['profiles','user_roles','citizen_profiles','emergency_contacts','incident_clusters','incidents','incident_reports','incident_evidence','incident_status_history','dataset_sources','dataset_resources','dataset_import_logs','rainfall_observations','weather_observations','hazard_zones','hazard_observations','shelters','shelter_capacity','geographic_risk_zones','evacuation_routes','route_segments','response_teams','responders','responder_locations','responder_assignments','response_status_history','agent_executions','agent_recommendations','incident_classifications','risk_assessments','advisory_records','notifications','notification_delivery_logs','offline_sync_records','domain_events','approval_requests','approval_history','audit_logs','simulation_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- own records
create policy own_read on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy own_read on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or (select public.has_role(array['ADMIN'])));
create policy own_read on public.citizen_profiles for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.emergency_contacts for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.offline_sync_records for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.notification_delivery_logs for select to authenticated using (exists (select 1 from public.notifications n where n.id = notification_id and n.user_id = (select auth.uid())));
create policy own_or_staff on public.evacuation_routes for select to authenticated using (requested_by = (select auth.uid()) or (select public.is_staff()));
create policy via_route on public.route_segments for select to authenticated using (exists (select 1 from public.evacuation_routes r where r.id = route_id));

-- incidents: reporter, staff of that jurisdiction, assigned responder
create policy incident_read on public.incidents for select to authenticated
  using (reporter_id = (select auth.uid()) or public.staff_for(jurisdiction) or public.is_assigned_to(id));
create policy via_incident on public.incident_reports for select to authenticated using (public.can_see_incident(incident_id));
create policy via_incident on public.incident_evidence for select to authenticated using (public.can_see_incident(incident_id));
create policy via_incident on public.incident_status_history for select to authenticated using (public.can_see_incident(incident_id));
create policy via_incident on public.incident_classifications for select to authenticated using (public.can_see_incident(incident_id));

-- public safety information for any signed-in user
create policy signed_in on public.hazard_zones for select to authenticated using (true);
create policy signed_in on public.shelters for select to authenticated using (true);
create policy signed_in on public.shelter_capacity for select to authenticated using (true);
create policy signed_in on public.geographic_risk_zones for select to authenticated using (true);
create policy signed_in on public.risk_assessments for select to authenticated using (true);
create policy signed_in on public.weather_observations for select to authenticated using (true);
create policy signed_in on public.hazard_observations for select to authenticated using (true);
create policy signed_in on public.rainfall_observations for select to authenticated using (true);
create policy signed_in on public.dataset_sources for select to authenticated using (true);
create policy signed_in on public.dataset_resources for select to authenticated using (true);
create policy signed_in on public.simulation_runs for select to authenticated using (true);
create policy approved_or_staff on public.advisory_records for select to authenticated using (status = 'approved' or (select public.is_staff()));

-- operations
create policy staff on public.incident_clusters for select to authenticated using ((select public.is_staff()));
create policy staff_or_responder on public.response_teams for select to authenticated using ((select public.has_role(array['AUTHORITY','ADMIN','RESPONDER'])));
create policy staff_or_self on public.responders for select to authenticated using (user_id = (select auth.uid()) or (select public.is_staff()));
create policy staff_or_self on public.responder_locations for select to authenticated using ((select public.is_staff()) or exists (select 1 from public.responders p where p.id = responder_id and p.user_id = (select auth.uid())));
create policy staff_or_self on public.responder_assignments for select to authenticated using ((select public.is_staff()) or exists (select 1 from public.responders p where p.id = responder_id and p.user_id = (select auth.uid())));
create policy staff_or_self on public.response_status_history for select to authenticated using (exists (select 1 from public.responder_assignments a where a.id = assignment_id));
create policy staff on public.agent_executions for select to authenticated using ((select public.is_staff()));
create policy staff on public.agent_recommendations for select to authenticated using ((select public.is_staff()));
create policy staff on public.approval_requests for select to authenticated using ((select public.is_staff()));
create policy staff on public.approval_history for select to authenticated using ((select public.is_staff()));
create policy staff on public.audit_logs for select to authenticated using ((select public.is_staff()));
create policy staff on public.dataset_import_logs for select to authenticated using ((select public.is_staff()));
create policy audience on public.domain_events for select to authenticated
  using (audience = 'all' or (audience = 'user' and user_id = (select auth.uid())) or (audience = 'staff' and (select public.is_staff())));

-- Every new account starts as CITIZEN. Elevated roles are granted only by the database owner.
create function public.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name) values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'SafeSOS user'), 120));
  insert into public.user_roles (user_id, role) values (new.id, 'CITIZEN');
  insert into public.citizen_profiles (user_id) values (new.id);
  return new;
end $$;
revoke all on function public.on_auth_user_created() from public;
create trigger safesos_user_created after insert on auth.users for each row execute function public.on_auth_user_created();

-- Supabase Realtime publishes only the event feed; its RLS policy above decides who receives what.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.domain_events;
  end if;
end $$;
