-- The person who asked for help may know who is coming. Row level security hides the responder tables from
-- citizens, so this returns only the name, and only for an incident the caller may already see.
create function public.incident_responder_name(incident uuid) returns text
language sql stable security definer set search_path = '' as
$$ select p.name from public.responder_assignments a join public.responders p on p.id = a.responder_id
     where a.incident_id = incident and a.status <> 'cancelled' and public.can_see_incident(incident)
     order by a.created_at desc limit 1 $$;
revoke all on function public.incident_responder_name(uuid) from public;
grant execute on function public.incident_responder_name(uuid) to authenticated;
