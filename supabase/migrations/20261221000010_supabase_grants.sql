-- Supabase grants new functions and tables to "anon" and "authenticated" by name, so "revoke ... from public"
-- in the earlier files is not enough there. Nothing in SafeSOS is read or called without signing in.
revoke execute on function public.has_role(text[]), public.is_staff(), public.staff_for(text), public.is_assigned_to(uuid),
  public.can_see_incident(uuid), public.incident_responder_name(uuid) from anon;
revoke execute on function public.on_auth_user_created(), public.audit_is_append_only() from public, anon, authenticated;
revoke all on public.safesos_migrations from anon, authenticated;
